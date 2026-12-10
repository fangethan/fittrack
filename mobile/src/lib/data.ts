import type { SQLiteDatabase } from 'expo-sqlite';

import { fetchDay, fetchGarminDaily, fetchGarminWeights, fetchStatus, fetchWellness } from './api';
import type { Wellness } from './coach-types';
import { buildDay, type DayEntry } from './day';
import { getKV, getSettings, gymWorkoutsSince, mealsBetween, type Meal, type Settings } from './db';
import { adaptiveTdee, addDays, dayKey, startOfDay, weightTrendKgPerDay, type AdaptiveTdee, type DayEnergy, type WeightPoint } from './energy';
import { health } from './health';

export type DayData = DayEnergy & { protein_g: number | null };

/**
 * Weigh-ins from Apple Health / Health Connect when available, otherwise from Garmin
 * (e.g. an iPhone build without Apple Health, with weigh-ins from a Garmin scale or entered in Garmin Connect).
 */
async function loadWeights(from: Date, to: Date, healthOk: boolean, garmin: boolean): Promise<WeightPoint[]> {
  const fromHealth = healthOk ? await health.weights(from, to).catch(() => []) : [];
  if (fromHealth.length || !garmin) return fromHealth;
  const days = Math.ceil((to.getTime() - from.getTime()) / 86_400_000);
  const fromGarmin = await fetchGarminWeights(days).catch(() => []);
  return fromGarmin
    .map((w) => {
      const [y, m, d] = w.date.split('-').map(Number);
      return { date: new Date(y, m - 1, d, 8), kg: w.kg, bodyFat: w.bodyFat ?? null }; // morning of that day
    })
    .filter((w) => w.date >= from && w.date < to);
}

export type EnergyData = {
  settings: Settings;
  /** False until the user saves goals: the target then uses the default goal (lose fat, 500 kcal a day). */
  goalsSet: boolean;
  /** Completed days, oldest first (today excluded). */
  days: DayData[];
  today: { intake: number; protein_g: number; burned: number | null; meals: Meal[] };
  weights: WeightPoint[];
  latestWeightKg: number | null;
  trendKgPerWeek: number | null;
  adaptive: AdaptiveTdee | null;
  burnSource: 'Garmin' | string | null;
  wellness: Wellness | null;
  /** True when the server couldn't be reached, so only data saved on the phone is shown. */
  offline: boolean;
};

/**
 * Daily intake + calories burned + weigh-ins for the last `days` days (up to a year), for History.
 * Burned comes from Garmin when connected, otherwise Apple Health / Health Connect.
 */
export async function loadHistoryData(db: SQLiteDatabase, days: number) {
  const today = startOfDay(new Date());
  const from = addDays(today, -days);
  const [meals, settings, healthOk, status] = await Promise.all([
    mealsBetween(db, from, today),
    getSettings(db),
    health.isAvailable().catch(() => false),
    fetchStatus().catch(() => ({ hevy: false, garmin: false, ai: false })),
  ]);

  const burnByDay = new Map<string, number>();
  let burnSource: string | null = null;
  // Garmin serves at most a year per request; the server rejects more than 366 days.
  const garminDays = status.garmin ? await fetchGarminDaily(Math.min(days + 1, 366)).catch(() => null) : null;
  if (garminDays?.length) {
    burnSource = 'Garmin';
    for (const d of garminDays)
      if (d.burnedActive !== null || d.burnedResting !== null) burnByDay.set(d.date, (d.burnedActive ?? 0) + (d.burnedResting ?? 0));
  } else if (healthOk) {
    const burns = await health.dailyBurn(from, today).catch(() => []);
    if (burns.some((b) => b.active + b.resting > 0)) burnSource = health.name;
    for (const b of burns) if (b.active + b.resting > 0) burnByDay.set(b.date, b.active + b.resting);
  }
  const weights = await loadWeights(from, today, healthOk, status.garmin);

  const intake = new Map<string, { kcal: number; protein: number }>();
  for (const m of meals) {
    const k = dayKey(new Date(m.eatenAt));
    const cur = intake.get(k) ?? { kcal: 0, protein: 0 };
    intake.set(k, { kcal: cur.kcal + m.calories, protein: cur.protein + m.protein_g });
  }
  const rows: DayData[] = [];
  for (let d = from; d < today; d = addDays(d, 1)) {
    const k = dayKey(d);
    rows.push({ date: k, intake: intake.get(k)?.kcal ?? null, protein_g: intake.get(k)?.protein ?? null, burned: burnByDay.get(k) ?? null });
  }
  return { settings, days: rows, weights, burnSource };
}

