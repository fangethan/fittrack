import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, Segmented } from '@/components/Button';
import { aiNote, requestCoaching } from '@/lib/api';
import { gymWorkoutsForCoach } from '@/lib/hevyImport';
import type { CoachArea, CoachFocus, CoachReport, CoachStatus } from '@/lib/coach-types';
import { loadEnergyData } from '@/lib/data';
import { getCoachReport, saveCoachReport } from '@/lib/db';
import { Card, ICONS, ScreenHeader, TAB_BAR_CLEARANCE, useTheme } from '@/lib/ui';

const STATUS_LABEL: Record<CoachStatus, string> = {
  on_track: 'On track',
  slightly_off: 'Slightly off',
  off_track: 'Off track',
  not_enough_data: 'Not enough data',
};
const AREA_LABEL: Record<CoachArea, string> = { gym: 'Gym', cardio: 'Cardio', diet: 'Diet', recovery: 'Recovery' };

export default function Coach() {
  const db = useSQLiteContext();
  const t = useTheme();
  const [focus, setFocus] = useState<CoachFocus>('overall');
  const [saved, setSaved] = useState<{ at: string; focus: string; report: CoachReport } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      getCoachReport<CoachReport>(db).then(setSaved);
    }, [db]),
  );

  const statusColor = (s: CoachStatus) => (s === 'on_track' ? t.good : s === 'slightly_off' ? t.warn : s === 'off_track' ? t.bad : t.muted);

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const d = await loadEnergyData(db, 28);
      const report = await requestCoaching({
        focus,
        model: d.settings.aiModel,
        gymWorkouts: await gymWorkoutsForCoach(db),
        units: d.settings.units,
        goals: d.settings.goals,
        profile: d.settings.profile,
        nutrition: {
          days: d.days.map((x) => ({ date: x.date, intake: x.intake, protein_g: x.protein_g, burned: x.burned })),
          maintenanceFromWeightTrend: d.adaptive?.tdee ?? null,
        },
        weight: { latestKg: d.latestWeightKg, trendKgPerWeek: d.trendKgPerWeek },
      });
      await saveCoachReport(db, focus, report);
      setSaved({ at: new Date().toISOString(), focus, report });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const rep = saved?.report;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }} edges={['top']}>
      <ScrollView contentContainerStyle={styles.container}>
        <ScreenHeader title="Coach" />
        <Text style={{ color: t.muted, marginBottom: 12, lineHeight: 20 }}>
          Reviews your food log, weight, Hevy workouts and Garmin runs, swims and recovery against your goals.
        </Text>
        <Segmented
          value={focus}
          onChange={setFocus}
          options={[
            { value: 'overall', label: 'Overall' },
            { value: 'gym', label: 'Gym' },
            { value: 'cardio', label: 'Cardio' },
            { value: 'diet', label: 'Diet' },
          ]}
        />
        <View style={styles.row}>
          <Button title={busy ? 'Thinking…' : 'Get coaching'} onPress={run} disabled={busy} />
          <View style={{ width: 12 }} />
          <Button title="Edit goals" variant="secondary" onPress={() => router.push('/goals')} disabled={busy} />
        </View>
        {busy ? (
          <View style={{ alignItems: 'center', marginVertical: 12 }}>
            <ActivityIndicator />
            <Text style={{ color: t.muted, marginTop: 8 }}>This takes up to a minute.</Text>
          </View>
        ) : null}
        {error ? (
          <Card>
            <Text style={{ color: t.bad }}>{error}</Text>
          </Card>
        ) : null}

        {rep && saved ? (
          <>
            <Card>
              <Text style={{ color: statusColor(rep.overall_status), fontWeight: '700', marginBottom: 4 }}>
                {STATUS_LABEL[rep.overall_status]}
              </Text>
              <Text style={[styles.headline, { color: t.text }]}>{rep.headline}</Text>
              <Text style={{ color: t.muted, fontSize: 12, marginTop: 8 }}>
                {saved.focus[0].toUpperCase() + saved.focus.slice(1)} review ·{' '}
                {new Date(saved.at).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
              </Text>
              {rep.ai ? <Text style={{ color: rep.ai.fellBack ? t.warn : t.muted, fontSize: 12, marginTop: 4 }}>{aiNote(rep.ai)}</Text> : null}
            </Card>

            {rep.goal_progress.length ? (
              <Card title="Your goals" icon={ICONS.target} tint={t.accent}>
                {rep.goal_progress.map((g, i) => (
                  <View key={i} style={[styles.item, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: t.border }]}>
                    <View style={styles.between}>
                      <Text style={{ color: t.text, fontWeight: '600', flex: 1 }}>{g.goal}</Text>
                      <Text style={{ color: statusColor(g.status), fontWeight: '600', fontSize: 12 }}>{STATUS_LABEL[g.status]}</Text>
                    </View>
                    <Text style={{ color: t.muted, marginTop: 2, lineHeight: 19 }}>{g.detail}</Text>
                  </View>
                ))}
              </Card>
            ) : null}

            {rep.actions.length ? (
              <Card title="This week" icon={ICONS.calendar} tint={t.accent}>
                {rep.actions.map((a, i) => (
                  <View key={i} style={styles.item}>
                    <Text style={{ color: t.text, fontWeight: '600', lineHeight: 20 }}>
                      {i + 1}. {a.action}
                    </Text>
                    <Text style={{ color: t.muted, marginTop: 2, lineHeight: 19 }}>
                      {AREA_LABEL[a.area]} · {a.why}
                    </Text>
                  </View>
                ))}
              </Card>
            ) : null}

            {rep.sections.map((s) => (
              <Card key={s.area} title={AREA_LABEL[s.area]}>
                <Text style={{ color: statusColor(s.status), fontWeight: '600', marginBottom: 6 }}>{STATUS_LABEL[s.status]}</Text>
                <Text style={{ color: t.text, lineHeight: 20 }}>{s.summary}</Text>
                {s.wins.map((w, i) => (
                  <Text key={`w${i}`} style={[styles.bullet, { color: t.text }]}>
                    <Text style={{ color: t.good }}>✓ </Text>
                    {w}
                  </Text>
                ))}
                {s.concerns.map((c, i) => (
                  <Text key={`c${i}`} style={[styles.bullet, { color: t.text }]}>
                    <Text style={{ color: t.warn }}>! </Text>
                    {c}
                  </Text>
                ))}
              </Card>
            ))}

            {rep.plan_adjustments.length ? (
              <Card title="Suggested plan changes" icon={ICONS.sparkles} tint={t.accent}>
                {rep.plan_adjustments.map((p, i) => (
                  <View key={i} style={[styles.item, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: t.border }]}>
                    <Text style={{ color: t.muted, fontSize: 12 }}>{AREA_LABEL[p.area]}</Text>
                    <Text style={{ color: t.muted, marginTop: 2 }}>Now: {p.current}</Text>
                    <Text style={{ color: t.text, fontWeight: '600', marginTop: 2 }}>Try: {p.suggested}</Text>
                    <Text style={{ color: t.muted, marginTop: 2, lineHeight: 19 }}>{p.reason}</Text>
                  </View>
                ))}
                <Text style={{ color: t.muted, fontSize: 12, marginTop: 8 }}>
                  If you agree with a change, update your goals or your Hevy routine so the coach tracks against it.
                </Text>
              </Card>
            ) : null}

            {rep.data_gaps.length ? (
              <Card title="Log this for better advice">
                {rep.data_gaps.map((g, i) => (
                  <Text key={i} style={[styles.bullet, { color: t.muted }]}>
                    • {g}
                  </Text>
                ))}
              </Card>
            ) : null}

            <Text style={{ color: t.muted, fontSize: 11, textAlign: 'center', marginTop: 4 }}>
              AI coaching, not medical advice. Check with a professional before big changes if you have health conditions.
            </Text>
          </>
        ) : !busy ? (
          <Card>
            <Text style={{ color: t.muted, lineHeight: 20 }}>
              Set your goals, log food for a few days, then tap Get coaching. The more you log, the more specific the advice.
            </Text>
          </Card>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, paddingBottom: TAB_BAR_CLEARANCE },
  row: { flexDirection: 'row', marginBottom: 12 },
  headline: { fontSize: 18, fontWeight: '700', lineHeight: 24 },
  item: { paddingVertical: 8 },
  between: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  bullet: { marginTop: 6, lineHeight: 20 },
});
