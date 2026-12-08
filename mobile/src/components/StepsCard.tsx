import { StyleSheet, Text, View } from 'react-native';

import type { Wellness } from '@/lib/coach-types';
import { dayKey } from '@/lib/energy';
import { Card, ICONS, Stat, useTheme } from '@/lib/ui';

const r = (n: number) => Math.round(n).toLocaleString();

/** Today's steps against the Garmin step goal, plus the last 7 days. */
export function StepsCard({ days }: { days: Wellness['days'] }) {
  const t = useTheme();
  const withSteps = days.filter((d) => d.steps !== null && d.steps !== undefined);
  if (!withSteps.length) return null;
  const todayKey = dayKey(new Date());
  const today = withSteps.find((d) => d.date === todayKey);
  const past7 = withSteps.filter((d) => d.date < todayKey).slice(-7);
  const goal = today?.stepGoal ?? past7.at(-1)?.stepGoal ?? null;
  const steps = today?.steps ?? 0;
  const avg = past7.length ? past7.reduce((a, d) => a + (d.steps ?? 0), 0) / past7.length : null;
  const hitDays = past7.filter((d) => d.steps && d.stepGoal && d.steps >= d.stepGoal).length;
  const done = goal ? steps >= goal : false;

  return (
    <Card title="Steps" icon={ICONS.steps} tint={t.training}>
      <View style={styles.between}>
        <Text style={[styles.big, { color: t.text }]}>{r(steps)}</Text>
        {goal ? <Text style={{ color: done ? t.good : t.muted, fontWeight: '600' }}>{done ? 'Goal hit 🎉' : `${r(goal - steps)} to go`}</Text> : null}
      </View>
      {goal ? (
        <View style={[styles.track, { backgroundColor: t.border }]}>
          <View style={{ width: `${Math.min(100, (steps / goal) * 100)}%`, height: 8, borderRadius: 4, backgroundColor: done ? t.good : t.accent }} />
        </View>
      ) : null}
      <View style={[styles.row, { marginTop: 12 }]}>
        <Stat label="goal" value={goal ? r(goal) : '—'} />
        <Stat label="7-day average" value={avg !== null ? r(avg) : '—'} />
        <Stat label="goal hit (7 days)" value={past7.length ? `${hitDays}/${past7.length}` : '—'} />
      </View>
      <Text style={[styles.note, { color: t.muted }]}>From Garmin. Tap sync at the top to pull your latest steps.</Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row' },
  between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  big: { fontSize: 28, fontWeight: '800', fontVariant: ['tabular-nums'] },
  track: { height: 8, borderRadius: 4, marginTop: 8, overflow: 'hidden' },
  note: { fontSize: 12, marginTop: 10, lineHeight: 17 },
});
