import { Stack } from 'expo-router';
import { SQLiteProvider } from 'expo-sqlite';

import { migrate } from '@/lib/db';

/**
 * Tabs sit at the bottom of a stack; detail screens push on top of them, so they open reliably and
 * swiping back (or their Back link) returns to the tab you came from.
 */
export default function RootLayout() {
  return (
    <SQLiteProvider databaseName="fittrack.db" onInit={migrate}>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="goals" />
        <Stack.Screen name="meal/[id]" />
        <Stack.Screen name="day/[date]" />
        <Stack.Screen name="body" />
        <Stack.Screen name="trophies" />
      </Stack>
    </SQLiteProvider>
  );
}
