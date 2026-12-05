import { aggregateGroupByPeriod, getSdkStatus, initialize, readRecords, requestPermission, SdkAvailabilityStatus } from 'react-native-health-connect';

import { addDays, dayKey } from '../energy';
import type { DailyBurn, HealthSource } from './types';

let initialized = false;
async function ensureInit() {
  if (!initialized) initialized = await initialize();
  return initialized;
}

const range = (start: Date, end: Date) => ({
  operator: 'between' as const,
  startTime: start.toISOString(),
  endTime: end.toISOString(),
});

export const health: HealthSource = {
  name: 'Health Connect',
  enabled: true,

  async isAvailable() {
    const status = await getSdkStatus();
    return status === SdkAvailabilityStatus.SDK_AVAILABLE;
  },

  async requestPermissions() {
    if (!(await ensureInit())) return false;
    const granted = await requestPermission([
      { accessType: 'read', recordType: 'ActiveCaloriesBurned' },
      { accessType: 'read', recordType: 'TotalCaloriesBurned' },
      { accessType: 'read', recordType: 'BasalMetabolicRate' },
      { accessType: 'read', recordType: 'Weight' },
      { accessType: 'read', recordType: 'ExerciseSession' },
    ]);
    return granted.length > 0;
  },

  async dailyBurn(start, end) {
    await ensureInit();
    // Period grouping needs local date-times (no "Z"), so days line up with the phone's calendar.
    const local = (d: Date) => `${dayKey(d)}T00:00:00`;
    const filter = { operator: 'between' as const, startTime: local(start), endTime: local(end) };
    const slicer = { period: 'DAYS' as const, length: 1 };
    // Garmin writes TotalCaloriesBurned; resting = total - active.
    const [total, active] = await Promise.all([
      aggregateGroupByPeriod({ recordType: 'TotalCaloriesBurned', timeRangeFilter: filter, timeRangeSlicer: slicer }),
      aggregateGroupByPeriod({ recordType: 'ActiveCaloriesBurned', timeRangeFilter: filter, timeRangeSlicer: slicer }),
    ]);
    const totalBy = new Map(total.map((g) => [g.startTime.slice(0, 10), g.result.ENERGY_TOTAL.inKilocalories]));
    const activeBy = new Map(active.map((g) => [g.startTime.slice(0, 10), g.result.ACTIVE_CALORIES_TOTAL.inKilocalories]));
    const out: DailyBurn[] = [];
    for (let d = start; d < end; d = addDays(d, 1)) {
      const k = dayKey(d);
      const a = activeBy.get(k) ?? 0;
      out.push({ date: k, active: a, resting: Math.max(0, (totalBy.get(k) ?? 0) - a) });
    }
    return out;
  },

  async weights(start, end) {
    await ensureInit();
    const { records } = await readRecords('Weight', { timeRangeFilter: range(start, end), ascendingOrder: true });
    return records.map((r) => ({ date: new Date(r.time), kg: r.weight.inKilograms }));
  },
};
