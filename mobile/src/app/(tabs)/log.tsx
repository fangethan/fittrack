import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BarcodeScanner } from '@/components/BarcodeScanner';
import { Button } from '@/components/Button';
import { FoodPicker } from '@/components/FoodPicker';
import { MealEditor } from '@/components/MealEditor';
import { aiNote, analyzeMealPhoto, estimateMealText, type AiInfo } from '@/lib/api';
import { LookupError } from '@/lib/barcode';
import { foodFromBarcode } from '@/lib/barcodeFoods';
import { addMeal, blankItem, foodToItem, getSettings, listFoods, mealsBetween, type Meal, type MealItem } from '@/lib/db';
import { addDays, dayKey, startOfDay } from '@/lib/energy';
import { Card, Icon, type IconName, ICONS, ScreenHeader, TAB_BAR_CLEARANCE, useTheme } from '@/lib/ui';

type Draft = { label: string; items: MealItem[]; notes?: string; ai?: AiInfo; key: number };


/** Opened as /log?date=YYYY-MM-DD from History to add food to a past day. */
function pastDate(param: string | undefined): Date | null {
  if (!param || !/^\d{4}-\d{2}-\d{2}$/.test(param) || param === dayKey(new Date())) return null;
  const [y, m, d] = param.split('-').map(Number);
  return new Date(y, m - 1, d, 12); // midday, so it lands on the right day in any timezone shift
}

/** A fresh key so the meal editor resets for each new estimate. */
const draftKey = () => Date.now();

const BARCODE_ICON: IconName = { sf: 'barcode.viewfinder', md: 'barcode_scanner' };
const SEARCH_ICON: IconName = { sf: 'magnifyingglass', md: 'search' };
const r = (n: number) => Math.round(n).toLocaleString();

