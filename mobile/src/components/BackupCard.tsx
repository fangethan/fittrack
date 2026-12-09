import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { fetchBackup, listBackups } from '@/lib/api';
import { backupNow, lastBackup, restoreData, type BackupInfo, type LastBackup } from '@/lib/backup';
import { Card, Icon, ICONS, useTheme } from '@/lib/ui';

const fmtDay = (date: string) =>
  new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });

const summary = (b: BackupInfo) => {
  const c = b.counts;
  return [`${c.meals ?? 0} meals`, `${c.foods ?? 0} foods`, c.measurements ? `${c.measurements} measurements` : null, c.gym_workouts ? `${c.gym_workouts} workouts` : null]
    .filter(Boolean)
    .join(' · ');
};

/** Settings card: when the last daily copy was sent to the Mac, back up now, and restore from a kept copy. */
export function BackupCard({ onRestored }: { onRestored: () => void }) {
  const db = useSQLiteContext();
  const t = useTheme();
  const [last, setLast] = useState<LastBackup | null>(null);
  const [list, setList] = useState<BackupInfo[] | null>(null);
  const [busy, setBusy] = useState<'backup' | 'list' | 'restore' | null>(null);

  useFocusEffect(
    useCallback(() => {
      lastBackup(db).then(setLast);
    }, [db]),
  );

  const run = async (kind: 'backup' | 'list' | 'restore', task: () => Promise<void>) => {
    setBusy(kind);
    try {
      await task();
    } catch (e) {
      Alert.alert(kind === 'backup' ? "Couldn't back up" : kind === 'list' ? "Couldn't load backups" : "Couldn't restore", e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const backup = () =>
    run('backup', async () => {
      const info = await backupNow(db);
      if (!info) {
        Alert.alert('Nothing to back up yet', 'Log a meal or save a food first.');
        return;
      }
      setLast(await lastBackup(db));
      if (list) setList(await listBackups());
    });

  const showList = () => run('list', async () => setList(await listBackups()));

  const restore = (b: BackupInfo) =>
    Alert.alert(
      `Restore ${fmtDay(b.date)}?`,
      `This replaces everything on this phone with that copy (${summary(b)}). Anything logged since then is lost.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Restore',
          style: 'destructive',
          onPress: () =>
            run('restore', async () => {
              await restoreData(db, await fetchBackup(b.name));
              setLast(await lastBackup(db));
              onRestored();
              Alert.alert('Restored', `Your data is back to ${fmtDay(b.date)}.`);
            }),
        },
      ],
    );

  return (
    <Card title="Backups" icon={ICONS.sync} tint={t.good}>
      <Text style={{ color: t.text, lineHeight: 20 }}>
        {last ? `Last copy sent to your Mac: ${fmtDay(last.date)}, ${new Date(last.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.` : 'No copy sent to your Mac yet.'}
      </Text>
      <Text style={{ color: t.muted, fontSize: 12, lineHeight: 17, marginTop: 4 }}>
        FitTrack sends a copy of everything once a day when it syncs. Your Mac keeps the last 30 days.
      </Text>
      <View style={styles.buttons}>
        <Button small title={busy === 'backup' ? 'Backing up…' : 'Back up now'} onPress={backup} disabled={!!busy} />
        <Button small variant="secondary" title={busy === 'list' ? 'Loading…' : 'Restore…'} onPress={showList} disabled={!!busy} />
      </View>
      {list ? (
        list.length ? (
          list.map((b, i) => (
            <Pressable
              key={b.name}
              onPress={() => restore(b)}
              disabled={!!busy}
              style={({ pressed }) => [styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: t.border }, { opacity: pressed ? 0.6 : 1 }]}
            >
              <View style={{ flex: 1 }}>
                <Text style={{ color: t.text, fontWeight: '600' }}>{fmtDay(b.date)}</Text>
                <Text style={{ color: t.muted, fontSize: 12 }}>{summary(b)}</Text>
              </View>
              <Icon name={ICONS.chevron} size={14} color={t.muted} />
            </Pressable>
          ))
        ) : (
          <Text style={{ color: t.muted, marginTop: 10 }}>No copies on your Mac yet.</Text>
        )
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  buttons: { flexDirection: 'row', gap: 8, marginTop: 12, marginBottom: 4 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10 },
});
