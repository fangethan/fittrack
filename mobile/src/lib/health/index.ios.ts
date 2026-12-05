import Constants from 'expo-constants';

import { addDays, dayKey } from '../energy';
import type { DailyBurn, HealthSource } from './types';

type HealthKit = typeof import('@kingstinct/react-native-healthkit');

const ACTIVE = 'HKQuantityTypeIdentifierActiveEnergyBurned' as const;
const BASAL = 'HKQuantityTypeIdentifierBasalEnergyBurned' as const;
const WEIGHT = 'HKQuantityTypeIdentifierBodyMass' as const;
const READ = [ACTIVE, BASAL, WEIGHT, 'HKWorkoutTypeIdentifier'] as const;

/**
 * Apple Health is only compiled in when the app is built with USE_HEALTHKIT=1 (see app.config.ts),
 * because it needs a paid Apple Developer account. Without it, touching HealthKit would crash,
 * so the library is only loaded when enabled.
 */
const enabled = Constants.expoConfig?.extra?.healthKit === true;
let hk: HealthKit | null = null;
// eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy on purpose: never load HealthKit when it's off
const kit = (): HealthKit => (hk ??= require('@kingstinct/react-native-healthkit') as HealthKit);

/** Per-day kcal totals in one query. Statistics queries de-duplicate overlapping sources (e.g. Garmin + iPhone). */
async function dailyKcal(id: typeof ACTIVE | typeof BASAL, start: Date, end: Date) {
  const buckets = await kit().queryStatisticsCollectionForQuantity(id, ['cumulativeSum'], start, { day: 1 }, {
    unit: 'kcal',
    filter: { date: { startDate: start, endDate: end } },
  });
  const byDay = new Map<string, number>();
  for (const b of buckets) if (b.startDate) byDay.set(dayKey(new Date(b.startDate)), b.sumQuantity?.quantity ?? 0);
  return byDay;
}

export const health: HealthSource = {
  name: 'Apple Health',
  enabled,

  async isAvailable() {
    return enabled && kit().isHealthDataAvailable();
  },

  async requestPermissions() {
    if (!enabled) return false;
    return kit().requestAuthorization({ toRead: READ });
  },

  async dailyBurn(start, end) {
    if (!enabled) return [];
    const [active, resting] = await Promise.all([dailyKcal(ACTIVE, start, end), dailyKcal(BASAL, start, end)]);
    const out: DailyBurn[] = [];
    for (let d = start; d < end; d = addDays(d, 1)) {
      const k = dayKey(d);
      out.push({ date: k, active: active.get(k) ?? 0, resting: resting.get(k) ?? 0 });
    }
    return out;
  },

  async weights(start, end) {
    if (!enabled) return [];
    const samples = await kit().queryQuantitySamples(WEIGHT, {
      limit: 0,
      unit: 'kg',
      ascending: true,
      filter: { date: { startDate: start, endDate: end } },
    });
    return samples.map((s) => ({ date: new Date(s.startDate), kg: s.quantity }));
  },
};
