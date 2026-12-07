import { StyleSheet, Text, View } from 'react-native';

import { useTheme } from '@/lib/ui';

// Garmin's zone colours and names, so they match the watch and Garmin Connect.
export const ZONES = [
  { name: 'Warm up', color: '#9ca3af' },
  { name: 'Easy', color: '#3b82f6' },
  { name: 'Aerobic', color: '#22c55e' },
  { name: 'Threshold', color: '#f59e0b' },
  { name: 'Maximum', color: '#ef4444' },
];

/** One bar split by time in each zone, with a 2px gap between segments. */
export function ZoneBar({ minutes, height = 10 }: { minutes: number[]; height?: number }) {
  const t = useTheme();
  const total = minutes.reduce((a, b) => a + b, 0);
  if (!total) return null;
  return (
    <View style={[styles.bar, { height, borderRadius: height / 2, backgroundColor: t.border }]}>
      {minutes.map((m, i) =>
        m > 0 ? <View key={i} style={{ flex: m, backgroundColor: ZONES[i].color, marginRight: i < 4 ? 2 : 0 }} /> : null,
      )}
    </View>
  );
}

/** Zone bar plus a row per zone with minutes and share, and how much was easy (zones 1-2). */
export function ZoneBreakdown({ minutes }: { minutes: number[] }) {
  const t = useTheme();
  const total = minutes.reduce((a, b) => a + b, 0);
  if (!total) return null;
  const easyPct = Math.round(((minutes[0] + minutes[1]) / total) * 100);
  return (
    <View style={{ marginTop: 14 }}>
      <Text style={[styles.heading, { color: t.text }]}>Heart-rate zones</Text>
      <ZoneBar minutes={minutes} />
      <View style={{ marginTop: 8 }}>
        {minutes.map((m, i) => (
          <View key={i} style={styles.row}>
            <View style={[styles.dot, { backgroundColor: ZONES[i].color }]} />
            <Text style={[styles.label, { color: t.text }]}>
              Zone {i + 1} · {ZONES[i].name}
            </Text>
            <Text style={[styles.num, { color: t.text }]}>{m} min</Text>
            <Text style={[styles.pct, { color: t.muted }]}>{Math.round((m / total) * 100)}%</Text>
          </View>
        ))}
      </View>
      <Text style={[styles.note, { color: t.muted }]}>
        {easyPct}% of your time was easy (zones 1–2). Many endurance plans aim for about 80% easy and 20% hard to build fitness without
        burning out.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', overflow: 'hidden' },
  heading: { fontWeight: '600', marginBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 3 },
  dot: { width: 10, height: 10, borderRadius: 5, marginRight: 8 },
  label: { flex: 1, fontSize: 13 },
  num: { width: 64, textAlign: 'right', fontSize: 13, fontVariant: ['tabular-nums'] },
  pct: { width: 44, textAlign: 'right', fontSize: 13, fontVariant: ['tabular-nums'] },
  note: { fontSize: 12, marginTop: 8, lineHeight: 17 },
});
