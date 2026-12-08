import { StyleSheet, Text, View } from 'react-native';

import { muscleLabel, type TrainingSummary } from '@/lib/training';
import { Card, ICONS, Stat, useTheme } from '@/lib/ui';
import { fmtLift, toDisplay, type Units } from '@/lib/units';

const r = (n: number) => Math.round(n).toLocaleString();
const shortDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

export function GymView({ data, units: u }: { data: TrainingSummary; units: Units }) {
  const t = useTheme();
  const rl = (kg: number) => r(toDisplay(kg, u));
  const weeks = data.weeks;
  const thisWeek = weeks.at(-1);
  const prior = weeks.slice(-5, -1);
  const avg = (f: (w: (typeof weeks)[number]) => number) => (prior.length ? prior.reduce((a, w) => a + f(w), 0) / prior.length : 0);
  const maxVol = Math.max(1, ...weeks.map((w) => w.volumeKg));
  const maxMuscle = Math.max(1, ...data.muscles.map((m) => Math.max(m.thisWeek, m.avgPrior4)));

  return (
    <>
        {thisWeek ? (
          <>
            <Card title="This week" icon={ICONS.calendar} tint={t.training}>
              <View style={styles.row}>
                <Stat label="workouts" value={String(thisWeek.workouts)} />
                <Stat label="hard sets" value={String(thisWeek.hardSets)} />
                <Stat label={`volume (${u})`} value={rl(thisWeek.volumeKg)} />
              </View>
              <Text style={[styles.note, { color: t.muted }]}>
                Previous 4-week average: {avg((w) => w.workouts).toFixed(1)} workouts, {r(avg((w) => w.hardSets))} sets,{' '}
                {rl(avg((w) => w.volumeKg))} {u}. Warm-up sets aren&apos;t counted.
              </Text>
            </Card>

            <Card title="Weekly volume" icon={ICONS.trend} tint={t.training}>
              <View style={styles.bars}>
                {weeks.map((w, i) => (
                  <View key={w.weekStart} style={styles.barCol}>
                    <View
                      style={{
                        height: Math.max(2, (w.volumeKg / maxVol) * 110),
                        width: '70%',
                        borderRadius: 4,
                        backgroundColor: i === weeks.length - 1 ? t.accent : t.border,
                      }}
                    />
                    <Text style={[styles.barLabel, { color: t.muted }]}>
                      {new Date(w.weekStart + 'T00:00:00').toLocaleDateString(undefined, { month: 'numeric', day: 'numeric' })}
                    </Text>
                  </View>
                ))}
              </View>
              <Text style={[styles.note, { color: t.muted }]}>This week is still in progress.</Text>
            </Card>

            <Card title="Strength (estimated 1-rep max)" icon={ICONS.gym} tint={t.training}>
              {data.lifts.length === 0 ? (
                <Text style={{ color: t.muted }}>Log a weighted lift at least twice to see trends.</Text>
              ) : (
                data.lifts.map((l) => {
                  const up = l.changePct !== null && l.changePct >= 1;
                  const down = l.changePct !== null && l.changePct <= -1;
                  return (
                    <View key={l.exerciseTemplateId} style={[styles.lift, { borderColor: t.border }]}>
                      <View style={{ flex: 1 }}>
                        <Text style={{ color: t.text, fontWeight: '600' }}>{l.title}</Text>
                        <Text style={{ color: t.muted, fontSize: 12 }}>
                          Best: {fmtLift(l.bestSet.weight_kg, u)} × {l.bestSet.reps} · {l.sessions} sessions
                        </Text>
                      </View>
                      <View style={{ alignItems: 'flex-end' }}>
                        <Text style={{ color: t.text, fontWeight: '700', fontVariant: ['tabular-nums'] }}>{rl(l.recentE1rm)} {u}</Text>
                        <Text style={{ fontSize: 12, color: up ? t.good : down ? t.bad : t.muted }}>
                          {l.changePct === null ? 'no 4–6 wk baseline' : `${l.changePct > 0 ? '+' : ''}${l.changePct}% vs 4–6 wks ago`}
                        </Text>
                      </View>
                    </View>
                  );
                })
              )}
              <Text style={[styles.note, { color: t.muted }]}>
                Estimated from your best set of 12 reps or fewer (Epley formula), so it can compare a heavy triple with a set of 8.
              </Text>
            </Card>

            <Card title="Sets per muscle group" icon={ICONS.body} tint={t.training}>
              {data.muscles.length === 0 ? (
                <Text style={{ color: t.muted }}>No sets logged yet.</Text>
              ) : (
                data.muscles.map((m) => (
                  <View key={m.muscle} style={styles.muscleRow}>
                    <Text style={[styles.muscleName, { color: t.text }]}>{muscleLabel(m.muscle)}</Text>
                    <View style={styles.muscleBarTrack}>
                      <View style={{ width: `${(m.avgPrior4 / maxMuscle) * 100}%`, height: 6, borderRadius: 3, backgroundColor: t.border }} />
                      <View style={{ width: `${(m.thisWeek / maxMuscle) * 100}%`, height: 6, borderRadius: 3, backgroundColor: t.accent, marginTop: 3 }} />
                    </View>
                    <Text style={[styles.muscleNum, { color: t.text }]}>{m.thisWeek}</Text>
                  </View>
                ))
              )}
              <Text style={[styles.note, { color: t.muted }]}>
                Blue is this week, grey is your 4-week average. A secondary muscle counts as half a set. Roughly 10–20 hard sets per muscle
                per week is a common target for muscle growth.
              </Text>
            </Card>

            <Card title="Recent workouts" icon={ICONS.workout} tint={t.training}>
              {data.recent.length === 0 ? (
                <Text style={{ color: t.muted }}>No workouts in the last 8 weeks.</Text>
              ) : (
                data.recent.map((w) => (
                  <View key={w.id} style={[styles.lift, { borderColor: t.border }]}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: t.text, fontWeight: '600' }}>{w.title}</Text>
                      <Text style={{ color: t.muted, fontSize: 12 }}>
                        {shortDate(w.start)} · {w.minutes} min · {w.exercises} exercises
                      </Text>
                    </View>
                    <Text style={{ color: t.text, fontVariant: ['tabular-nums'] }}>
                      {w.hardSets} sets · {rl(w.volumeKg)} {u}
                    </Text>
                  </View>
                ))
              )}
            </Card>
          </>
        ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row' },
  note: { fontSize: 12, marginTop: 10, lineHeight: 17 },
  bars: { flexDirection: 'row', alignItems: 'flex-end', height: 130 },
  barCol: { flex: 1, alignItems: 'center', justifyContent: 'flex-end' },
  barLabel: { fontSize: 10, marginTop: 4 },
  lift: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth },
  muscleRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6 },
  muscleName: { width: 100, fontSize: 13 },
  muscleBarTrack: { flex: 1, marginHorizontal: 8 },
  muscleNum: { width: 36, textAlign: 'right', fontVariant: ['tabular-nums'] },
});
