import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, TextInput, View } from 'react-native';

import { Button } from '@/components/Button';
import { clearGymWorkouts, type GymImportInfo } from '@/lib/db';
import { importErrorMessage, importHevyText, pickAndImportHevyExport } from '@/lib/hevyImport';
import { Card, ICONS, useTheme } from '@/lib/ui';

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

const STEPS = [
  'Open Hevy and go to Profile → Settings (⚙︎).',
  'Tap Export & Import Data → Export Data → Export Workouts.',
  'Choose Save to Files and save it anywhere on your phone.',
  'Come back here and tap Choose Hevy export.',
];

/**
 * Brings Hevy workouts in without Hevy Pro, using Hevy's free "Export Workouts" file.
 * With no workouts yet it's a step-by-step welcome; afterwards it's a small "import newer export" card.
 */
export function HevyImportCard({ info, onImported }: { info: GymImportInfo; onImported: () => void }) {
  const db = useSQLiteContext();
  const t = useTheme();
  const [busy, setBusy] = useState(false);
  const [pasting, setPasting] = useState(false);
  const [pasted, setPasted] = useState('');
  const first = info.count === 0;

  const importPasted = async () => {
    setBusy(true);
    try {
      const r = await importHevyText(db, pasted);
      const when = new Date(r.workout.start_time).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
      const n = r.workout.exercises.length;
      Alert.alert(
        r.added ? `Imported ${r.workout.title}` : `Updated ${r.workout.title}`,
        `${when} · ${n} exercise${n === 1 ? '' : 's'}, ${r.sets} sets.` +
          (r.dateFound ? '' : '\n\nThe copied text had no date, so it is dated now. Copy it from the Hevy app to keep the real date.') +
          (r.added ? '' : '\n\nThis workout was already here and has been replaced.'),
      );
      setPasted('');
      setPasting(false);
      onImported();
    } catch (e) {
      Alert.alert('Import failed', importErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const pasteBox = pasting ? (
    <View style={{ marginTop: 12 }}>
      <Text style={[styles.note, { color: t.muted, marginTop: 0, marginBottom: 8 }]}>
        In Hevy, open the workout → Share → Copy next to Workout Text. Then tap below, choose Paste, and Import.
      </Text>
      <TextInput
        value={pasted}
        onChangeText={setPasted}
        multiline
        placeholder={'Evening workout\nWednesday, Dec 9, 2026 at 8:15 PM\n\nSingle Leg Extensions\nSet 1: 56.5 kg x 8'}
        placeholderTextColor={t.muted}
        style={[styles.paste, { color: t.text, backgroundColor: t.cardAlt }]}
      />
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Button small title={busy ? 'Importing…' : 'Import'} onPress={importPasted} disabled={busy || !pasted.trim()} />
        <Button small variant="secondary" title="Cancel" onPress={() => setPasting(false)} disabled={busy} />
      </View>
    </View>
  ) : null;

  const choose = async () => {
    setBusy(true);
    try {
      const r = await pickAndImportHevyExport(db);
      if (!r) return;
      const range = `${day(r.first)} – ${day(r.last)}`;
      Alert.alert(
        r.added ? `Imported ${r.added} workout${r.added === 1 ? '' : 's'}` : 'Already up to date',
        r.added
          ? `${r.total} workouts in the file (${range}).${r.updated ? ` ${r.updated} already here were refreshed.` : ''}`
          : `All ${r.total} workouts in this file were already imported. Export again from Hevy after your next session.`,
      );
      onImported();
    } catch (e) {
      Alert.alert('Import failed', importErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = () =>
    Alert.alert('Remove imported workouts?', `This deletes the ${info.count} workouts imported from Hevy from this phone. Your Hevy account isn't touched.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          await clearGymWorkouts(db);
          onImported();
        },
      },
    ]);

  if (first)
    return (
      <Card title="Bring in your Hevy workouts" icon={ICONS.gym} tint={t.training}>
        <Text style={[styles.lead, { color: t.text }]}>
          Import your whole Hevy history in about a minute using Hevy&apos;s free export. No Hevy Pro needed.
        </Text>
        {STEPS.map((s, i) => (
          <View key={s} style={styles.step}>
            <View style={[styles.num, { backgroundColor: t.accent }]}>
              <Text style={styles.numText}>{i + 1}</Text>
            </View>
            <Text style={[styles.stepText, { color: t.text }]}>{s}</Text>
          </View>
        ))}
        <View style={{ marginTop: 12 }}>{busy && !pasting ? <ActivityIndicator /> : <Button title="Choose Hevy export" onPress={choose} />}</View>
        {!pasting ? (
          <View style={{ marginTop: 8 }}>
            <Button variant="secondary" title="Or paste one workout" onPress={() => setPasting(true)} />
          </View>
        ) : null}
        {pasteBox}
        <Text style={[styles.note, { color: t.muted }]}>
          Your workouts stay on this phone. After each session, paste it from Hevy&apos;s Share → Workout Text, or export again for many at
          once. Workouts you already have are updated, not doubled.
        </Text>
      </Card>
    );

  return (
    <Card title="Workouts from Hevy" icon={ICONS.gym} tint={t.training}>
      <Text style={{ color: t.text, lineHeight: 20 }}>
        {info.count} workouts imported{info.first && info.last ? ` (${day(info.first)} – ${day(info.last)})` : ''}.
      </Text>
      {info.importedAt ? <Text style={[styles.note, { color: t.muted, marginTop: 2 }]}>Last import {day(info.importedAt)}.</Text> : null}
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
        {busy && !pasting ? <ActivityIndicator /> : <Button small title="Paste workout" onPress={() => setPasting(true)} disabled={pasting} />}
        <Button small variant="secondary" title="Import export file" onPress={choose} disabled={busy} />
        <Button small variant="danger" title="Remove" onPress={remove} />
      </View>
      {pasteBox}
    </Card>
  );
}

const styles = StyleSheet.create({
  lead: { lineHeight: 21, marginBottom: 12 },
  step: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: 8 },
  num: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', marginRight: 10, marginTop: 1 },
  numText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  stepText: { flex: 1, lineHeight: 20 },
  note: { fontSize: 12, lineHeight: 17, marginTop: 10 },
  paste: { borderRadius: 12, padding: 12, fontSize: 14, minHeight: 140, textAlignVertical: 'top', marginBottom: 10 },
});
