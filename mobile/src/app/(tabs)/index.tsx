import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BodyCard } from '@/components/BodyCard';
import { Celebration } from '@/components/Celebration';
import { DayWorkouts } from '@/components/DayWorkouts';
import { FocusCard } from '@/components/FocusCard';
import { StepsCard } from '@/components/StepsCard';
import { SyncButton } from '@/components/SyncButton';
import { TrophiesCard } from '@/components/TrophiesCard';
import { refreshAchievements } from '@/lib/achievements';
import { fetchCardioSummary, OFFLINE_MESSAGE } from '@/lib/api';
import type { CardioSummary } from '@/lib/coach-types';
import { activeFocus, focusMetrics } from '@/lib/focus';
import { loadGymSummary } from '@/lib/hevyImport';
import type { TrainingSummary } from '@/lib/training';

import { loadDayTraining, loadEnergyData, type DayTraining, type EnergyData } from '@/lib/data';
import { listAchievements, listMeasurements, markCelebrated, type Measurement, type StoredAchievement } from '@/lib/db';
import { classify, onTrack } from '@/lib/energy';
import { health } from '@/lib/health';
import { Card, Stat, useTheme } from '@/lib/ui';
import { fmtWeight, toDisplay } from '@/lib/units';

const r = (n: number) => Math.round(n).toLocaleString();

/** Healthy weekly rate of change as % of bodyweight, per goal. */
const RATE_RANGE = { lose: [-1, -0.5], gain: [0.25, 0.5], maintain: [-0.25, 0.25] } as const;

