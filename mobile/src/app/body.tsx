import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/Button';
import { NumField } from '@/components/NumField';
import { cmToDisplay, displayToCm, lenUnit, MEASURE_LABEL } from '@/lib/body';
import { deleteMeasurement, getSettings, listMeasurements, MEASURE_FIELDS, saveMeasurement, type Measurement } from '@/lib/db';
import { dayKey } from '@/lib/energy';
import { Card, useTheme } from '@/lib/ui';
import type { Units } from '@/lib/units';

const blank = (date: string): Measurement => ({ date, body_fat: null, waist_cm: null, chest_cm: null, hips_cm: null, arm_cm: null, thigh_cm: null, neck_cm: null });
const fmtDate = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

export default function BodyScreen() {
  const db = useSQLiteContext();
  const t = useTheme();
  const today = dayKey(new Date());
  const [units, setUnits] = useState<Units>('kg');
  const [rows, setRows] = useState<Measurement[]>([]);
  const [draft, setDraft] = useState<Measurement>(blank(today));

  const load = useCallback(async () => {
    const [s, all] = await Promise.all([getSettings(db), listMeasurements(db)]);
    setUnits(s.units);
    setRows(all);
    const day = dayKey(new Date());
    setDraft(all.find((r) => r.date === day) ?? blank(day));
  }, [db]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const lu = lenUnit(units);
  const show = (cm: number | null) => (cm === null ? null : cmToDisplay(cm, units));
  const empty = draft.body_fat === null && MEASURE_FIELDS.every((f) => draft[f] === null);

  const save = async () => {
    await saveMeasurement(db, draft);
    await load();
    Alert.alert('Saved', 'Your measurements for today are saved.');
  };

  const remove = (date: string) =>
    Alert.alert('Delete this entry?', fmtDate(date), [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await deleteMeasurement(db, date);
          await load();
        },
      },
    ]);

  const history = [...rows].reverse();

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }} edges={['top']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
          <Pressable onPress={() => router.back()} hitSlop={10}>
            <Text style={{ color: t.accent, fontSize: 16, marginBottom: 8 }}>‹ Back</Text>
          </Pressable>
          <Text style={[styles.h1, { color: t.text }]}>Body</Text>

          <Card title={`Today · ${fmtDate(today)}`}>
            <View style={styles.grid}>
              <NumField label="Body fat" suffix="%" decimals={1} value={draft.body_fat} onChange={(v) => setDraft({ ...draft, body_fat: v })} />
              {MEASURE_FIELDS.map((f) => (
                <NumField
                  key={f}
                  label={MEASURE_LABEL[f]}
                  suffix={lu}
                  decimals={1}
                  value={show(draft[f])}
                  onChange={(v) => setDraft({ ...draft, [f]: v === null ? null : displayToCm(v, units) })}
                />
              ))}
            </View>
            <Text style={[styles.note, { color: t.muted }]}>
              Fill in only what you measure. Waist: at the belly button, relaxed. Arm and thigh: the widest part, same side each time.
            </Text>
            <View style={{ marginTop: 12 }}>
              <Button title="Save" onPress={save} disabled={empty} />
            </View>
          </Card>

          <Card title="History">
            {history.length === 0 ? (
              <Text style={{ color: t.muted }}>Nothing logged yet.</Text>
            ) : (
              history.map((r, i) => {
                const prev = history[i + 1];
                const parts = [
                  r.body_fat !== null ? `Body fat ${r.body_fat.toFixed(1)}%` : null,
                  ...MEASURE_FIELDS.map((f) => {
                    if (r[f] === null) return null;
                    const d = prev && prev[f] !== null ? cmToDisplay(r[f]! - prev[f]!, units) : null;
                    const delta = d !== null && Math.abs(d) >= 0.05 ? ` (${d > 0 ? '+' : ''}${d.toFixed(1)})` : '';
                    return `${MEASURE_LABEL[f]} ${cmToDisplay(r[f]!, units).toFixed(1)} ${lu}${delta}`;
                  }),
                ].filter(Boolean);
                return (
                  <Pressable key={r.date} onLongPress={() => remove(r.date)} style={[styles.entry, { borderColor: t.border }]}>
                    <Text style={{ color: t.text, fontWeight: '600' }}>{fmtDate(r.date)}</Text>
                    <Text style={{ color: t.muted, fontSize: 13, marginTop: 2, lineHeight: 19 }}>{parts.join(' · ')}</Text>
                  </Pressable>
                );
              })
            )}
            {history.length ? <Text style={[styles.note, { color: t.muted }]}>Change since the entry before is in brackets. Press and hold an entry to delete it.</Text> : null}
          </Card>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, paddingBottom: 40 },
  h1: { fontSize: 32, fontWeight: '800', marginBottom: 12 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  note: { fontSize: 12, marginTop: 10, lineHeight: 17 },
  entry: { paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth },
});
