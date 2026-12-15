import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BodyCard } from '@/components/BodyCard';
import { Celebration } from '@/components/Celebration';
import { FocusCard } from '@/components/FocusCard';
import { SyncButton } from '@/components/SyncButton';
import { refreshAchievements } from '@/lib/achievements';
import { fetchCardioSummary, OFFLINE_MESSAGE } from '@/lib/api';
import type { CardioSummary } from '@/lib/coach-types';
import { activeFocus, focusMetrics } from '@/lib/focus';
import { loadGymSummary } from '@/lib/hevyImport';
import type { TrainingSummary } from '@/lib/training';

import { loadDayTraining, loadEnergyData, type DayTraining, type EnergyData } from '@/lib/data';
import { listAchievements, listMeasurements, markCelebrated, type Measurement, type StoredAchievement } from '@/lib/db';
import { gymTotals } from '@/lib/day';
import { classify, dayKey, nextStep, onTrack } from '@/lib/energy';
import { health } from '@/lib/health';
import { Banner, Card, Icon, IconButton, type IconName, ICONS, layout, Note, ProgressRing, ScreenHeader, Stat, useTheme } from '@/lib/ui';
import { fmtWeight, toDisplay } from '@/lib/units';

const r = (n: number) => Math.round(n).toLocaleString();
/** "+0.3", "−0.4", or "0.0" when it rounds to zero. */
const signedRate = (v: number) => (Math.abs(v) < 0.05 ? '0.0' : `${v > 0 ? '+' : '−'}${Math.abs(v).toFixed(1)}`);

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

  // ---- recovery (Garmin) ----
  const w = data.wellness;
  const rhrs = (w?.days ?? []).map((d) => d.restingHR).filter((v): v is number => !!v);
  const rhrToday = rhrs.at(-1) ?? null;
  const rhrAvg = rhrs.length > 3 ? rhrs.slice(-8, -1).reduce((a, b) => a + b, 0) / Math.min(7, rhrs.length - 1) : null;
  const hrv = w?.hrv.at(-1) ?? null;
  const sleep = w?.sleep.at(-1) ?? null;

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


  const tip = nextStep({ meals: today.meals.length, remaining, proteinLeft: proteinTarget ? proteinTarget - today.protein_g : null });
  const todayKey = dayKey(new Date());
  const stepsToday = w?.days.find((d) => d.date === todayKey) ?? null;
  const stepGoal = stepsToday?.stepGoal ?? null;

  // ---- workout tile: the day's first session, and how many more ----
  const entries = training?.entries ?? null;
  const first = entries?.[0] ?? null;
  const firstName = first ? (first.kind === 'gym' ? first.workout.title : first.session.name) : null;
  const firstMin = first ? (first.kind === 'gym' ? gymTotals(first.workout).minutes : Math.round(first.session.minutes)) : 0;
  const workoutValue = entries === null ? '…' : firstName ?? 'Rest day';
  const workoutSub = training?.errors.length
    ? "Couldn't load everything"
    : first
      ? `${firstMin} min${entries!.length > 1 ? ` · +${entries!.length - 1} more` : ''}`
      : 'Nothing recorded yet';

  const tile = (title: string, icon: IconName, tint: string, value: string, sub: string, subColor?: string, onPress?: () => void) => (
    <Card title={title} icon={icon} tint={tint} onPress={onPress} style={styles.tile}>
      <Text style={[styles.tileValue, { color: t.text }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
        {value}
      </Text>
      <Text style={[styles.tileSub, { color: subColor ?? t.muted }]} numberOfLines={2}>
        {sub}
      </Text>
    </Card>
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

        <Card>
          <View style={styles.hero}>
            <ProgressRing progress={target ? today.intake / target : 0} size={184} stroke={18} color={over ? t.warn : t.energy}>
              <ProgressRing progress={proteinTarget ? today.protein_g / proteinTarget : 0} size={136} stroke={14} color={t.protein}>
                <Text style={[styles.ringValue, { color: t.text }]}>{r(remaining === null ? today.intake : Math.abs(remaining))}</Text>
                <Text style={[styles.ringLabel, { color: t.muted }]}>{remaining === null ? 'kcal eaten' : remaining >= 0 ? 'kcal left' : 'kcal over'}</Text>
              </ProgressRing>
            </ProgressRing>
          </View>
          <View style={[layout.row, { marginTop: 14 }]}>
            <Stat label={target ? `of ${r(target)} eaten` : 'eaten'} value={r(today.intake)} />
            <Stat label={proteinTarget ? `of ${r(proteinTarget)} g protein` : 'protein'} value={`${r(today.protein_g)} g`} />
            <Stat label="burned so far" value={today.burned !== null ? r(today.burned) : '—'} />
          </View>
          <Text style={[styles.macros, { color: t.muted }]}>{`Carbs ${r(carbs)} g · Fat ${r(fat)} g`}</Text>
          {tip ? (
            <View style={[styles.tip, { backgroundColor: t.cardAlt }]}>
              <Icon name={ICONS.sparkles} size={16} color={t.accent} />
              <Text style={[styles.tipText, { color: t.text }]}>{tip}</Text>
            </View>
          ) : null}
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

        <View style={styles.tiles}>
          {tile('Workout', ICONS.gym, t.training, workoutValue, workoutSub, training?.errors.length ? t.warn : undefined, () => router.push(`/day/${dayKey(new Date())}`))}
          <Card title="Steps" icon={ICONS.steps} tint={t.training} style={styles.tile}>
            <Text style={[styles.tileValue, { color: t.text }]}>{stepsToday ? r(stepsToday.steps ?? 0) : '—'}</Text>
            {stepGoal ? (
              <View style={[styles.track, { backgroundColor: t.border }]}>
                <View style={{ width: `${Math.min(100, ((stepsToday?.steps ?? 0) / stepGoal) * 100)}%`, height: 5, borderRadius: 3, backgroundColor: t.training }} />
              </View>
            ) : null}
            <Text style={[styles.tileSub, { color: t.muted }]}>{stepGoal ? `goal ${r(stepGoal)}` : 'from Garmin'}</Text>
          </Card>
          {tile(
            'Weight',
            ICONS.weight,
            t.body,
            data.latestWeightKg ? fmtWeight(data.latestWeightKg, u) : '—',
            data.trendKgPerWeek !== null
              ? `${signedRate(toDisplay(data.trendKgPerWeek, u))} ${u} / week${toTarget !== null ? ` · ${fmtWeight(Math.abs(toTarget), u)} to go` : ''}`
              : 'Weigh in a few times to see a trend',
            pctPerWeek === null ? undefined : rateOk ? t.good : t.warn,
            () => router.push('/body'),
          )}
          {tile(
            'Recovery',
            ICONS.sleep,
            t.recovery,
            sleep ? `${sleep.hours.toFixed(1)} h sleep` : '—',
            [hrv?.lastNightAvg ? `HRV ${Math.round(hrv.lastNightAvg)}` : null, rhrToday ? `resting HR ${rhrToday}` : null].filter(Boolean).join(' · ') || 'from Garmin',
            rhrToday && rhrAvg && rhrToday - rhrAvg >= 5 ? t.warn : undefined,
          )}
        </View>

        <Card
          title="Meals today"
          icon={ICONS.food}
          tint={t.energy}
          right={
            <Pressable onPress={() => router.navigate('/log')} hitSlop={10} accessibilityRole="button">
              <Text style={{ color: t.accent, fontSize: 15, fontWeight: '600' }}>+ Add</Text>
            </Pressable>
          }
        >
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

        <FocusCard sections={focusSections} inferred={focus.inferred} loading={focusLoading} />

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
                  ? `Maintenance is calculated from ${data.adaptive.daysUsed} logged days and your weight trend${avgBurn ? `; your watch says ${r(avgBurn)}` : ''}.`
                  : 'Maintenance is from your watch, which often overestimates. Log 10 days and weigh in a few times to get a better estimate.'}{' '}
                Based on {recent.length} logged day{recent.length === 1 ? '' : 's'}.
              </Note>
            </>
          ) : (
            <Text style={{ color: t.muted }}>{"Log meals for a few days to see how you're tracking."}</Text>
          )}
        </Card>

        <BodyCard rows={body} weights={data.weights} units={u} />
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
  hero: { alignItems: 'center' },
  ringValue: { fontSize: 30, fontWeight: '800', fontVariant: ['tabular-nums'], letterSpacing: -0.8 },
  ringLabel: { fontSize: 12, marginTop: 1 },
  macros: { fontSize: 12, textAlign: 'center', marginTop: 10 },
  tip: { flexDirection: 'row', gap: 10, alignItems: 'flex-start', borderRadius: 14, padding: 12, marginTop: 12 },
  tipText: { flex: 1, fontSize: 14, lineHeight: 19 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 14 },
  tile: { flexBasis: '47%', flexGrow: 1, marginBottom: 0, padding: 14 },
  tileValue: { fontSize: 17, fontWeight: '700', marginTop: -4 },
  tileSub: { fontSize: 12, marginTop: 4, lineHeight: 16 },
  track: { height: 5, borderRadius: 3, marginTop: 6, overflow: 'hidden' },
  status: { fontSize: 22, fontWeight: '700' },
  meal: { flexDirection: 'row', alignItems: 'center', paddingVertical: 11 },
  mealKcal: { fontSize: 16, fontWeight: '700', fontVariant: ['tabular-nums'] },
});