export default function Dashboard() {
  const db = useSQLiteContext();
  const t = useTheme();
  const [data, setData] = useState<EnergyData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [body, setBody] = useState<Measurement[]>([]);
  const [trophies, setTrophies] = useState<StoredAchievement[]>([]);
  const [celebrate, setCelebrate] = useState<StoredAchievement[]>([]);
  const [training, setTraining] = useState<DayTraining | null>(null);
  const [cardio, setCardio] = useState<CardioSummary | null>(null);
  const [gym, setGym] = useState<TrainingSummary | null>(null);
  const [focusLoading, setFocusLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    loadDayTraining(db, new Date())
      .then(setTraining)
      .catch((e: unknown) => setTraining({ entries: [], errors: [e instanceof Error ? e.message : String(e)] }));
    // Cardio and gym summaries feed the focus card; they load alongside, not before, the rest.
    Promise.allSettled([fetchCardioSummary(8), loadGymSummary(db)]).then(([c, g]) => {
      setCardio(c.status === 'fulfilled' ? c.value : null);
      setGym(g.status === 'fulfilled' ? g.value.summary : null);
      setFocusLoading(false);
    });
    try {
      const [energy, measurements] = await Promise.all([loadEnergyData(db), listMeasurements(db)]);
      setData(energy);
      setBody(measurements);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
    // Records and badges are checked in the background so the screen doesn't wait on them.
    refreshAchievements(db)
      .then(async (r) => {
        setCelebrate(r.celebrate);
        setTrophies(await listAchievements(db));
      })
      .catch(async () => setTrophies(await listAchievements(db).catch(() => [])));
  }, [db]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  if (!data) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }} edges={['top']}>
        <ScrollView contentContainerStyle={styles.container} refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}>
          <View style={styles.titleRow}>
          <Text style={[styles.h1, { color: t.text, marginBottom: 0 }]}>Today</Text>
          <SyncButton onSynced={load} />
        </View>
          {error ? <Text style={{ color: t.bad }}>{error}</Text> : null}
        </ScrollView>
      </SafeAreaView>
    );
  }

  const { settings, today } = data;
  const u = settings.units;
  const goal = settings.goals.body;

  // ---- 7-day balance ----
  const recent = data.days.slice(-7).filter((d) => d.intake !== null);
  const withBurn = recent.filter((d) => d.burned !== null);
  const avgIntake = recent.length ? recent.reduce((a, d) => a + (d.intake ?? 0), 0) / recent.length : null;
  const avgBurn = withBurn.length ? withBurn.reduce((a, d) => a + (d.burned ?? 0), 0) / withBurn.length : null;
  // Prefer the weight-trend estimate of maintenance once there's enough data; fall back to the watch.
  const maintenance = data.adaptive?.tdee ?? avgBurn;
  const avgBalance = avgIntake !== null && maintenance !== null ? avgIntake - maintenance : null;
  const status = avgBalance !== null ? classify(avgBalance) : null;
  const track = avgBalance !== null ? onTrack(goal.goal, goal.targetDelta, avgBalance) : null;
  const statusColor = status === 'deficit' ? t.good : status === 'surplus' ? t.warn : t.accent;

  // ---- protein ----
  const proteinTarget = data.latestWeightKg ? data.latestWeightKg * settings.goals.diet.proteinPerKg : null;
  const avgProtein = recent.length ? recent.reduce((a, d) => a + (d.protein_g ?? 0), 0) / recent.length : null;

  // ---- weight ----
  const pctPerWeek = data.trendKgPerWeek !== null && data.latestWeightKg ? (data.trendKgPerWeek / data.latestWeightKg) * 100 : null;
  const [lo, hi] = RATE_RANGE[goal.goal];
  const rateOk = pctPerWeek !== null && pctPerWeek >= lo && pctPerWeek <= hi;
  const toTarget = goal.targetWeightKg && data.latestWeightKg ? goal.targetWeightKg - data.latestWeightKg : null;
  const weeksToTarget =
    toTarget !== null && data.trendKgPerWeek && Math.sign(toTarget) === Math.sign(data.trendKgPerWeek) && Math.abs(toTarget) > 0.2
      ? toTarget / data.trendKgPerWeek
      : null;

  // ---- recovery (Garmin) ----
  const w = data.wellness;
  const rhrs = (w?.days ?? []).map((d) => d.restingHR).filter((v): v is number => !!v);
  const rhrToday = rhrs.at(-1) ?? null;
  const rhrAvg = rhrs.length > 3 ? rhrs.slice(-8, -1).reduce((a, b) => a + b, 0) / Math.min(7, rhrs.length - 1) : null;
  const hrv = w?.hrv.at(-1) ?? null;
  const sleep = w?.sleep.at(-1) ?? null;
  const vo2 = w?.vo2max.at(-1) ?? null;

  // ---- goal-based stats ----
  const focus = activeFocus(settings.goals);
  const focusInput = {
    goals: settings.goals,
    units: u,
    days: data.days,
    latestWeightKg: data.latestWeightKg,
    trendKgPerWeek: data.trendKgPerWeek,
    maintenance,
    wellness: w,
    cardio,
    gym,
    records: trophies,
    measurements: body,
  };
  const focusSections = focus.ids.map((id) => ({ id, metrics: focusMetrics(id, focusInput) }));

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }} edges={['top']}>
      <ScrollView contentContainerStyle={styles.container} refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}>
        <View style={styles.titleRow}>
          <Text style={[styles.h1, { color: t.text, marginBottom: 0 }]}>Today</Text>
          <SyncButton onSynced={load} />
        </View>
        {error ? <Text style={{ color: t.bad, marginBottom: 12 }}>{error}</Text> : null}
        {data.offline ? <Text style={{ color: t.warn, marginBottom: 12 }}>{`${OFFLINE_MESSAGE} Showing what's saved on this phone.`}</Text> : null}
        {!data.burnSource ? (
          <Card>
            <Text style={{ color: t.text }}>
              {health.enabled
                ? `No calories-burned data yet. Connect Garmin on the server or ${health.name} in Settings.`
                : 'No calories-burned data yet. Add your Garmin key to the server (see Settings → Connections).'}
            </Text>
          </Card>
        ) : null}

        <Card title="So far today">
          <View style={styles.row}>
            <Stat label="eaten" value={r(today.intake)} />
            <Stat label="burned" value={today.burned !== null ? r(today.burned) : '—'} />
            <Stat label="balance" value={today.burned !== null ? r(today.intake - today.burned) : '—'} />
          </View>
          {proteinTarget ? (
            <View style={{ marginTop: 14 }}>
              <View style={styles.between}>
                <Text style={{ color: t.text, fontWeight: '600' }}>Protein</Text>
                <Text style={{ color: t.text, fontVariant: ['tabular-nums'] }}>
                  {r(today.protein_g)} / {r(proteinTarget)} g
                </Text>
              </View>
              <View style={[styles.track, { backgroundColor: t.border }]}>
                <View
                  style={{
                    width: `${Math.min(100, (today.protein_g / proteinTarget) * 100)}%`,
                    height: 8,
                    borderRadius: 4,
                    backgroundColor: today.protein_g >= proteinTarget * 0.9 ? t.good : t.accent,
                  }}
                />
              </View>
            </View>
          ) : null}
          <Text style={[styles.note, { color: t.muted }]}>
            {`Burned keeps going up all day, so today's balance only means something at the end of the day.${data.burnSource ? ` Burned is from ${data.burnSource}.` : ''}`}
          </Text>
        </Card>

        <FocusCard sections={focusSections} inferred={focus.inferred} loading={focusLoading} />
        <DayWorkouts
          title="Workouts today"
          entries={training?.entries ?? null}
          errors={training?.errors ?? []}
          units={u}
          emptyText="No workouts yet today. Runs, swims and rides show up once your watch syncs to Garmin Connect; gym sessions once they're in Hevy."
        />
        {w ? <StepsCard days={w.days} /> : null}
        <TrophiesCard items={trophies} units={u} />
        <Card title="Last 7 days">
          {status && track && avgIntake !== null && maintenance !== null ? (
            <>
              <Text style={[styles.status, { color: statusColor }]}>
                {status === 'maintenance' ? 'At maintenance' : `In a ${status}`} · {avgBalance! > 0 ? '+' : ''}
                {r(avgBalance!)} kcal/day
              </Text>
              <Text style={{ color: track.ok ? t.good : t.warn, marginTop: 4 }}>{track.message}</Text>
              <View style={[styles.row, { marginTop: 14 }]}>
                <Stat label="avg eaten" value={r(avgIntake)} />
                <Stat label="maintenance" value={r(maintenance)} />
                <Stat label="avg protein" value={avgProtein !== null ? `${r(avgProtein)}g` : '—'} />
              </View>
              <Text style={[styles.note, { color: t.muted }]}>
                {data.adaptive
                  ? 'Maintenance is calculated from your weight trend.'
                  : 'Maintenance is from your watch, which often overestimates. Log 10 days and weigh in a few times to get a better estimate.'}{' '}
                Based on {recent.length} logged day{recent.length === 1 ? '' : 's'}.
              </Text>
            </>
          ) : (
            <Text style={{ color: t.muted }}>{"Log meals for a few days to see how you're tracking."}</Text>
          )}
        </Card>

        <Card title="Body weight">
          {data.latestWeightKg ? (
            <>
              <View style={styles.row}>
                <Stat label="latest" value={fmtWeight(data.latestWeightKg, u)} />
                <Stat
                  label={`${u} / week`}
                  value={data.trendKgPerWeek !== null ? `${data.trendKgPerWeek > 0 ? '+' : ''}${toDisplay(data.trendKgPerWeek, u).toFixed(2)}` : '—'}
                  color={pctPerWeek === null ? undefined : rateOk ? t.good : t.warn}
                />
                <Stat label="% / week" value={pctPerWeek !== null ? `${pctPerWeek > 0 ? '+' : ''}${pctPerWeek.toFixed(2)}%` : '—'} />
              </View>
              <Text style={[styles.note, { color: t.muted }]}>
                {pctPerWeek === null
                  ? 'Weigh in at least 4 times over a few weeks to see your trend.'
                  : `Healthy range for your goal: ${lo}% to ${hi}% per week. `}
                {toTarget !== null && goal.targetWeightKg
                  ? `${fmtWeight(Math.abs(toTarget), u)} to go to ${fmtWeight(goal.targetWeightKg, u)}${
                      weeksToTarget ? `, about ${Math.ceil(weeksToTarget)} weeks at this rate` : ''
                    }.`
                  : ''}
              </Text>
            </>
          ) : (
            <Text style={{ color: t.muted }}>{health.enabled
                ? `No weigh-ins found in ${health.name} or Garmin. Weigh-ins from a smart scale or entered by hand will show up here.`
                : 'No weigh-ins found in Garmin. Use a Garmin scale, or log your weight in the Garmin Connect app.'}</Text>
          )}
        </Card>
        <BodyCard rows={body} weights={data.weights} units={u} />

        {data.adaptive ? (
          <Card title="Your real maintenance">
            <View style={styles.row}>
              <Stat label="from weight trend" value={r(data.adaptive.tdee)} />
              <Stat label="watch says" value={avgBurn ? r(avgBurn) : '—'} />
            </View>
            <Text style={[styles.note, { color: t.muted }]}>
              Based on {data.adaptive.daysUsed} logged days averaging {r(data.adaptive.avgIntake)} kcal.
            </Text>
          </Card>
        ) : null}

        {w && (rhrToday || hrv || sleep || vo2) ? (
          <Card title="Recovery (Garmin)">
            <View style={styles.row}>
              <Stat
                label={rhrAvg ? `resting HR (avg ${Math.round(rhrAvg)})` : 'resting HR'}
                value={rhrToday ? String(rhrToday) : '—'}
                color={rhrToday && rhrAvg && rhrToday - rhrAvg >= 5 ? t.warn : undefined}
              />
              <Stat label={hrv?.status ? `HRV · ${hrv.status.toLowerCase()}` : 'HRV'} value={hrv?.lastNightAvg ? String(Math.round(hrv.lastNightAvg)) : '—'} />
              <Stat label="sleep (h)" value={sleep ? sleep.hours.toFixed(1) : '—'} color={sleep && sleep.hours < 6.5 ? t.warn : undefined} />
              <Stat label="VO₂ max" value={vo2 ? vo2.value.toFixed(0) : '—'} />
            </View>
            <Text style={[styles.note, { color: t.muted }]}>
              A resting heart rate 5+ bpm above your average, or HRV below baseline for several days, usually means you need more recovery.
            </Text>
          </Card>
        ) : null}

        <Card title="Meals today">
          {today.meals.length === 0 ? (
            <Text style={{ color: t.muted }}>Nothing logged yet.</Text>
          ) : (
            today.meals.map((m) => (
              <Pressable key={m.id} onPress={() => router.push(`/meal/${m.id}`)} style={styles.meal}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: t.text, fontWeight: '600' }}>{m.label}</Text>
                  <Text style={{ color: t.muted, fontSize: 12 }}>
                    P {r(m.protein_g)}g · C {r(m.carbs_g)}g · F {r(m.fat_g)}g
                  </Text>
                </View>
                <Text style={{ color: t.text, fontVariant: ['tabular-nums'] }}>{r(m.calories)} kcal ›</Text>
              </Pressable>
            ))
          )}
          {today.meals.length ? <Text style={[styles.note, { color: t.muted }]}>Tap a meal to correct or delete it.</Text> : null}
        </Card>
      </ScrollView>
      <Celebration
        items={celebrate}
        units={u}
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
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  h1: { fontSize: 32, fontWeight: '800', marginBottom: 12 },
  row: { flexDirection: 'row' },
  between: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 },
  track: { height: 8, borderRadius: 4, overflow: 'hidden' },
  status: { fontSize: 22, fontWeight: '700' },
  note: { fontSize: 12, marginTop: 10, lineHeight: 17 },
  meal: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10 },
});
