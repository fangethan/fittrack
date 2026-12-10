import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BodyCard } from '@/components/BodyCard';
import { Button } from '@/components/Button';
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
import { Banner, Card, Icon, IconButton, ICONS, layout, Note, ProgressBar, ProgressRing, ScreenHeader, Stat, useTheme } from '@/lib/ui';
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

  const header = (
    <ScreenHeader
      eyebrow={new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}
      title="Today"
      right={
        <>
          <SyncButton onSynced={load} />
          <IconButton icon={ICONS.settings} label="Settings" onPress={() => router.push('/settings')} />
        </>
      }
    />
  );

  if (!data) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }} edges={['top']}>
        <ScrollView contentContainerStyle={layout.screen} refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}>
          {header}
          {error ? <Banner kind="error">{error}</Banner> : null}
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

  // ---- today's calorie target: maintenance adjusted by the goal's daily deficit or surplus ----
  const goalDelta = goal.goal === 'lose' ? -goal.targetDelta : goal.goal === 'gain' ? goal.targetDelta : 0;
  const target = maintenance !== null ? Math.max(1200, maintenance + goalDelta) : null;
  const remaining = target !== null ? target - today.intake : null;
  const over = remaining !== null && remaining < -target! * 0.05;
  const carbs = today.meals.reduce((a, m) => a + m.carbs_g, 0);
  const fat = today.meals.reduce((a, m) => a + m.fat_g, 0);

  const sideStat = (label: string, value: string, color: string) => (
    <View style={styles.side}>
      <Text style={[styles.sideLabel, { color: t.muted }]}>{label}</Text>
      <Text style={[styles.sideValue, { color }]} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
    </View>
  );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }} edges={['top']}>
      <ScrollView contentContainerStyle={layout.screen} refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}>
        {header}
        {error ? <Banner kind="error">{error}</Banner> : null}
        {data.offline ? <Banner kind="warn">{`${OFFLINE_MESSAGE} Showing what's saved on this phone.`}</Banner> : null}
        {!data.burnSource ? (
          <Banner kind="info">
            {health.enabled
              ? `No calories-burned data yet. Connect Garmin on the server or ${health.name} in Settings.`
              : 'No calories-burned data yet. Add your Garmin key to the server (see Settings → Connections).'}
          </Banner>
        ) : null}

        <Card title="Energy" icon={ICONS.energy} tint={t.energy}>
          <View style={styles.hero}>
            <ProgressRing progress={target ? today.intake / target : 0} size={150} stroke={15} color={over ? t.warn : t.energy}>
              <Text style={[styles.ringValue, { color: t.text }]}>{r(today.intake)}</Text>
              <Text style={[styles.ringLabel, { color: t.muted }]}>{target ? `of ${r(target)} kcal` : 'kcal eaten'}</Text>
            </ProgressRing>
            <View style={{ flex: 1, gap: 12 }}>
              {sideStat(
                remaining === null ? 'Target' : remaining >= 0 ? 'Left to eat' : 'Over target',
                remaining === null ? '—' : r(Math.abs(remaining)),
                remaining !== null && remaining < 0 ? t.warn : t.text,
              )}
              {sideStat('Burned so far', today.burned !== null ? r(today.burned) : '—', t.text)}
              {sideStat(
                'Balance',
                today.burned !== null ? `${today.intake - today.burned > 0 ? '+' : ''}${r(today.intake - today.burned)}` : '—',
                t.text,
              )}
            </View>
          </View>
          <View style={styles.macros}>
            <ProgressBar label="Protein" value={today.protein_g} target={proteinTarget} unit="g" color={t.protein} />
            <View style={layout.row}>
              <View style={{ flex: 1, marginRight: 12 }}>
                <ProgressBar label="Carbs" value={carbs} unit="g" color={t.carbs} />
              </View>
              <ProgressBar label="Fat" value={fat} unit="g" color={t.fat} />
            </View>
          </View>
          <Note>
            {target
              ? `Target = ${data.adaptive ? 'your maintenance from your weight trend' : 'maintenance from your watch'} ${goalDelta < 0 ? `minus your ${r(-goalDelta)} kcal deficit` : goalDelta > 0 ? `plus your ${r(goalDelta)} kcal surplus` : ''}. `
              : ''}
            {`Burned keeps rising through the day${data.burnSource ? ` (from ${data.burnSource})` : ''}, so the balance settles by evening.`}
          </Note>
          {!data.goalsSet ? (
            <Pressable onPress={() => router.push('/goals')} style={({ pressed }) => [styles.goalPrompt, { backgroundColor: `${t.accent}1F`, opacity: pressed ? 0.7 : 1 }]}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: t.text, fontWeight: '600' }}>Using the default goal</Text>
                <Text style={{ color: t.muted, fontSize: 12, marginTop: 2, lineHeight: 17 }}>
                  Lose fat with a 500 kcal daily deficit. Set your own goal, target weight and protein.
                </Text>
              </View>
              <Icon name={ICONS.chevron} size={14} color={t.accent} />
            </Pressable>
          ) : null}
        </Card>

        <View style={styles.actions}>
          <Button title="Log a meal" icon={ICONS.plus} onPress={() => router.navigate('/log')} />
          <Button title="Body" icon={ICONS.body} variant="secondary" onPress={() => router.push('/body')} />
        </View>

        <Card title="Meals today" icon={ICONS.food} tint={t.energy} right={today.meals.length ? <Text style={{ color: t.muted, fontSize: 13 }}>{today.meals.length}</Text> : undefined}>
          {today.meals.length === 0 ? (
            <Text style={{ color: t.muted }}>Nothing logged yet. Snap a photo or describe what you ate.</Text>
          ) : (
            today.meals.map((m, i) => (
              <Pressable
                key={m.id}
                onPress={() => router.push(`/meal/${m.id}`)}
                style={({ pressed }) => [styles.meal, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.border }, pressed && { opacity: 0.6 }]}
              >
                <View style={{ flex: 1 }}>
                  <Text style={{ color: t.text, fontWeight: '600', fontSize: 15 }} numberOfLines={1}>
                    {m.label}
                  </Text>
                  <Text style={{ color: t.muted, fontSize: 12, marginTop: 2 }}>
                    {new Date(m.eatenAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} · P {r(m.protein_g)} · C {r(m.carbs_g)} · F {r(m.fat_g)}
                  </Text>
                </View>
                <Text style={[styles.mealKcal, { color: t.text }]}>{r(m.calories)}</Text>
                <Text style={{ color: t.muted, fontSize: 12, marginLeft: 3, marginRight: 6 }}>kcal</Text>
                <Icon name={ICONS.chevron} size={12} color={t.muted} />
              </Pressable>
            ))
          )}
        </Card>

        <DayWorkouts
          title="Workouts today"
          entries={training?.entries ?? null}
          errors={training?.errors ?? []}
          units={u}
          emptyText="No workouts yet today. Runs, swims and rides show up once your watch syncs to Garmin Connect; gym sessions once they're in Hevy."
        />
        <FocusCard sections={focusSections} inferred={focus.inferred} loading={focusLoading} />

        {w && (rhrToday || hrv || sleep || vo2) ? (
          <Card title="Recovery" icon={ICONS.heart} tint={t.recovery}>
            <View style={layout.row}>
              <Stat
                label={rhrAvg ? `resting HR · avg ${Math.round(rhrAvg)}` : 'resting HR'}
                value={rhrToday ? String(rhrToday) : '—'}
                color={rhrToday && rhrAvg && rhrToday - rhrAvg >= 5 ? t.warn : undefined}
              />
              <Stat label={hrv?.status ? `HRV · ${hrv.status.toLowerCase()}` : 'HRV'} value={hrv?.lastNightAvg ? String(Math.round(hrv.lastNightAvg)) : '—'} />
              <Stat label="sleep" unit="h" value={sleep ? sleep.hours.toFixed(1) : '—'} color={sleep && sleep.hours < 6.5 ? t.warn : undefined} />
              <Stat label="VO₂ max" value={vo2 ? vo2.value.toFixed(0) : '—'} />
            </View>
            <Note>A resting heart rate 5+ bpm above your average, or HRV below baseline for several days, usually means you need more recovery.</Note>
          </Card>
        ) : null}
        {w ? <StepsCard days={w.days} /> : null}

        <Card title="Last 7 days" icon={ICONS.trend} tint={t.accent}>
          {status && track && avgIntake !== null && maintenance !== null ? (
            <>
              <Text style={[styles.status, { color: statusColor }]}>
                {status === 'maintenance' ? 'At maintenance' : `In a ${status}`}
                <Text style={{ color: t.muted, fontSize: 15, fontWeight: '600' }}>{`  ${avgBalance! > 0 ? '+' : ''}${r(avgBalance!)} kcal/day`}</Text>
              </Text>
              <Text style={{ color: track.ok ? t.good : t.warn, marginTop: 4 }}>{track.message}</Text>
              <View style={[layout.row, { marginTop: 16 }]}>
                <Stat label="avg eaten" value={r(avgIntake)} />
                <Stat label="maintenance" value={r(maintenance)} />
                <Stat label="avg protein" value={avgProtein !== null ? `${r(avgProtein)}g` : '—'} />
              </View>
              <Note>
                {data.adaptive
                  ? 'Maintenance is calculated from your weight trend.'
                  : 'Maintenance is from your watch, which often overestimates. Log 10 days and weigh in a few times to get a better estimate.'}{' '}
                Based on {recent.length} logged day{recent.length === 1 ? '' : 's'}.
              </Note>
            </>
          ) : (
            <Text style={{ color: t.muted }}>{"Log meals for a few days to see how you're tracking."}</Text>
          )}
        </Card>

        <Card title="Body weight" icon={ICONS.weight} tint={t.body}>
          {data.latestWeightKg ? (
            <>
              <View style={layout.row}>
                <Stat label="latest" value={fmtWeight(data.latestWeightKg, u)} />
                <Stat
                  label={`${u} / week`}
                  value={data.trendKgPerWeek !== null ? `${data.trendKgPerWeek > 0 ? '+' : ''}${toDisplay(data.trendKgPerWeek, u).toFixed(2)}` : '—'}
                  color={pctPerWeek === null ? undefined : rateOk ? t.good : t.warn}
                />
                <Stat label="% / week" value={pctPerWeek !== null ? `${pctPerWeek > 0 ? '+' : ''}${pctPerWeek.toFixed(2)}%` : '—'} />
              </View>
              <Note>
                {pctPerWeek === null ? 'Weigh in at least 4 times over a few weeks to see your trend.' : `Healthy range for your goal: ${lo}% to ${hi}% per week. `}
                {toTarget !== null && goal.targetWeightKg
                  ? `${fmtWeight(Math.abs(toTarget), u)} to go to ${fmtWeight(goal.targetWeightKg, u)}${weeksToTarget ? `, about ${Math.ceil(weeksToTarget)} weeks at this rate` : ''}.`
                  : ''}
              </Note>
            </>
          ) : (
            <Text style={{ color: t.muted }}>
              {health.enabled
                ? `No weigh-ins found in ${health.name} or Garmin. Weigh-ins from a smart scale or entered by hand will show up here.`
                : 'No weigh-ins found in Garmin. Use a Garmin scale, or log your weight in the Garmin Connect app.'}
            </Text>
          )}
        </Card>
        <BodyCard rows={body} weights={data.weights} units={u} />

        {data.adaptive ? (
          <Card title="Your real maintenance" icon={ICONS.target} tint={t.energy}>
            <View style={layout.row}>
              <Stat label="from weight trend" value={r(data.adaptive.tdee)} />
              <Stat label="watch says" value={avgBurn ? r(avgBurn) : '—'} />
            </View>
            <Note>
              Based on {data.adaptive.daysUsed} logged days averaging {r(data.adaptive.avgIntake)} kcal.
            </Note>
          </Card>
        ) : null}
        <TrophiesCard items={trophies} units={u} />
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
  goalPrompt: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 14, padding: 12, marginTop: 12 },
  hero: { flexDirection: 'row', alignItems: 'center', gap: 18 },
  ringValue: { fontSize: 30, fontWeight: '800', fontVariant: ['tabular-nums'], letterSpacing: -0.8 },
  ringLabel: { fontSize: 12, marginTop: 1 },
  side: {},
  sideLabel: { fontSize: 12, fontWeight: '600' },
  sideValue: { fontSize: 20, fontWeight: '700', fontVariant: ['tabular-nums'], marginTop: 1 },
  macros: { marginTop: 18, gap: 12 },
  actions: { flexDirection: 'row', gap: 10, marginBottom: 14 },
  status: { fontSize: 22, fontWeight: '700' },
  meal: { flexDirection: 'row', alignItems: 'center', paddingVertical: 11 },
  mealKcal: { fontSize: 16, fontWeight: '700', fontVariant: ['tabular-nums'] },
});
