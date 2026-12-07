import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { FOCUS, type FocusId, type FocusMetric } from '@/lib/focus';
import { Card, useTheme } from '@/lib/ui';

/** The stats that matter for what you're training for, each with a target and whether you're on it. */
export function FocusCard({ sections, inferred, loading }: { sections: { id: FocusId; metrics: FocusMetric[] }[]; inferred: boolean; loading: boolean }) {
  const t = useTheme();
  const [open, setOpen] = useState<string | null>(null);
  const color = (s: FocusMetric['status']) => (s === 'good' ? t.good : s === 'warn' ? t.warn : t.text);

  return (
    <Card>
      <View style={styles.top}>
        <Text style={[styles.title, { color: t.muted }]}>🎯 YOUR FOCUS</Text>
        <Pressable onPress={() => router.push('/goals')} hitSlop={10}>
          <Text style={{ color: t.accent, fontWeight: '600' }}>Change</Text>
        </Pressable>
      </View>
      {inferred ? (
        <Text style={[styles.note, { color: t.muted, marginTop: 0, marginBottom: 6 }]}>
          Picked from your body goal. Tap Change to choose what you&apos;re training for, like running a marathon or getting faster.
        </Text>
      ) : null}
      {sections.map((sec, si) => (
        <View key={sec.id} style={si > 0 ? { marginTop: 14 } : null}>
          <Text style={[styles.focus, { color: t.text }]}>
            {FOCUS[sec.id].emoji} {FOCUS[sec.id].label}
          </Text>
          {sec.metrics.map((m) => {
            const key = `${sec.id}:${m.label}`;
            const isOpen = open === key;
            return (
              <Pressable key={key} onPress={() => setOpen(isOpen ? null : key)} style={[styles.row, { borderColor: t.border }]}>
                <View style={styles.line}>
                  <View style={[styles.dot, { backgroundColor: m.status === 'neutral' ? t.border : color(m.status) }]} />
                  <Text style={{ color: t.text, flex: 1 }} numberOfLines={1}>
                    {m.label}
                  </Text>
                  <Text style={[styles.value, { color: color(m.status) }]}>{m.value}</Text>
                </View>
                {m.target ? <Text style={[styles.target, { color: t.muted }]}>goal {m.target}</Text> : null}
                {isOpen || m.value === '—' ? <Text style={[styles.note, { color: t.muted, marginTop: 2 }]}>{m.note}</Text> : null}
              </Pressable>
            );
          })}
        </View>
      ))}
      <Text style={[styles.note, { color: t.muted }]}>
        {loading ? 'Loading your training data…' : 'Green is on target, orange needs attention. Tap a row to see why.'}
      </Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  title: { fontSize: 13, fontWeight: '700', letterSpacing: 0.5 },
  focus: { fontSize: 17, fontWeight: '800', marginBottom: 2 },
  row: { paddingVertical: 8, borderTopWidth: StyleSheet.hairlineWidth },
  line: { flexDirection: 'row', alignItems: 'center' },
  dot: { width: 8, height: 8, borderRadius: 4, marginRight: 8 },
  value: { fontWeight: '700', fontVariant: ['tabular-nums'], marginLeft: 8 },
  target: { fontSize: 11, textAlign: 'right', marginTop: 1 },
  note: { fontSize: 12, marginTop: 6, lineHeight: 17 },
});
