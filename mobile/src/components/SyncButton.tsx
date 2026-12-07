import { useEffect, useState } from 'react';
import { Alert, Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';

import { fetchStatus, syncNow } from '@/lib/api';
import { useTheme } from '@/lib/ui';

// Shared by every screen's button, so switching tabs keeps "Synced N min ago".
let lastSyncedAt: number | null = null;

const ago = (ms: number, now: number) => {
  const min = Math.floor((now - ms) / 60_000);
  return min < 1 ? 'Synced just now' : min < 60 ? `Synced ${min} min ago` : `Synced ${Math.floor(min / 60)} h ago`;
};

/**
 * Refresh icon for a screen's title row. Pulls fresh data from Garmin Connect (and Hevy, when Hevy Pro
 * is connected), then calls `onSynced` so the screen reloads.
 */
export function SyncButton({ onSynced }: { onSynced: () => Promise<unknown> | void }) {
  const t = useTheme();
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [synced, setSynced] = useState(lastSyncedAt);
  const [spin] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (!busy) return;
    spin.setValue(0);
    const loop = Animated.loop(Animated.timing(spin, { toValue: 1, duration: 800, easing: Easing.linear, useNativeDriver: true }));
    loop.start();
    return () => {
      loop.stop();
      spin.setValue(0); // settle upright when done
    };
  }, [busy, spin]);

  // Keep "Synced N min ago" current while the screen is open.
  useEffect(() => {
    const id = setInterval(() => {
      setNow(Date.now());
      setSynced(lastSyncedAt);
    }, 30_000);
    return () => clearInterval(id);
  }, []);

  const press = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await syncNow();
      await fetchStatus(true);
      await onSynced();
      lastSyncedAt = Date.now();
      setSynced(lastSyncedAt);
      setNow(lastSyncedAt);
    } catch (e) {
      Alert.alert("Couldn't sync", e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  return (
    <View style={styles.row}>
      {synced && !busy ? <Text style={[styles.note, { color: t.muted }]}>{ago(synced, now)}</Text> : null}
      {busy ? <Text style={[styles.note, { color: t.muted }]}>Syncing…</Text> : null}
      <Pressable
        onPress={press}
        hitSlop={10}
        accessibilityRole="button"
        accessibilityLabel="Sync with Garmin"
        style={({ pressed }) => [styles.btn, { backgroundColor: t.card, borderColor: t.border, opacity: pressed ? 0.6 : 1 }]}
      >
        <Animated.Text style={[styles.icon, { color: t.accent, transform: [{ rotate }] }]}>↻</Animated.Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  note: { fontSize: 12 },
  btn: { width: 38, height: 38, borderRadius: 19, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  icon: { fontSize: 22, fontWeight: '700', lineHeight: 26 },
});
