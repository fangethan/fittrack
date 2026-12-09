import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BackupCard } from '@/components/BackupCard';
import { Button, Segmented } from '@/components/Button';
import { fetchStatus, fmtTime, type ServerStatus } from '@/lib/api';
import { getSettings, saveSettings, type Settings } from '@/lib/db';
import { health } from '@/lib/health';
import { BackButton, Card, ICONS, ScreenHeader, useTheme } from '@/lib/ui';
import { fmtWeight } from '@/lib/units';

const GOAL_LABEL = { lose: 'Lose fat', maintain: 'Maintain', gain: 'Build muscle' } as const;

export default function SettingsScreen() {
  const db = useSQLiteContext();
  const t = useTheme();
  const [s, setS] = useState<Settings | null>(null);
  const [status, setStatus] = useState<ServerStatus | null | 'error'>(null);

  useFocusEffect(
    useCallback(() => {
      getSettings(db).then(setS);
      fetchStatus(true)
        .then(setStatus)
        .catch(() => setStatus('error'));
    }, [db]),
  );

  const connectHealth = async () => {
    try {
      if (!(await health.isAvailable())) {
        Alert.alert(`${health.name} unavailable`, 'This device has no health data store, or Health Connect needs to be installed or updated.');
        return;
      }
      const ok = await health.requestPermissions();
      Alert.alert(ok ? 'Connected' : 'Not connected', ok ? `Reading from ${health.name}.` : 'No permissions were granted.');
    } catch (e) {
      Alert.alert('Error', e instanceof Error ? e.message : String(e));
    }
  };

  const g = s?.goals;
  const line = (label: string, on: boolean, how: string) => (
    <View style={styles.statusRow}>
      <Text style={{ color: on ? t.good : t.muted, fontWeight: '700', width: 20 }}>{on ? '✓' : '–'}</Text>
      <View style={{ flex: 1 }}>
        <Text style={{ color: t.text, fontWeight: '600' }}>{label}</Text>
        {!on ? <Text style={{ color: t.muted, fontSize: 12 }}>{how}</Text> : null}
      </View>
    </View>
  );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }} edges={['top']}>
      <ScrollView contentContainerStyle={styles.container}>
        <BackButton />
        <ScreenHeader title="Settings" />

        {s && g ? (
          <Card title="Goals" icon={ICONS.target} tint={t.accent}>
            <Text style={{ color: t.text, lineHeight: 21 }}>
              {GOAL_LABEL[g.body.goal]}
              {g.body.goal !== 'maintain' ? ` · ${g.body.targetDelta} kcal/day ${g.body.goal === 'lose' ? 'deficit' : 'surplus'}` : ''}
              {g.body.targetWeightKg ? ` · target ${fmtWeight(g.body.targetWeightKg, s.units)}` : ''}
              {g.body.targetDate ? ` by ${g.body.targetDate}` : ''}
              {'\n'}Protein {g.diet.proteinPerKg} g/kg
              {g.gym.sessionsPerWeek ? ` · ${g.gym.sessionsPerWeek} gym sessions/week` : ''}
              {g.gym.liftTargets.length ? ` · ${g.gym.liftTargets.length} lift target${g.gym.liftTargets.length > 1 ? 's' : ''}` : ''}
              {g.cardio.raceGoal ? `\n${g.cardio.raceGoal}` : ''}
            </Text>
            <View style={{ flexDirection: 'row', marginTop: 12 }}>
              <Button small title="Edit goals" onPress={() => router.push('/goals')} />
            </View>
          </Card>
        ) : null}

        {s ? (
          <Card title="Units">
            <Segmented
              value={s.units}
              onChange={(units) => {
                const next = { ...s, units };
                setS(next);
                saveSettings(db, next);
              }}
              options={[
                { value: 'kg', label: 'kg · km' },
                { value: 'lb', label: 'lb · miles' },
              ]}
            />
            <Text style={{ color: t.muted, fontSize: 12 }}>Food portions stay in grams.</Text>
          </Card>
        ) : null}

        {s ? (
          <Card title="AI model" icon={ICONS.sparkles} tint={t.accent}>
            <Segmented
              value={s.aiModel}
              onChange={(aiModel) => {
                const next = { ...s, aiModel };
                setS(next);
                saveSettings(db, next);
              }}
              options={[
                { value: 'flash', label: 'Flash' },
                { value: 'flash-lite', label: 'Flash-Lite' },
              ]}
            />
            <Text style={{ color: t.muted, fontSize: 12, lineHeight: 17 }}>
              {s.aiModel === 'flash'
                ? "Gemini Flash is more accurate but has a small free daily limit (about 20 requests). When it's used up, FitTrack switches to Flash-Lite automatically until it resets."
                : 'Gemini Flash-Lite has a much bigger free daily limit (about 500 requests) but is less accurate, especially for food photos.'}
            </Text>
            {status && status !== 'error' && status.aiUsage ? (
              <Text style={{ color: t.muted, fontSize: 12, marginTop: 6 }}>
                Today: Flash {status.aiUsage.models.flash?.calls ?? 0} of {status.flashDailyLimit ?? 20} · Flash-Lite {status.aiUsage.models['flash-lite']?.calls ?? 0}
              </Text>
            ) : null}
            {status && status !== 'error' && status.flashExhaustedUntil && s.aiModel === 'flash' ? (
              <Text style={{ color: t.warn, fontSize: 12, marginTop: 6 }}>
                Flash is used up for today. Using Flash-Lite until {fmtTime(status.flashExhaustedUntil)}.
              </Text>
            ) : null}
          </Card>
        ) : null}

        <BackupCard onRestored={() => getSettings(db).then(setS)} />

        <Card title="Connections" icon={ICONS.sync} tint={t.accent}>
          {status === 'error' ? (
            <Text style={{ color: t.bad, marginBottom: 8 }}>Can&apos;t reach the FitTrack server. Check EXPO_PUBLIC_API_URL and that it&apos;s running.</Text>
          ) : status ? (
            <>
              {line('AI (Google Gemini)', status.ai, 'Add GEMINI_API_KEY to server/.env for photo estimates, food descriptions and coaching (free key from aistudio.google.com).')}
              {line('Garmin Connect (direct)', status.garmin, 'Add GARMIN_API_KEY to server/.env (Garmin Connect web → Settings → Personal API Key).')}
              {status.hevy ? line('Hevy (automatic sync)', true, '') : null}
            </>
          ) : null}
          {health.enabled ? (
            <>
              <Text style={{ color: t.text, marginTop: 10, marginBottom: 10, lineHeight: 20 }}>
                {health.name} is used for weight, and for calories burned when Garmin isn&apos;t connected directly.
              </Text>
              <View style={{ flexDirection: 'row' }}>
                <Button small title={`Connect ${health.name}`} onPress={connectHealth} />
              </View>
            </>
          ) : null}
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, paddingBottom: 40 },
  statusRow: { flexDirection: 'row', alignItems: 'flex-start', paddingVertical: 6 },
});
