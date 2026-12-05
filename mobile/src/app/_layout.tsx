import { Tabs } from 'expo-router';
import { SQLiteProvider } from 'expo-sqlite';

import { migrate } from '@/lib/db';

export default function RootLayout() {
  return (
    <SQLiteProvider databaseName="fittrack.db" onInit={migrate}>
      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: '#2563eb',
          tabBarIconStyle: { display: 'none' },
          tabBarLabelStyle: { fontSize: 12, fontWeight: '600' },
        }}
      >
        <Tabs.Screen name="index" options={{ title: 'Today' }} />
        <Tabs.Screen name="log" options={{ title: 'Log' }} />
        <Tabs.Screen name="history" options={{ title: 'History' }} />
        <Tabs.Screen name="training" options={{ title: 'Training' }} />
        <Tabs.Screen name="coach" options={{ title: 'Coach' }} />
        <Tabs.Screen name="settings" options={{ title: 'Settings' }} />
        {/* Screens reached by navigation, not tabs */}
        <Tabs.Screen name="goals" options={{ href: null }} />
        <Tabs.Screen name="meal/[id]" options={{ href: null }} />
        <Tabs.Screen name="day/[date]" options={{ href: null }} />
      </Tabs>
    </SQLiteProvider>
  );
}
