import type { ReactNode } from 'react';
import { StyleSheet, Text, useColorScheme, View } from 'react-native';

export function useTheme() {
  const dark = useColorScheme() === 'dark';
  return {
    bg: dark ? '#0b0b0f' : '#f4f5f7',
    card: dark ? '#17171d' : '#ffffff',
    text: dark ? '#f2f2f5' : '#111827',
    muted: dark ? '#9ca3af' : '#6b7280',
    border: dark ? '#2a2a33' : '#e5e7eb',
    accent: '#2563eb',
    good: '#16a34a',
    warn: '#d97706',
    bad: '#dc2626',
  };
}

export function Card({ title, children }: { title?: string; children: ReactNode }) {
  const t = useTheme();
  return (
    <View style={[styles.card, { backgroundColor: t.card, borderColor: t.border }]}>
      {title ? <Text style={[styles.cardTitle, { color: t.muted }]}>{title}</Text> : null}
      {children}
    </View>
  );
}

export function Stat({ label, value, color }: { label: string; value: string; color?: string }) {
  const t = useTheme();
  return (
    <View style={styles.stat}>
      <Text style={[styles.statValue, { color: color ?? t.text }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
        {value}
      </Text>
      <Text style={[styles.statLabel, { color: t.muted }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, padding: 16, marginBottom: 12 },
  cardTitle: { fontSize: 13, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 10 },
  stat: { flex: 1, alignItems: 'center' },
  statValue: { fontSize: 24, fontWeight: '700', fontVariant: ['tabular-nums'] },
  statLabel: { fontSize: 12, marginTop: 2 },
});
