import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { SQLiteProvider } from 'expo-sqlite';
import { StatusBar } from 'expo-status-bar';

import { migrate } from '@/lib/db';
import { useTheme } from '@/lib/ui';

/**
 * Tabs sit at the bottom of a stack; detail screens push on top of them, so they open reliably and
 * swiping back (or their Back link) returns to the tab you came from.
 */
export default function RootLayout() {
  const t = useTheme();
  const base = t.dark ? DarkTheme : DefaultTheme;
  // Navigation backgrounds match the app's, so nothing flashes white between screens in dark mode.
  const navTheme = { ...base, colors: { ...base.colors, background: t.bg, card: t.card, primary: t.accent, text: t.text, border: t.border } };
  return (
    <ThemeProvider value={navTheme}>
      <StatusBar style={t.dark ? 'light' : 'dark'} />
      <SQLiteProvider databaseName="fittrack.db" onInit={migrate}>
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: t.bg } }}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="settings" />
          <Stack.Screen name="goals" />
          <Stack.Screen name="meal/[id]" />
          <Stack.Screen name="day/[date]" />
          <Stack.Screen name="body" />
          <Stack.Screen name="trophies" />
        </Stack>
      </SQLiteProvider>
    </ThemeProvider>
  );
}
