import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { CATEGORY_EMOJI, fmtAchievement } from '@/lib/achievements';
import type { StoredAchievement } from '@/lib/db';
import { Card, ICONS, useTheme } from '@/lib/ui';
import type { Units } from '@/lib/units';

const fmtDate = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

/** The three most recent records on Today, linking to the full trophy case. */
export function TrophiesCard({ items, units }: { items: StoredAchievement[]; units: Units }) {
  const t = useTheme();
  const records = items.filter((a) => a.category !== 'badge');
  const badgeCount = items.length - records.length;
  return (
    <Card title="Trophies" icon={ICONS.trophy} tint={t.warn}>
      <Pressable onPress={() => router.push('/trophies')}>
        {records.length === 0 ? (
          <Text style={{ color: t.muted, lineHeight: 20 }}>
            Your personal records show up here: heaviest lifts, longest and fastest runs and swims, step streaks and more.
          </Text>
        ) : (
          records.slice(0, 3).map((a) => (
            <View key={a.key} style={[styles.row, { borderColor: t.border }]}>
              <Text style={styles.emoji}>{CATEGORY_EMOJI[a.category] ?? '⭐'}</Text>
              <View style={{ flex: 1 }}>
                <Text style={{ color: t.text, fontWeight: '600' }} numberOfLines={1}>
                  {a.label}
                </Text>
                <Text style={{ color: t.muted, fontSize: 12 }}>{fmtDate(a.date)}</Text>
              </View>
              <Text style={{ color: t.text, fontWeight: '700' }}>{fmtAchievement(a, units)}</Text>
            </View>
          ))
        )}
        <Text style={{ color: t.accent, fontWeight: '600', marginTop: 10 }}>
          🏆 {records.length} records{badgeCount ? ` · 🏅 ${badgeCount} badges` : ''} · See all ›
        </Text>
      </Pressable>
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  emoji: { fontSize: 22, marginRight: 10 },
});
