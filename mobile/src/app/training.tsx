import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Segmented } from '@/components/Button';
import { CardioView } from '@/components/CardioView';
import { GymView } from '@/components/GymView';
import { fetchCardioSummary, fetchTrainingSummary } from '@/lib/api';
import type { CardioSummary } from '@/lib/coach-types';
import { getSettings } from '@/lib/db';
import type { TrainingSummary } from '@/lib/training';
import { Card, useTheme } from '@/lib/ui';
import type { Units } from '@/lib/units';

type Tab = 'gym' | 'cardio';

export default function Training() {
  const db = useSQLiteContext();
  const t = useTheme();
  const [tab, setTab] = useState<Tab>('gym');
  const [units, setUnits] = useState<Units>('kg');
  const [gym, setGym] = useState<TrainingSummary | null>(null);
  const [cardio, setCardio] = useState<CardioSummary | null>(null);
  const [errors, setErrors] = useState<Partial<Record<Tab, string>>>({});
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
    const [s, g, c] = await Promise.allSettled([getSettings(db), fetchTrainingSummary(8), fetchCardioSummary(8)]);
    if (s.status === 'fulfilled') setUnits(s.value.units);
    setErrors({
      gym: g.status === 'rejected' ? msg(g.reason) : undefined,
      cardio: c.status === 'rejected' ? msg(c.reason) : undefined,
    });
    if (g.status === 'fulfilled') setGym(g.value);
    if (c.status === 'fulfilled') setCardio(c.value);
    setLoading(false);
  }, [db]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const error = errors[tab];

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }} edges={['top']}>
      <ScrollView contentContainerStyle={styles.container} refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}>
        <Text style={[styles.h1, { color: t.text }]}>Training</Text>
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: 'gym', label: 'Gym (Hevy)' },
            { value: 'cardio', label: 'Cardio (Garmin)' },
          ]}
        />
        {error ? (
          <Card>
            <Text style={{ color: t.bad }}>{error}</Text>
          </Card>
        ) : null}
        {tab === 'gym' && gym ? <GymView data={gym} units={units} /> : null}
        {tab === 'cardio' && cardio ? <CardioView data={cardio} units={units} /> : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, paddingBottom: 40 },
  h1: { fontSize: 32, fontWeight: '800', marginBottom: 12 },
});
