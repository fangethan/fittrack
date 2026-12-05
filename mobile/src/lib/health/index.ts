// Fallback for platforms without a health store (web). Metro picks index.ios.ts / index.android.ts on device.
import type { HealthSource } from './types';

export const health: HealthSource = {
  name: 'None',
  enabled: false,
  isAvailable: async () => false,
  requestPermissions: async () => false,
  dailyBurn: async () => [],
  weights: async () => [],
};