export default function LogMeal() {
  const db = useSQLiteContext();
  const t = useTheme();
  const params = useLocalSearchParams<{ date?: string }>();
  const forDate = pastDate(params.date);
  const [photo, setPhoto] = useState<string | null>(null);
  const [hint, setHint] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [picker, setPicker] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [meals, setMeals] = useState<Meal[]>([]);

  // The day's meals, listed under the ways to log.
  const dateParam = params.date;
  useFocusEffect(
    useCallback(() => {
      const start = startOfDay(pastDate(dateParam) ?? new Date());
      mealsBetween(db, start, addDays(start, 1)).then(setMeals, () => setMeals([]));
    }, [db, dateParam]),
  );

  const reset = () => {
    setPhoto(null);
    setHint('');
    setText('');
    setDraft(null);
  };

  const pick = async (source: 'camera' | 'library') => {
    const perm =
      source === 'camera' ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permission needed', `Allow ${source} access in Settings to log meals from photos.`);
      return;
    }
    const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1 };
    const res = source === 'camera' ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    if (!res.canceled) setPhoto(res.assets[0].uri);
  };

  /** A barcode was scanned: log one pack from its label (saved to My foods), or offer the other ways in. */
  const onScanned = async (code: string) => {
    setBusy(true);
    try {
      const food = await foodFromBarcode(db, code);
      if (food) {
        setDraft({ label: '', items: [foodToItem(food, 1)], key: draftKey() });
        return;
      }
      Alert.alert('Product not found', `Barcode ${code} isn't in Open Food Facts, or its label data looks wrong. Take a photo or describe it below instead.`, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Take photo', onPress: () => pick('camera') },
      ]);
    } catch (e) {
      const msg = e instanceof LookupError ? e.message : 'Something went wrong looking up that barcode.';
      Alert.alert('Lookup failed', msg, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Try again', onPress: () => onScanned(code) },
      ]);
    } finally {
      setBusy(false);
    }
  };

  /** Photo didn't work: carry what the user typed over to Describe, so they can say what's in it instead. */
  const describeInstead = () => {
    const note = hint.trim();
    setPhoto(null);
    setHint('');
    setText(note);
  };

  const run = async (f: () => Promise<{ label: string; items: MealItem[]; notes: string; ai?: AiInfo }>, fromPhoto = false) => {
    setBusy(true);
    try {
      const r = await f();
      if (!r.items.length)
        Alert.alert(
          'No food found',
          r.notes || 'Try again with more detail.',
          fromPhoto ? [{ text: 'OK', style: 'cancel' }, { text: 'Describe instead', onPress: describeInstead }] : undefined,
        );
      else setDraft({ ...r, key: draftKey() });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      Alert.alert(
        'Could not estimate',
        fromPhoto ? `${msg}\n\nYou can try again, or describe the meal in words instead.` : msg,
        fromPhoto
          ? [
              { text: 'Describe instead', onPress: describeInstead },
              { text: 'Try again', onPress: () => analyzePhoto() },
              { text: 'Cancel', style: 'cancel' },
            ]
          : undefined,
      );
    } finally {
      setBusy(false);
    }
  };

  const analyzePhoto = () =>
    run(async () => {
      // Phone photos are several MB; 1024px wide is plenty to identify food and keeps the upload small.
      const rendered = await ImageManipulator.manipulate(photo!).resize({ width: 1024 }).renderAsync();
      const img = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: 0.7, base64: true });
      if (!img.base64) throw new Error('Could not encode photo');
      return analyzeMealPhoto(img.base64, hint.trim() || undefined, await listFoods(db), (await getSettings(db)).aiModel);
    }, true);

  const analyzeText = () => run(async () => estimateMealText(text.trim(), await listFoods(db), (await getSettings(db)).aiModel));

  const save = async (label: string, items: MealItem[]) => {
    await addMeal(db, label, items, forDate ?? new Date());
    reset();
    if (forDate) {
      const day = dayKey(forDate);
      router.setParams({ date: undefined });
      router.navigate(`/day/${day}`);
    } else router.navigate('/');
  };

  const input = [styles.input, { color: t.text, backgroundColor: t.cardAlt }];

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }} edges={['top']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
          <ScreenHeader title="Log food" />
          {forDate ? (
            <View style={[styles.banner, { backgroundColor: `${t.accent}1F` }]}>
              <Text style={{ color: t.text, flex: 1 }}>
                Adding to {forDate.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' })}
              </Text>
              <Button small variant="secondary" title="Use today" onPress={() => router.setParams({ date: undefined })} />
            </View>
          ) : null}
          {!draft && !photo ? (
            <>
              <View style={styles.bigRow}>
                {(
                  [
                    ['Photo', ICONS.camera, () => pick('camera'), true],
                    [busy ? 'Looking up…' : 'Barcode', BARCODE_ICON, () => setScanning(true), false],
                    ['My foods', SEARCH_ICON, () => setPicker(true), false],
                  ] as const
                ).map(([label, icon, onPress, primary]) => (
                  <Pressable
                    key={label}
                    onPress={onPress}
                    disabled={busy}
                    accessibilityRole="button"
                    style={({ pressed }) => [styles.big, { backgroundColor: primary ? t.accent : t.card, opacity: pressed || busy ? 0.6 : 1 }]}
                  >
                    <Icon name={icon} size={28} color={primary ? '#fff' : t.accent} />
                    <Text style={[styles.bigLabel, { color: primary ? '#fff' : t.text }]}>{label}</Text>
                  </Pressable>
                ))}
              </View>
              <View style={styles.links}>
                <Pressable onPress={() => pick('library')} hitSlop={8} accessibilityRole="button">
                  <Text style={[styles.link, { color: t.accent }]}>Choose a photo</Text>
                </Pressable>
                <Pressable onPress={() => setDraft({ label: '', items: [blankItem()], key: draftKey() })} hitSlop={8} accessibilityRole="button">
                  <Text style={[styles.link, { color: t.accent }]}>Enter manually</Text>
                </Pressable>
              </View>

              <Card title="Or describe it">
                <TextInput
                  value={text}
                  onChangeText={setText}
                  multiline
                  placeholder={'2 scrambled eggs, sourdough with butter, my protein shake'}
                  placeholderTextColor={t.muted}
                  style={[...input, { minHeight: 72, textAlignVertical: 'top' }]}
                />
                <View style={[styles.row, { marginBottom: 0 }]}>
                  <Button title={busy ? 'Estimating…' : 'Estimate'} onPress={analyzeText} disabled={busy || text.trim().length < 2} />
                </View>
                <Text style={[styles.note, { color: t.muted, marginTop: 10 }]}>
                  Foods you&apos;ve saved (☆) are matched by name and use your exact numbers, e.g. &quot;my shake&quot;.
                </Text>
              </Card>
            </>
          ) : null}

          {!draft && photo ? (
            <>
              <Image source={{ uri: photo }} style={styles.photo} resizeMode="contain" />
              <TextInput
                value={hint}
                onChangeText={setHint}
                placeholder="Optional: what's in it, e.g. 'beef and lamb rolls, 2 meatballs, drank half the soup'"
                placeholderTextColor={t.muted}
                style={input}
              />
              <View style={styles.row}>
                <Button title={busy ? 'Analyzing…' : 'Estimate calories'} onPress={analyzePhoto} disabled={busy} />
                <View style={{ width: 12 }} />
                <Button title="Retake" onPress={reset} variant="secondary" disabled={busy} />
              </View>
            </>
          ) : null}

          {busy ? <ActivityIndicator style={{ marginVertical: 16 }} /> : null}

          {draft?.ai ? <Text style={{ color: draft.ai.fellBack ? t.warn : t.muted, fontSize: 12, marginBottom: 8 }}>{aiNote(draft.ai)}</Text> : null}
          {draft ? (
            <MealEditor
              key={draft.key}
              initialLabel={draft.label}
              initialItems={draft.items}
              notes={draft.notes}
              saveTitle="Save meal"
              onSave={save}
              onDiscard={reset}
            />
          ) : null}
          {!draft && !photo ? (
            <Card
              title={forDate ? 'Meals that day' : "Today's meals"}
              icon={ICONS.food}
              tint={t.energy}
              right={meals.length ? <Text style={{ color: t.muted, fontSize: 13 }}>{`${r(meals.reduce((a, m) => a + m.calories, 0))} kcal`}</Text> : undefined}
            >
              {meals.length === 0 ? (
                <Text style={{ color: t.muted }}>Nothing logged yet.</Text>
              ) : (
                meals.map((m, i) => (
                  <Pressable
                    key={m.id}
                    onPress={() => router.push(`/meal/${m.id}`)}
                    style={({ pressed }) => [styles.meal, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.border }, pressed && { opacity: 0.6 }]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: t.text, fontWeight: '600', fontSize: 15 }} numberOfLines={1}>
                        {m.label}
                      </Text>
                      <Text style={{ color: t.muted, fontSize: 12, marginTop: 2 }}>
                        {new Date(m.eatenAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} · P {r(m.protein_g)} · C {r(m.carbs_g)} · F {r(m.fat_g)}
                      </Text>
                    </View>
                    <Text style={{ color: t.text, fontSize: 16, fontWeight: '700', fontVariant: ['tabular-nums'] }}>{r(m.calories)}</Text>
                  </Pressable>
                ))
              )}
            </Card>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
      <BarcodeScanner visible={scanning} onClose={() => setScanning(false)} onScanned={onScanned} />
      <FoodPicker
        visible={picker}
        onClose={() => setPicker(false)}
        onPick={(f, n) => setDraft({ label: '', items: [foodToItem(f, n)], key: Date.now() })}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, paddingBottom: TAB_BAR_CLEARANCE },
  row: { flexDirection: 'row', marginBottom: 12 },
  photo: { width: '100%', aspectRatio: 4 / 3, borderRadius: 14, marginBottom: 12 },
  input: { borderRadius: 12, padding: 12, fontSize: 15, marginBottom: 12 },
  note: { fontSize: 12, lineHeight: 17 },
  bigRow: { flexDirection: 'row', gap: 10, marginBottom: 10 },
  big: { flex: 1, height: 104, borderRadius: 20, alignItems: 'center', justifyContent: 'center', gap: 8 },
  bigLabel: { fontSize: 15, fontWeight: '600' },
  links: { flexDirection: 'row', justifyContent: 'center', gap: 24, marginBottom: 16 },
  link: { fontSize: 15, fontWeight: '600' },
  meal: { flexDirection: 'row', alignItems: 'center', paddingVertical: 11 },
  banner: { flexDirection: 'row', alignItems: 'center', borderRadius: 14, padding: 12, marginBottom: 12 },
});
