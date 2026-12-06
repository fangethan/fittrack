import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { clearGymWorkouts, type GymImportInfo } from '@/lib/db';
import { importErrorMessage, pickAndImportHevyExport } from '@/lib/hevyImport';
import { Card, useTheme } from '@/lib/ui';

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
  const first = info.count === 0;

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
      <Card title="Bring in your Hevy workouts">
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
        <View style={{ marginTop: 12 }}>{busy ? <ActivityIndicator /> : <Button title="Choose Hevy export" onPress={choose} />}</View>
        <Text style={[styles.note, { color: t.muted }]}>
          Your workouts stay on this phone. To add new sessions later, export again and import. Workouts you already have are skipped.
        </Text>
      </Card>
    );

  return (
    <Card title="Workouts from Hevy">
      <Text style={{ color: t.text, lineHeight: 20 }}>
        {info.count} workouts imported{info.first && info.last ? ` (${day(info.first)} – ${day(info.last)})` : ''}.
      </Text>
      {info.importedAt ? <Text style={[styles.note, { color: t.muted, marginTop: 2 }]}>Last import {day(info.importedAt)}.</Text> : null}
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
        {busy ? <ActivityIndicator /> : <Button small title="Import newer export" onPress={choose} />}
        <Button small variant="danger" title="Remove" onPress={remove} />
      </View>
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
});
