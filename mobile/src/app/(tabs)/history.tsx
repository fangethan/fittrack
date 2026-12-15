import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { SyncButton } from '@/components/SyncButton';
import { TrophiesCard } from '@/components/TrophiesCard';
import { Segmented } from '@/components/Button';
import { CalorieChart, WeightChart } from '@/components/HistoryCharts';
import { loadHistoryData } from '@/lib/data';
import { listAchievements, type StoredAchievement } from '@/lib/db';
import { startOfDay } from '@/lib/energy';
import { buildHistory, RANGE_DAYS, type HistoryRange } from '@/lib/history';
import { Card, ICONS, ScreenHeader, Stat, TAB_BAR_CLEARANCE, useTheme } from '@/lib/ui';
import { fmtWeight, toDisplay } from '@/lib/units';

const r = (n: number) => Math.round(n).toLocaleString();
const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${r(Math.abs(n))}`;
const KCAL_PER_KG = 7700;

type Loaded = Awaited<ReturnType<typeof loadHistoryData>>;
type Metric = 'calories' | 'weight' | 'protein';

export default function History() {
  const db = useSQLiteContext();
  const t = useTheme();
  const [range, setRange] = useState<HistoryRange>('week');
  const [metric, setMetric] = useState<Metric>('calories');
  const [trophies, setTrophies] = useState<StoredAchievement[]>([]);
  const [data, setData] = useState<Loaded | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Load a year once and slice it for every range, so switching ranges is instant.
  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [history, found] = await Promise.all([loadHistoryData(db, RANGE_DAYS.year), listAchievements(db).catch(() => [])]);
      setData(history);
      setTrophies(found);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [db]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const view = useMemo(
    () => (data ? buildHistory(range, data.days, data.weights, startOfDay(new Date())) : null),
    [data, range],
  );

  const u = data?.settings.units ?? 'kg';
  const s = view?.summary;
  const sel = view?.buckets.find((b) => b.key === selected) ?? null;
  const labelEvery = range === 'month' ? 5 : 1;
  const listBuckets = view ? [...view.buckets].reverse() : [];
  const statusColor = (bal: number | null) => (bal === null ? t.muted : bal <= -150 ? t.good : bal >= 150 ? t.warn : t.accent);
  const balanceWord = (bal: number) => (bal <= -150 ? 'deficit' : bal >= 150 ? 'surplus' : 'about maintenance');

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }} edges={['top']}>
      <ScrollView contentContainerStyle={styles.container} refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}>
        <ScreenHeader title="History" right={<SyncButton onSynced={load} />} />
        <Segmented
          value={metric}
          onChange={(v) => {
            setMetric(v);
            setSelected(null);
          }}
          options={[
            { value: 'calories', label: 'Calories' },
            { value: 'weight', label: 'Weight' },
            { value: 'protein', label: 'Protein' },
          ]}
        />
        <Segmented
          value={range}
          onChange={(v) => {
            setRange(v);
            setSelected(null);
          }}
          options={[
            { value: 'week', label: 'Week' },
            { value: 'month', label: 'Month' },
            { value: '6m', label: '6 months' },
            { value: 'year', label: 'Year' },
          ]}
        />
        {error ? <Text style={{ color: t.bad, marginBottom: 12 }}>{error}</Text> : null}

        {view && s ? (
          <>
            <Card
              title={`${metric === 'calories' ? 'Calories' : metric === 'protein' ? 'Protein' : `Weight (${u})`}${range === '6m' ? ', weekly averages' : range === 'year' ? ', monthly averages' : ''}`}
              icon={metric === 'calories' ? ICONS.energy : metric === 'protein' ? ICONS.protein : ICONS.weight}
              tint={metric === 'calories' ? t.energy : metric === 'protein' ? t.protein : t.body}
            >
              {metric === 'weight' ? (
                view.buckets.filter((b) => b.avgWeightKg !== null).length >= 2 ? (
                  <>
                    <WeightChart buckets={view.buckets} units={u} />
                    {s.weightStartKg !== null && s.weightEndKg !== null ? (
                      <Text style={[styles.note, { color: t.muted }]}>
                        {fmtWeight(s.weightStartKg, u)} → {fmtWeight(s.weightEndKg, u)}
                        {s.trendKgPerWeek !== null
                          ? ` · trend ${s.trendKgPerWeek > 0 ? '+' : ''}${toDisplay(s.trendKgPerWeek, u).toFixed(2)} ${u}/week`
                          : ''}
                      </Text>
                    ) : null}
                  </>
                ) : (
                  <Text style={{ color: t.muted }}>Not enough weigh-ins in this period to draw a trend.</Text>
                )
              ) : (
                <>
                  <CalorieChart buckets={view.buckets} selected={selected} onSelect={setSelected} labelEvery={labelEvery} protein={metric === 'protein'} />
                  <View style={[styles.detail, { borderColor: t.border }]}>
                    {sel ? (
                      <>
                        <Text style={{ color: t.text, fontWeight: '600' }}>{sel.title}</Text>
                        <Text style={{ color: t.muted, marginTop: 2, lineHeight: 19 }}>
                          {metric === 'protein'
                            ? sel.avgProtein !== null
                              ? `${r(sel.avgProtein)} g protein`
                              : 'Nothing logged'
                            : `${sel.avgIntake !== null ? `${r(sel.avgIntake)} eaten` : 'Nothing logged'}${sel.avgBurn !== null ? ` · ${r(sel.avgBurn)} burned` : ''}${
                                sel.avgBalance !== null ? ` · ${signed(sel.avgBalance)} kcal` : ''
                              }`}
                          {view.bucketKind !== 'day' ? ` (per day, ${sel.loggedDays}/${sel.days.length} days logged)` : ''}
                        </Text>
                        {view.bucketKind === 'day' ? (
                          <Pressable onPress={() => router.push(`/day/${sel.key}`)} hitSlop={6}>
                            <Text style={{ color: t.accent, marginTop: 4, fontWeight: '600' }}>Open this day ›</Text>
                          </Pressable>
                        ) : null}
                      </>
                    ) : (
                      <Text style={{ color: t.muted }}>Tap a bar for details.</Text>
                    )}
                  </View>
                  {metric === 'calories' && !data?.burnSource ? (
                    <Text style={[styles.note, { color: t.muted }]}>Connect Garmin or Apple Health to see calories burned.</Text>
                  ) : null}
                </>
              )}
            </Card>

            <Card title={`Last ${range === 'week' ? '7 days' : range === 'month' ? '30 days' : range === '6m' ? '6 months' : '12 months'}`}>
              {s.loggedDays === 0 ? (
                <Text style={{ color: t.muted }}>No meals logged in this period.</Text>
              ) : (
                <>
                  {s.avgBalance !== null ? (
                    <Text style={[styles.status, { color: statusColor(s.avgBalance) }]}>
                      {signed(s.avgBalance)} kcal/day · {balanceWord(s.avgBalance)}
                    </Text>
                  ) : null}
                  <View style={[styles.row, { marginTop: 12 }]}>
                    <Stat label="avg eaten" value={s.avgIntake !== null ? r(s.avgIntake) : '—'} />
                    <Stat label="avg burned" value={s.avgBurn !== null ? r(s.avgBurn) : '—'} />
                    <Stat label="avg protein" value={s.avgProtein !== null ? `${r(s.avgProtein)}g` : '—'} />
                  </View>
                  <Text style={[styles.note, { color: t.muted }]}>
                    {s.loggedDays} of {s.totalDays} days logged
                    {s.totalBalance !== null
                      ? `. Net ${signed(s.totalBalance)} kcal over ${s.balanceDays} days ≈ ${
                          s.totalBalance < 0 ? 'losing' : 'gaining'
                        } ${fmtWeight(Math.abs(s.totalBalance) / KCAL_PER_KG, u)} of body fat.`
                      : '.'}
                    {s.loggedDays < s.totalDays * 0.7 ? ' Averages only count days you logged, so gaps can make them less reliable.' : ''}
                  </Text>
                </>
              )}
            </Card>

            <Card title={view.bucketKind === 'day' ? 'Days' : view.bucketKind === 'week' ? 'Weeks' : 'Months'}>
              <View style={[styles.tableHead, { borderColor: t.border }]}>
                <Text style={[styles.cellName, styles.headText, { color: t.muted }]}> </Text>
                <Text style={[styles.cell, styles.headText, { color: t.muted }]}>eaten</Text>
                <Text style={[styles.cell, styles.headText, { color: t.muted }]}>burned</Text>
                <Text style={[styles.cell, styles.headText, { color: t.muted }]}>balance</Text>
              </View>
              {listBuckets.map((b) => {
                const row = (
                  <View style={[styles.tableRow, { borderColor: t.border }]}>
                    <View style={styles.cellName}>
                      <Text style={{ color: t.text }}>{b.title}</Text>
                      {view.bucketKind !== 'day' ? (
                        <Text style={{ color: t.muted, fontSize: 11 }}>
                          {b.loggedDays}/{b.days.length} days logged
                        </Text>
                      ) : null}
                    </View>
                    <Text style={[styles.cell, { color: t.text }]}>{b.avgIntake !== null ? r(b.avgIntake) : '—'}</Text>
                    <Text style={[styles.cell, { color: t.text }]}>{b.avgBurn !== null ? r(b.avgBurn) : '—'}</Text>
                    <Text style={[styles.cell, { color: statusColor(b.avgBalance), fontWeight: '600' }]}>
                      {b.avgBalance !== null ? signed(b.avgBalance) : '—'}
                    </Text>
                  </View>
                );
                return view.bucketKind === 'day' ? (
                  <Pressable key={b.key} onPress={() => router.push(`/day/${b.key}`)}>
                    {row}
                  </Pressable>
                ) : (
                  <View key={b.key}>{row}</View>
                );
              })}
              <Text style={[styles.note, { color: t.muted }]}>
                {view.bucketKind === 'day'
                  ? 'Tap a day to see, fix or add meals.'
                  : 'Averages per day. Switch to Week or Month to open individual days.'}
              </Text>
            </Card>
            <TrophiesCard items={trophies} units={u} />
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, paddingBottom: TAB_BAR_CLEARANCE },
  row: { flexDirection: 'row' },
  status: { fontSize: 20, fontWeight: '700' },
  note: { fontSize: 12, marginTop: 10, lineHeight: 17 },
  detail: { marginTop: 12, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, minHeight: 44 },
  tableHead: { flexDirection: 'row', paddingBottom: 6, borderBottomWidth: StyleSheet.hairlineWidth },
  headText: { fontSize: 11, fontWeight: '600', textTransform: 'uppercase' },
  tableRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 9, borderBottomWidth: StyleSheet.hairlineWidth },
  cellName: { flex: 1.6 },
  cell: { flex: 1, textAlign: 'right', fontVariant: ['tabular-nums'] },
});
