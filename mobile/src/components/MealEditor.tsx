import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { foodToItem, saveFood, totals, type MealItem } from '@/lib/db';
import { Card, Stat, useTheme } from '@/lib/ui';

import { Button } from './Button';
import { FoodPicker } from './FoodPicker';
import { NumField } from './NumField';

/**
 * `base` remembers the numbers at a known gram amount, so changing grams rescales calories and macros.
 * Editing calories or macros directly resets the base to the corrected values.
 */
type Row = { key: string; item: MealItem; base: MealItem; open: boolean; star: boolean };

let keySeq = 0;
const mkRow = (item: MealItem, open = false): Row => ({ key: String(keySeq++), item, base: item, open, star: false });

const scale = (base: MealItem, grams: number): MealItem => {
  const f = base.grams > 0 ? grams / base.grams : 1;
  return { ...base, grams, calories: base.calories * f, protein_g: base.protein_g * f, carbs_g: base.carbs_g * f, fat_g: base.fat_g * f };
};

const BLANK: MealItem = { name: '', portion: '', grams: 100, calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0, saved_food_id: null };

export function MealEditor({
  initialLabel,
  initialItems,
  notes,
  saveTitle,
  onSave,
  onDiscard,
  discardTitle = 'Discard',
}: {
  initialLabel: string;
  initialItems: MealItem[];
  notes?: string;
  saveTitle: string;
  onSave: (label: string, items: MealItem[]) => Promise<void>;
  onDiscard: () => void;
  discardTitle?: string;
}) {
  const db = useSQLiteContext();
  const t = useTheme();
  const [label, setLabel] = useState(initialLabel);
  const [rows, setRows] = useState<Row[]>(() => initialItems.map((i) => mkRow(i, initialItems.length === 1 && !i.name)));
  const [picker, setPicker] = useState(false);
  const [saving, setSaving] = useState(false);

  const update = (key: string, f: (r: Row) => Row) => setRows((rs) => rs.map((r) => (r.key === key ? f(r) : r)));
  const setGrams = (key: string, g: number | null) => update(key, (r) => ({ ...r, item: scale(r.base, g ?? 0) }));
  const setField = (key: string, field: 'calories' | 'protein_g' | 'carbs_g' | 'fat_g', v: number | null) =>
    update(key, (r) => {
      const item = { ...r.item, [field]: v ?? 0 };
      return { ...r, item, base: item };
    });
  const setText = (key: string, field: 'name' | 'portion', v: string) =>
    update(key, (r) => ({ ...r, item: { ...r.item, [field]: v }, base: { ...r.base, [field]: v } }));

  const save = async () => {
    setSaving(true);
    try {
      const items: MealItem[] = [];
      for (const r of rows) {
        if (!r.item.name.trim()) continue;
        let item = r.item;
        if (r.star) item = { ...item, saved_food_id: await saveFood(db, item) };
        items.push(item);
      }
      await onSave(label.trim() || items.map((i) => i.name).join(', ') || 'Meal', items);
    } finally {
      setSaving(false);
    }
  };

  const valid = rows.some((r) => r.item.name.trim());
  const sum = totals(rows.map((r) => r.item));
  const r0 = (n: number) => Math.round(n).toString();

  return (
    <>
      <Card title="Check and correct">
        <TextInput
          value={label}
          onChangeText={setLabel}
          placeholder="Meal name (optional)"
          placeholderTextColor={t.muted}
          style={[styles.input, { color: t.text, borderColor: t.border, fontWeight: '600' }]}
        />
        {rows.map((r) => (
          <View key={r.key} style={[styles.item, { borderColor: t.border }]}>
            <View style={styles.itemRow}>
              <Pressable style={{ flex: 1 }} onPress={() => update(r.key, (x) => ({ ...x, open: !x.open }))}>
                <Text style={{ color: r.item.name ? t.text : t.muted, fontWeight: '600' }}>{r.item.name || 'New item'}</Text>
                <Text style={{ color: t.muted, fontSize: 12 }}>
                  {r.item.portion ? `${r.item.portion} · ` : ''}
                  {r0(r.item.calories)} kcal · P {r0(r.item.protein_g)} C {r0(r.item.carbs_g)} F {r0(r.item.fat_g)}
                  {r.item.saved_food_id ? ' · saved food' : ''}
                </Text>
                <Text style={{ color: t.accent, fontSize: 12, marginTop: 2 }}>{r.open ? 'Hide details' : 'Edit details'}</Text>
              </Pressable>
              <NumField value={r.item.grams} onChange={(g) => setGrams(r.key, g)} suffix="g" width={60} />
              <Pressable onPress={() => update(r.key, (x) => ({ ...x, star: !x.star }))} hitSlop={8} style={styles.icon}>
                <Text style={{ fontSize: 20, color: r.star ? t.warn : t.muted }}>{r.star ? '★' : '☆'}</Text>
              </Pressable>
              <Pressable onPress={() => setRows((rs) => rs.filter((x) => x.key !== r.key))} hitSlop={8} style={styles.icon}>
                <Text style={{ color: t.bad, fontSize: 20 }}>×</Text>
              </Pressable>
            </View>
            {r.open ? (
              <View style={{ marginTop: 10 }}>
                <TextInput
                  value={r.item.name}
                  onChangeText={(v) => setText(r.key, 'name', v)}
                  placeholder="Food name"
                  placeholderTextColor={t.muted}
                  style={[styles.input, { color: t.text, borderColor: t.border }]}
                />
                <TextInput
                  value={r.item.portion}
                  onChangeText={(v) => setText(r.key, 'portion', v)}
                  placeholder="Portion, e.g. 1 cup"
                  placeholderTextColor={t.muted}
                  style={[styles.input, { color: t.text, borderColor: t.border }]}
                />
                <View style={styles.fields}>
                  <NumField label="kcal" value={r.item.calories} onChange={(v) => setField(r.key, 'calories', v)} width={64} />
                  <NumField label="Protein g" value={r.item.protein_g} onChange={(v) => setField(r.key, 'protein_g', v)} width={56} decimals={1} />
                  <NumField label="Carbs g" value={r.item.carbs_g} onChange={(v) => setField(r.key, 'carbs_g', v)} width={56} decimals={1} />
                  <NumField label="Fat g" value={r.item.fat_g} onChange={(v) => setField(r.key, 'fat_g', v)} width={56} decimals={1} />
                </View>
              </View>
            ) : null}
          </View>
        ))}
        <View style={styles.addRow}>
          <Button small variant="secondary" title="+ Add item" onPress={() => setRows((rs) => [...rs, mkRow(BLANK, true)])} />
          <Button small variant="secondary" title="+ From My foods" onPress={() => setPicker(true)} />
        </View>
        {notes ? <Text style={[styles.note, { color: t.muted }]}>{notes}</Text> : null}
        <Text style={[styles.note, { color: t.muted }]}>
          Changing grams rescales an item. Tap &quot;Edit details&quot; to correct the name, calories or macros directly. Tap ☆ to save an
          item to My foods so you can reuse it by name next time.
        </Text>
      </Card>

      <Card title="Total">
        <View style={{ flexDirection: 'row' }}>
          <Stat label="kcal" value={r0(sum.calories)} />
          <Stat label="protein" value={`${r0(sum.protein_g)}g`} />
          <Stat label="carbs" value={`${r0(sum.carbs_g)}g`} />
          <Stat label="fat" value={`${r0(sum.fat_g)}g`} />
        </View>
      </Card>

      <View style={styles.actions}>
        <Button title={saving ? 'Saving…' : saveTitle} onPress={save} disabled={!valid || saving} />
        <View style={{ width: 12 }} />
        <Button title={discardTitle} onPress={onDiscard} variant="secondary" disabled={saving} />
      </View>

      <FoodPicker visible={picker} onClose={() => setPicker(false)} onPick={(f, n) => setRows((rs) => [...rs, mkRow(foodToItem(f, n))])} />
    </>
  );
}

const styles = StyleSheet.create({
  input: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 10, padding: 10, fontSize: 15, marginBottom: 10 },
  item: { paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth },
  itemRow: { flexDirection: 'row', alignItems: 'center' },
  icon: { marginLeft: 6, padding: 2 },
  fields: { flexDirection: 'row', flexWrap: 'wrap' },
  addRow: { flexDirection: 'row', gap: 10, marginTop: 8 },
  note: { fontSize: 12, marginTop: 10, lineHeight: 17 },
  actions: { flexDirection: 'row', marginBottom: 12 },
});
