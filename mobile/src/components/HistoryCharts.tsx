import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { Bucket } from '@/lib/history';
import { useTheme } from '@/lib/ui';
import { toDisplay, type Units } from '@/lib/units';

const CHART_H = 160;
const AXIS_W = 40;

/** Round up to a tidy axis maximum, in `step`s (500 kcal for calories, 50 g for protein). */
const niceMax = (v: number, step: number) => Math.max(step, Math.ceil((v * 1.08) / step) * step);

/**
 * Bars = average kcal eaten per logged day in each bucket. Tick = average kcal burned.
 * One series per encoding, one shared kcal axis. Tap a column to select it.
 * With `protein`, the bars are average grams of protein instead, with no burn tick.
 */
export function CalorieChart({
  buckets,
  selected,
  onSelect,
  labelEvery = 1,
  protein = false,
}: {
  buckets: Bucket[];
  selected: string | null;
  onSelect: (key: string | null) => void;
  labelEvery?: number;
  protein?: boolean;
}) {
  const t = useTheme();
  const value = (b: Bucket) => (protein ? b.avgProtein : b.avgIntake);
  const burn = (b: Bucket) => (protein ? null : b.avgBurn);
  const color = protein ? t.protein : t.energy;
  const max = niceMax(Math.max(0, ...buckets.map((b) => Math.max(value(b) ?? 0, burn(b) ?? 0))), protein ? 50 : 500);
  const y = (v: number) => (v / max) * CHART_H;
  const hasBurn = buckets.some((b) => burn(b) !== null);

  return (
    <View>
      <View style={styles.legend}>
        <View style={[styles.swatch, { backgroundColor: color }]} />
        <Text style={[styles.legendText, { color: t.muted }]}>{protein ? 'Protein, g (avg/day)' : 'Eaten (avg/day)'}</Text>
        {hasBurn ? (
          <>
            <View style={[styles.tickSwatch, { backgroundColor: t.text }]} />
            <Text style={[styles.legendText, { color: t.muted }]}>Burned</Text>
          </>
        ) : null}
      </View>

      <View style={{ flexDirection: 'row' }}>
        {/* y axis */}
        <View style={{ width: AXIS_W, height: CHART_H }}>
          {[max, max / 2, 0].map((v) => (
            <Text key={v} style={[styles.axisLabel, { color: t.muted, top: CHART_H - y(v) - 7 }]}>
              {v >= 1000 ? `${(v / 1000).toFixed(v % 1000 ? 1 : 0)}k` : Math.round(v)}
            </Text>
          ))}
        </View>

        <View style={{ flex: 1 }}>
          <View style={{ height: CHART_H }}>
            {/* recessive gridlines */}
            {[max, max / 2, 0].map((v) => (
              <View key={v} style={[styles.grid, { top: CHART_H - y(v), backgroundColor: t.border }]} />
            ))}
            <View style={styles.bars}>
              {buckets.map((b) => {
                const dim = selected !== null && selected !== b.key;
                return (
                  <Pressable
                    key={b.key}
                    onPress={() => onSelect(selected === b.key ? null : b.key)}
                    style={styles.col}
                    accessibilityLabel={`${b.title}: ${value(b) ? Math.round(value(b)!) : 'no'} ${protein ? 'g protein' : 'kcal eaten'}${
                      burn(b) ? `, ${Math.round(burn(b)!)} burned` : ''
                    }`}
                  >
                    {value(b) ? (
                      <View
                        style={{
                          height: Math.max(2, y(value(b)!)),
                          marginHorizontal: 1,
                          borderTopLeftRadius: 4,
                          borderTopRightRadius: 4,
                          backgroundColor: color,
                          opacity: dim ? 0.35 : 1,
                        }}
                      />
                    ) : null}
                    {burn(b) ? (
                      <View style={[styles.tick, { bottom: y(burn(b)!) - 1, backgroundColor: t.text, opacity: dim ? 0.35 : 1 }]} />
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
          </View>
          <View style={styles.xLabels}>
            {buckets.map((b, i) => (
              <View key={b.key} style={styles.xCell}>
                {/* Labels may be wider than a narrow bar, so let them overflow to the right of their column. */}
                <Text numberOfLines={1} style={[styles.xLabel, { color: selected === b.key ? t.text : t.muted }]}>
                  {i % labelEvery === 0 ? b.label : ''}
                </Text>
              </View>
            ))}
          </View>
        </View>
      </View>
    </View>
  );
}

/** Average weigh-in per bucket as dots, so trends read through the noise. */
export function WeightChart({ buckets, units }: { buckets: Bucket[]; units: Units }) {
  const t = useTheme();
  const pts = buckets.map((b) => (b.avgWeightKg === null ? null : toDisplay(b.avgWeightKg, units)));
  const vals = pts.filter((v): v is number => v !== null);
  if (vals.length < 2) return null;
  const lo = Math.floor(Math.min(...vals) - 0.5);
  const hi = Math.ceil(Math.max(...vals) + 0.5);
  const H = CHART_H;
  const y = (v: number) => ((v - lo) / (hi - lo)) * H;

  return (
    <View style={{ flexDirection: 'row' }}>
      <View style={{ width: AXIS_W, height: H }}>
        {[hi, lo].map((v) => (
          <Text key={v} style={[styles.axisLabel, { color: t.muted, top: H - y(v) - 7 }]}>
            {v}
          </Text>
        ))}
      </View>
      <View style={{ flex: 1, height: H }}>
        {[hi, lo].map((v) => (
          <View key={v} style={[styles.grid, { top: H - y(v), backgroundColor: t.border }]} />
        ))}
        <View style={styles.bars}>
          {pts.map((v, i) => (
            <View key={buckets[i].key} style={styles.col}>
              {v !== null ? (
                <View style={[styles.dot, { bottom: y(v) - 4, backgroundColor: t.body, borderColor: t.card }]} />
              ) : null}
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  legend: { flexDirection: 'row', alignItems: 'center', marginBottom: 10, marginLeft: AXIS_W },
  swatch: { width: 10, height: 10, borderRadius: 2, marginRight: 6 },
  tickSwatch: { width: 12, height: 2, marginLeft: 14, marginRight: 6 },
  legendText: { fontSize: 12 },
  axisLabel: { position: 'absolute', right: 6, fontSize: 10, fontVariant: ['tabular-nums'] },
  grid: { position: 'absolute', left: 0, right: 0, height: StyleSheet.hairlineWidth },
  bars: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, flexDirection: 'row', alignItems: 'flex-end' },
  col: { flex: 1, height: '100%', justifyContent: 'flex-end' },
  tick: { position: 'absolute', left: 0, right: 0, height: 2, borderRadius: 1 },
  xLabels: { flexDirection: 'row', marginTop: 4, height: 14 },
  xCell: { flex: 1, overflow: 'visible', alignItems: 'center' },
  xLabel: { position: 'absolute', width: 36, textAlign: 'center', fontSize: 10 },
  dot: { position: 'absolute', alignSelf: 'center', width: 8, height: 8, borderRadius: 4, borderWidth: 1 },
});
