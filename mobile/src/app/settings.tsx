import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, Segmented } from '@/components/Button';
import { fetchStatus } from '@/lib/api';
import { getSettings, saveSettings, type Settings } from '@/lib/db';
import { health } from '@/lib/health';
import { Card, useTheme } from '@/lib/ui';
import { fmtWeight } from '@/lib/units';

const GOAL_LABEL = { lose: 'Lose fat', maintain: 'Maintain', gain: 'Build muscle' } as const;

export default function SettingsScreen() {
  const db = useSQLiteContext();
  const t = useTheme();
  const [s, setS] = useState<Settings | null>(null);
  const [status, setStatus] = useState<{ hevy: boolean; garmin: boolean } | null | 'error'>(null);

  useFocusEffect(
    useCallback(() => {
      getSettings(db).then(setS);
      fetchStatus()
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
        <Text style={[styles.h1, { color: t.text }]}>Settings</Text>

        {s && g ? (
          <Card title="Goals">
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

        <Card title="Connections">
          {status === 'error' ? (
            <Text style={{ color: t.bad, marginBottom: 8 }}>Can&apos;t reach the FitTrack server. Check EXPO_PUBLIC_API_URL and that it&apos;s running.</Text>
          ) : status ? (
            <>
              {line('Garmin Connect (direct)', status.garmin, 'Add GARMIN_API_KEY to server/.env (Garmin Connect web → Settings → Personal API Key).')}
              {line('Hevy', status.hevy, 'Add HEVY_API_KEY to server/.env (needs Hevy Pro).')}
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
          ) : (
            <Text style={{ color: t.muted, marginTop: 10, lineHeight: 19 }}>
              Apple Health is off in this build (it needs a paid Apple Developer account). Weight and calories burned come from Garmin
              instead.
            </Text>
          )}
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, paddingBottom: 40 },
  h1: { fontSize: 32, fontWeight: '800', marginBottom: 12 },
  statusRow: { flexDirection: 'row', alignItems: 'flex-start', paddingVertical: 6 },
});