/**
 * Everything the dashboard and coach need: logged food, calories burned, and weight.
 * Calories burned come straight from Garmin when the server has a Garmin key, otherwise from Apple Health / Health Connect.
 */
export async function loadEnergyData(db: SQLiteDatabase, historyDays = 21): Promise<EnergyData> {
  const today = startOfDay(new Date());
  const tomorrow = addDays(today, 1);
  const from = addDays(today, -historyDays);

  const [meals, settings, healthOk, rawStatus, savedSettings] = await Promise.all([
    mealsBetween(db, from, tomorrow),
    getSettings(db),
    health.isAvailable().catch(() => false),
    fetchStatus().catch(() => null),
    getKV(db, 'settings'),
  ]);
  const offline = rawStatus === null;
  const status = rawStatus ?? { hevy: false, garmin: false, ai: false };

  const [wellness, healthBurns, weights] = await Promise.all([
    status.garmin ? fetchWellness(historyDays + 1).catch(() => null) : Promise.resolve(null),
    healthOk && !status.garmin ? health.dailyBurn(from, tomorrow).catch(() => []) : Promise.resolve([]),
    loadWeights(addDays(today, -60), tomorrow, healthOk, status.garmin),
  ]);

  const burnByDay = new Map<string, number>();
  let burnSource: string | null = null;
  if (wellness?.days.length) {
    burnSource = 'Garmin';
    for (const d of wellness.days) {
      if (d.burnedActive !== null || d.burnedResting !== null) burnByDay.set(d.date, (d.burnedActive ?? 0) + (d.burnedResting ?? 0));
    }
  } else if (healthBurns.length) {
    burnSource = health.name;
    for (const b of healthBurns) if (b.active + b.resting > 0) burnByDay.set(b.date, b.active + b.resting);
  }

  const intake = new Map<string, { kcal: number; protein: number }>();
  for (const m of meals) {
    const k = dayKey(new Date(m.eatenAt));
    const cur = intake.get(k) ?? { kcal: 0, protein: 0 };
    intake.set(k, { kcal: cur.kcal + m.calories, protein: cur.protein + m.protein_g });
  }

  const days: DayData[] = [];
  for (let d = from; d < today; d = addDays(d, 1)) {
    const k = dayKey(d);
    const i = intake.get(k);
    days.push({ date: k, intake: i?.kcal ?? null, protein_g: i?.protein ?? null, burned: burnByDay.get(k) ?? null });
  }

  const todayKey = dayKey(today);
  const recentWeights = weights.filter((w) => w.date >= addDays(today, -28));
  const slope = weightTrendKgPerDay(recentWeights);

  return {
    settings,
    goalsSet: savedSettings !== null,
    days,
    today: {
      intake: intake.get(todayKey)?.kcal ?? 0,
      protein_g: intake.get(todayKey)?.protein ?? 0,
      burned: burnByDay.get(todayKey) ?? null,
      meals: meals.filter((m) => dayKey(new Date(m.eatenAt)) === todayKey),
    },
    weights,
    latestWeightKg: weights.length ? weights[weights.length - 1].kg : null,
    trendKgPerWeek: recentWeights.length >= 4 && slope !== null ? slope * 7 : null,
    adaptive: adaptiveTdee(days, weights.filter((w) => w.date >= from)),
    burnSource,
    wellness,
    offline,
  };
}

export type DayTraining = { entries: DayEntry[]; errors: string[] };

/**
 * Everything trained on one day. Gym workouts come from Hevy's API when the server has a Hevy Pro key,
 * otherwise from the imported Hevy export.
 */
export async function loadDayTraining(db: SQLiteDatabase, day: Date): Promise<DayTraining> {
  const from = startOfDay(day);
  const to = addDays(from, 1);
  const [remote, imported] = await Promise.all([
    fetchDay(dayKey(from)).catch((e: unknown) => ({ garmin: null, gym: null, garminError: e instanceof Error ? e.message : String(e), hevyError: null })),
    gymWorkoutsSince(db, from),
  ]);
  const gym = remote.gym ?? imported.filter((w) => new Date(w.start_time) < to);
  const errors = [remote.garminError, remote.hevyError].filter((e): e is string => !!e);
  return { entries: buildDay(remote.garmin ?? [], gym), errors };
}
