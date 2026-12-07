import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { SyncButton } from '@/components/SyncButton';

import { Segmented } from '@/components/Button';
import { CardioView } from '@/components/CardioView';
import { GymView } from '@/components/GymView';
import { HevyImportCard } from '@/components/HevyImportCard';
import { fetchCardioSummary } from '@/lib/api';
import type { CardioSummary, Sport } from '@/lib/coach-types';
import { getSettings, gymImportInfo, type GymImportInfo } from '@/lib/db';
import { activeFocus, preferredTraining } from '@/lib/focus';
import { loadGymSummary, type GymSource } from '@/lib/hevyImport';
import type { TrainingSummary } from '@/lib/training';
import { Card, useTheme } from '@/lib/ui';
import type { Units } from '@/lib/units';

type Tab = 'gym' | 'cardio';

export default function Training() {
  const db = useSQLiteContext();
  const t = useTheme();
  const [tab, setTab] = useState<Tab | null>(null); // null until settings load: then it opens on the focus's tab
  const [firstSport, setFirstSport] = useState<Sport | null>(null);
  const [units, setUnits] = useState<Units>('kg');
  const [gym, setGym] = useState<TrainingSummary | null>(null);
  const [gymSource, setGymSource] = useState<GymSource | null>(null);
  const [importInfo, setImportInfo] = useState<GymImportInfo | null>(null);
  const [cardio, setCardio] = useState<CardioSummary | null>(null);
  const [errors, setErrors] = useState<Partial<Record<Tab, string>>>({});
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
    const [s, g, c, info] = await Promise.allSettled([getSettings(db), loadGymSummary(db), fetchCardioSummary(8), gymImportInfo(db)]);
    if (s.status === 'fulfilled') {
      setUnits(s.value.units);
      const pref = preferredTraining(activeFocus(s.value.goals).ids);
      setTab((cur) => cur ?? pref.tab);
      setFirstSport(pref.sport);
    } else setTab((cur) => cur ?? 'gym');
    if (info.status === 'fulfilled') setImportInfo(info.value);
    setErrors({
      gym: g.status === 'rejected' ? msg(g.reason) : undefined,
      cardio: c.status === 'rejected' ? msg(c.reason) : undefined,
    });
    if (g.status === 'fulfilled') {
      setGym(g.value.summary);
      setGymSource(g.value.source);
    }
    if (c.status === 'fulfilled') setCardio(c.value);
    setLoading(false);
  }, [db]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const error = tab ? errors[tab] : undefined;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }} edges={['top']}>
      <ScrollView contentContainerStyle={styles.container} refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}>
        <View style={styles.titleRow}>
          <Text style={[styles.h1, { color: t.text, marginBottom: 0 }]}>Training</Text>
          <SyncButton onSynced={load} />
        </View>
        <Segmented
          value={tab ?? 'gym'}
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
        {tab === 'gym' && gymSource !== 'hevy-api' && importInfo ? <HevyImportCard info={importInfo} onImported={load} /> : null}
        {tab === 'gym' && gym ? <GymView data={gym} units={units} /> : null}
        {tab === 'cardio' && cardio ? <CardioView data={cardio} units={units} first={firstSport} /> : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, paddingBottom: 40 },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  h1: { fontSize: 32, fontWeight: '800', marginBottom: 12 },
});
