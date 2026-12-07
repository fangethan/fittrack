import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/Button';
import { DayWorkouts } from '@/components/DayWorkouts';
import { loadDayTraining, type DayTraining } from '@/lib/data';
import { getSettings, mealsBetween, totals, type Meal } from '@/lib/db';
import { addDays, dayKey } from '@/lib/energy';
import { Card, Stat, useTheme } from '@/lib/ui';
import type { Units } from '@/lib/units';

const r = (n: number) => Math.round(n).toLocaleString();

const parseDayKey =(key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
};

/** One past day: its meals (tap to fix), totals, and a way to add food you forgot to log. */
export default function DayScreen() {
  const { date } = useLocalSearchParams<{ date: string }>();
  const db = useSQLiteContext();
  const t = useTheme();
  const [meals, setMeals] = useState<Meal[] | null>(null);
  const [training, setTraining] = useState<DayTraining | null>(null);
  const [units, setUnits] = useState<Units>('kg');
  const day = parseDayKey(date);
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(day.getTime());

  useFocusEffect(
    useCallback(() => {
      if (!valid) return;
      mealsBetween(db, day, addDays(day, 1)).then((m) => setMeals([...m].reverse()));
      getSettings(db).then((s) => setUnits(s.units));
      setTraining(null);
      loadDayTraining(db, day)
        .then(setTraining)
        .catch((e: unknown) => setTraining({ entries: [], errors: [e instanceof Error ? e.message : String(e)] }));
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [db, date]),
  );

  const sum = totals((meals ?? []).flatMap((m) => m.items));
  const isFuture = valid && day > new Date();
  const go = (offset: number) => router.setParams({ date: dayKey(addDays(day, offset)) });
  const canNext = valid && dayKey(addDays(day, 1)) <= dayKey(new Date());

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }} edges={['top']}>
      <ScrollView contentContainerStyle={styles.container}>
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.navigate('/history'))} hitSlop={10}>
          <Text style={{ color: t.accent, fontSize: 16, marginBottom: 8 }}>‹ Back</Text>
        </Pressable>
        <View style={styles.titleRow}>
          <Pressable onPress={() => go(-1)} hitSlop={12} disabled={!valid}>
            <Text style={[styles.arrow, { color: t.accent }]}>‹</Text>
          </Pressable>
          <Text style={[styles.h1, { color: t.text }]}>
            {valid ? day.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) : 'Unknown day'}
          </Text>
          <Pressable onPress={() => go(1)} hitSlop={12} disabled={!canNext}>
            <Text style={[styles.arrow, { color: canNext ? t.accent : t.border }]}>›</Text>
          </Pressable>
        </View>

        {valid && meals ? (
          <>
            <Card title="Total">
              <View style={{ flexDirection: 'row' }}>
                <Stat label="kcal" value={r(sum.calories)} />
                <Stat label="protein" value={`${r(sum.protein_g)}g`} />
                <Stat label="carbs" value={`${r(sum.carbs_g)}g`} />
                <Stat label="fat" value={`${r(sum.fat_g)}g`} />
              </View>
            </Card>

            <DayWorkouts title="Workouts" entries={training?.entries ?? null} errors={training?.errors ?? []} units={units} emptyText="No workouts this day." />

            <Card title="Meals">
              {meals.length === 0 ? (
                <Text style={{ color: t.muted }}>Nothing logged this day.</Text>
              ) : (
                meals.map((m) => (
                  <Pressable key={m.id} onPress={() => router.push(`/meal/${m.id}`)} style={[styles.meal, { borderColor: t.border }]}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: t.text, fontWeight: '600' }}>{m.label}</Text>
                      <Text style={{ color: t.muted, fontSize: 12 }}>
                        {new Date(m.eatenAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })} · P {r(m.protein_g)}g · C{' '}
                        {r(m.carbs_g)}g · F {r(m.fat_g)}g
                      </Text>
                    </View>
                    <Text style={{ color: t.text, fontVariant: ['tabular-nums'] }}>{r(m.calories)} kcal ›</Text>
                  </Pressable>
                ))
              )}
            </Card>

            {!isFuture ? (
              <View style={{ flexDirection: 'row' }}>
                <Button title="+ Add food to this day" onPress={() => router.push({ pathname: '/log', params: { date } })} />
              </View>
            ) : null}
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, paddingBottom: 40 },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  h1: { fontSize: 22, fontWeight: '800', flex: 1, textAlign: 'center' },
  arrow: { fontSize: 32, fontWeight: '300', paddingHorizontal: 8 },
  meal: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth },
});
