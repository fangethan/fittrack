import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Celebration } from '@/components/Celebration';
import { CATEGORY_EMOJI, fmtAchievement, refreshAchievements, type AchievementsData } from '@/lib/achievements';
import { achievementHistory, getSettings, listAchievements, markCelebrated, type StoredAchievement } from '@/lib/db';
import { Card, Stat, useTheme } from '@/lib/ui';
import type { Units } from '@/lib/units';

const SECTIONS = [
  { id: 'gym', title: 'Gym' },
  { id: 'running', title: 'Running' },
  { id: 'swimming', title: 'Swimming' },
  { id: 'cycling', title: 'Cycling' },
  { id: 'steps', title: 'Steps' },
  { id: 'diet', title: 'Diet' },
];
const fmtDate = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const isNew = (d: string) => Date.now() - new Date(d + 'T12:00:00').getTime() < 14 * 86_400_000;

export default function Trophies() {
  const db = useSQLiteContext();
  const t = useTheme();
  const [units, setUnits] = useState<Units>('kg');
  const [items, setItems] = useState<StoredAchievement[]>([]);
  const [extra, setExtra] = useState<AchievementsData | null>(null);
  const [celebrate, setCelebrate] = useState<StoredAchievement[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [history, setHistory] = useState<{ value: number; date: string }[]>([]);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const s = await getSettings(db);
      setUnits(s.units);
      setItems(await listAchievements(db)); // show what's remembered straight away
      const fresh = await refreshAchievements(db);
      setExtra(fresh);
      setCelebrate(fresh.celebrate);
      setItems(await listAchievements(db));
    } finally {
      setLoading(false);
    }
  }, [db]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const toggle = async (key: string) => {
    if (open === key) return setOpen(null);
    setOpen(key);
    setHistory(await achievementHistory(db, key));
  };

  const records = items.filter((a) => a.category !== 'badge');
  const gymFirst = (a: StoredAchievement, b: StoredAchievement) =>
    a.category === 'gym' && b.category === 'gym' ? (a.unit === 'kg_e1rm' ? 0 : 1) - (b.unit === 'kg_e1rm' ? 0 : 1) || a.label.localeCompare(b.label) : 0;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }} edges={['top']}>
      <ScrollView contentContainerStyle={styles.container} refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}>
        <Pressable onPress={() => router.back()} hitSlop={10}>
          <Text style={{ color: t.accent, fontSize: 16, marginBottom: 8 }}>‹ Back</Text>
        </Pressable>
        <Text style={[styles.h1, { color: t.text }]}>🏆 Trophies</Text>

        {extra ? (
          <Card title="Streaks">
            <View style={styles.row}>
              <Stat label="step goal 🔥" value={extra.streaks.steps ? `${extra.streaks.steps.current}d` : '—'} />
              <Stat label="best step streak" value={extra.streaks.steps ? `${extra.streaks.steps.best}d` : '—'} />
              <Stat label="meals logged 🔥" value={`${extra.streaks.logging.current}d`} />
            </View>
            <Text style={[styles.note, { color: t.muted }]}>Streaks count days in a row. Keep them alive!</Text>
          </Card>
        ) : null}

        {SECTIONS.map((sec) => {
          const mine = records.filter((a) => a.category === sec.id).sort(gymFirst);
          if (!mine.length) return null;
          return (
            <Card key={sec.id} title={`${CATEGORY_EMOJI[sec.id]} ${sec.title}`}>
              {mine.map((a) => (
                <Pressable key={a.key} onPress={() => toggle(a.key)} style={[styles.rec, { borderColor: t.border }]}>
                  <View style={styles.recTop}>
                    <View style={{ flex: 1, paddingRight: 8 }}>
                      <Text style={{ color: t.text, fontWeight: '600' }}>
                        {a.label}
                        {isNew(a.date) ? <Text style={{ color: t.good, fontWeight: '800' }}>  NEW</Text> : null}
                      </Text>
                      <Text style={{ color: t.muted, fontSize: 12 }}>
                        {fmtDate(a.date)}
                        {a.detail ? ` · ${a.detail}` : ''}
                      </Text>
                    </View>
                    <Text style={{ color: t.text, fontWeight: '700', fontVariant: ['tabular-nums'] }}>{fmtAchievement(a, units)}</Text>
                  </View>
                  {open === a.key ? (
                    <View style={{ marginTop: 6 }}>
                      {history.length > 1 ? (
                        history.map((h) => (
                          <Text key={h.date + h.value} style={{ color: t.muted, fontSize: 12 }}>
                            {fmtDate(h.date)}: {fmtAchievement({ value: h.value, unit: a.unit, category: a.category }, units)}
                          </Text>
                        ))
                      ) : (
                        <Text style={{ color: t.muted, fontSize: 12 }}>Beat it and FitTrack will keep a history of every time you do.</Text>
                      )}
                    </View>
                  ) : null}
                </Pressable>
              ))}
            </Card>
          );
        })}
        {!records.length && !loading ? (
          <Card>
            <Text style={{ color: t.muted, lineHeight: 20 }}>
              No records yet. Import your Hevy workouts, connect Garmin, or log meals a few days in a row to start collecting.
            </Text>
          </Card>
        ) : null}

        {extra ? (
          <Card title="🏅 Badges">
            {extra.badges.map((b) => {
              const prevAt = b.unlocked.at(-1)?.at ?? 0;
              const pct = b.next ? Math.min(100, ((b.value - prevAt) / (b.next.at - prevAt)) * 100) : 100;
              return (
                <View key={b.id} style={[styles.rec, { borderColor: t.border }]}>
                  <View style={styles.recTop}>
                    <Text style={styles.badgeEmoji}>{b.emoji}</Text>
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: t.text, fontWeight: '600' }}>
                        {b.unlocked.at(-1)?.label ?? b.next?.label ?? ''}
                        {b.unlocked.length ? ' ✓' : ''}
                      </Text>
                      <Text style={{ color: t.muted, fontSize: 12 }}>
                        {b.next ? `Next: ${b.next.label} (${Math.floor(b.value).toLocaleString()} so far)` : 'All levels unlocked!'}
                      </Text>
                      <View style={[styles.track, { backgroundColor: t.border }]}>
                        <View style={{ width: `${pct}%`, height: 6, borderRadius: 3, backgroundColor: b.next ? t.accent : t.good }} />
                      </View>
                    </View>
                    <Text style={{ color: t.muted, fontSize: 12, marginLeft: 8 }}>
                      {b.unlocked.length}/{b.levels}
                    </Text>
                  </View>
                </View>
              );
            })}
          </Card>
        ) : null}
        {extra?.garminError ? <Text style={{ color: t.muted, fontSize: 12 }}>Couldn&apos;t get Garmin records: {extra.garminError}</Text> : null}
      </ScrollView>
      <Celebration
        items={celebrate}
        units={units}
        onClose={async () => {
          await markCelebrated(db, celebrate.map((a) => a.key));
          setCelebrate([]);
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, paddingBottom: 40 },
  h1: { fontSize: 32, fontWeight: '800', marginBottom: 12 },
  row: { flexDirection: 'row' },
  note: { fontSize: 12, marginTop: 10, lineHeight: 17 },
  rec: { paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth },
  recTop: { flexDirection: 'row', alignItems: 'center' },
  badgeEmoji: { fontSize: 26, marginRight: 10 },
  track: { height: 6, borderRadius: 3, marginTop: 6, overflow: 'hidden' },
});
