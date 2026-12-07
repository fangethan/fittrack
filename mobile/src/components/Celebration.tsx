import { useEffect, useState } from 'react';
import { Animated, Modal, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { CATEGORY_EMOJI, fmtAchievement } from '@/lib/achievements';
import type { StoredAchievement } from '@/lib/db';
import { useTheme } from '@/lib/ui';
import type { Units } from '@/lib/units';

/** Pop-up for records just set or badges just unlocked. */
export function Celebration({ items, units, onClose }: { items: StoredAchievement[]; units: Units; onClose: () => void }) {
  const t = useTheme();
  const [pop] = useState(() => new Animated.Value(0));
  const visible = items.length > 0;

  useEffect(() => {
    if (!visible) return;
    pop.setValue(0);
    Animated.spring(pop, { toValue: 1, friction: 5, tension: 80, useNativeDriver: true }).start();
  }, [visible, pop]);

  const records = items.filter((a) => a.category !== 'badge');
  const badges = items.filter((a) => a.category === 'badge');
  const title =
    records.length && badges.length
      ? 'New records and badges!'
      : records.length > 1
        ? `${records.length} new personal records!`
        : records.length
          ? 'New personal record!'
          : badges.length > 1
            ? `${badges.length} badges unlocked!`
            : 'Badge unlocked!';

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Animated.View style={[styles.box, { backgroundColor: t.card, transform: [{ scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) }] }]}>
          <Text style={styles.party}>🎉</Text>
          <Text style={[styles.title, { color: t.text }]}>{title}</Text>
          {items.slice(0, 6).map((a) => (
            <View key={a.key} style={[styles.item, { borderColor: t.border }]}>
              <Text style={styles.emoji}>{a.category === 'badge' ? '🏅' : (CATEGORY_EMOJI[a.category] ?? '⭐')}</Text>
              <View style={{ flex: 1 }}>
                <Text style={{ color: t.text, fontWeight: '600' }}>{a.label}</Text>
                {a.category !== 'badge' ? <Text style={{ color: t.accent, fontWeight: '700' }}>{fmtAchievement(a, units)}</Text> : null}
              </View>
            </View>
          ))}
          {items.length > 6 ? <Text style={{ color: t.muted, marginTop: 6 }}>+{items.length - 6} more in your trophy case</Text> : null}
          <View style={{ marginTop: 16, alignSelf: 'stretch' }}>
            <Button title="Nice!" onPress={onClose} />
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center', padding: 24 },
  box: { borderRadius: 20, padding: 20, alignItems: 'center', alignSelf: 'stretch' },
  party: { fontSize: 56 },
  title: { fontSize: 22, fontWeight: '800', marginVertical: 8, textAlign: 'center' },
  item: { flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch', paddingVertical: 8, borderTopWidth: StyleSheet.hairlineWidth },
  emoji: { fontSize: 24, marginRight: 10 },
});
