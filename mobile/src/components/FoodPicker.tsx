import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useMemo, useState } from 'react';
import { Alert, FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { deleteFood, listFoods, type SavedFood } from '@/lib/db';
import { useTheme } from '@/lib/ui';

import { NumField } from './NumField';

/** Full-screen list of saved foods. Tap to add; long-press to delete. */
export function FoodPicker({
  visible,
  onClose,
  onPick,
}: {
  visible: boolean;
  onClose: () => void;
  onPick: (food: SavedFood, servings: number) => void;
}) {
  const db = useSQLiteContext();
  const t = useTheme();
  const [foods, setFoods] = useState<SavedFood[]>([]);
  const [q, setQ] = useState('');
  const [servings, setServings] = useState<number | null>(1);

  useEffect(() => {
    if (visible) listFoods(db).then(setFoods);
  }, [visible, db]);

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? foods.filter((f) => f.name.toLowerCase().includes(s)) : foods;
  }, [foods, q]);

  const confirmDelete = (f: SavedFood) =>
    Alert.alert('Delete saved food?', f.name, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => deleteFood(db, f.id).then(() => listFoods(db).then(setFoods)) },
    ]);

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }}>
        <View style={styles.header}>
          <Text style={[styles.title, { color: t.text }]}>My foods</Text>
          <Pressable onPress={onClose} hitSlop={10}>
            <Text style={{ color: t.accent, fontSize: 16, fontWeight: '600' }}>Done</Text>
          </Pressable>
        </View>
        <View style={styles.controls}>
          <TextInput
            value={q}
            onChangeText={setQ}
            placeholder="Search"
            placeholderTextColor={t.muted}
            style={[styles.search, { color: t.text, borderColor: t.border, backgroundColor: t.card }]}
          />
          <NumField label="Servings" value={servings} onChange={setServings} width={56} decimals={2} />
        </View>
        <FlatList
          data={shown}
          keyExtractor={(f) => f.id}
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 40 }}
          ListEmptyComponent={
            <Text style={{ color: t.muted, padding: 16, lineHeight: 20 }}>
              {foods.length
                ? 'No matches.'
                : 'No saved foods yet. When you log a meal, tap ☆ next to an item to save it here.'}
            </Text>
          }
          renderItem={({ item: f }) => (
            <Pressable
              onPress={() => {
                onPick(f, servings && servings > 0 ? servings : 1);
                onClose();
              }}
              onLongPress={() => confirmDelete(f)}
              style={[styles.row, { borderColor: t.border }]}
            >
              <View style={{ flex: 1 }}>
                <Text style={{ color: t.text, fontWeight: '600' }}>{f.name}</Text>
                <Text style={{ color: t.muted, fontSize: 12 }}>
                  {f.serving} · P {Math.round(f.protein_g)} C {Math.round(f.carbs_g)} F {Math.round(f.fat_g)}
                </Text>
              </View>
              <Text style={{ color: t.text, fontVariant: ['tabular-nums'] }}>{Math.round(f.calories)} kcal</Text>
            </Pressable>
          )}
        />
        <Text style={{ color: t.muted, fontSize: 12, textAlign: 'center', marginBottom: 8 }}>Long-press a food to delete it.</Text>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16 },
  title: { fontSize: 22, fontWeight: '800' },
  controls: { flexDirection: 'row', alignItems: 'flex-end', paddingHorizontal: 16, gap: 10 },
  search: { flex: 1, borderWidth: StyleSheet.hairlineWidth, borderRadius: 10, padding: 10, fontSize: 15, marginBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, borderTopWidth: StyleSheet.hairlineWidth },
});
