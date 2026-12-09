import { useIsFocused } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useEffectEvent, useState } from 'react';
import { Alert, AppState, Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';

import { fetchStatus, syncNow } from '@/lib/api';
import { backupIfDue } from '@/lib/backup';
import { Icon, ICONS, useTheme } from '@/lib/ui';

// Shared by every screen's button, so switching tabs keeps "Synced N min ago".
let lastSyncedAt: number | null = null;
let inFlight: Promise<unknown> | null = null;
/** Opening the app (or coming back to it) syncs on its own unless it synced this recently. */
const AUTO_SYNC_AFTER_MS = 10_000;
/**
 * Then once more this much later: right after the watch syncs to Garmin Connect, Garmin can take a
 * little while to process the upload, so the first sync may still get the old numbers.
 */
const FOLLOW_UP_MS = 30_000;

const ago = (ms: number, now: number) => {
  const min = Math.floor((now - ms) / 60_000);
  return min < 1 ? 'Synced just now' : min < 60 ? `Synced ${min} min ago` : `Synced ${Math.floor(min / 60)} h ago`;
};

/**
 * Refresh icon for a screen's title row. Pulls fresh data from Garmin Connect (and Hevy, when Hevy Pro
 * is connected), then calls `onSynced` so the screen reloads. It also does this by itself when the app
 * opens or comes back to the foreground, on whichever screen is showing.
 */
export function SyncButton({ onSynced }: { onSynced: () => Promise<unknown> | void }) {
  const t = useTheme();
  const db = useSQLiteContext();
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

  const sync = async (silent: boolean) => {
    if (busy) return;
    setBusy(true);
    try {
      // One server sync even if several screens ask at once.
      inFlight ??= syncNow().then(() => fetchStatus(true)).finally(() => (inFlight = null));
      await inFlight;
      await onSynced();
      lastSyncedAt = Date.now();
      setSynced(lastSyncedAt);
      setNow(lastSyncedAt);
      backupIfDue(db); // once a day, in the background
    } catch (e) {
      if (!silent) Alert.alert("Couldn't sync", e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const focused = useIsFocused();
  const autoSync = useEffectEvent((force: boolean) => {
    if (!focused || AppState.currentState !== 'active') return;
    if (force || lastSyncedAt === null || Date.now() - lastSyncedAt > AUTO_SYNC_AFTER_MS) sync(true);
  });

  // App launch (first screen shown) and every return to the foreground: sync now, then once more shortly after.
  useEffect(() => {
    let followUp: ReturnType<typeof setTimeout> | undefined;
    const opened = () => {
      autoSync(false);
      clearTimeout(followUp);
      followUp = setTimeout(() => autoSync(true), FOLLOW_UP_MS);
    };
    const first = setTimeout(opened, 0);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') opened();
      else clearTimeout(followUp);
    });
    return () => {
      clearTimeout(first);
      clearTimeout(followUp);
      sub.remove();
    };
  }, []);

  const press = () => sync(false);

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
        style={({ pressed }) => [styles.btn, { backgroundColor: t.card, opacity: pressed ? 0.6 : 1 }]}
      >
        <Animated.View style={{ transform: [{ rotate }] }}>
          <Icon name={ICONS.sync} size={17} color={t.accent} />
        </Animated.View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  note: { fontSize: 12 },
  btn: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
});
