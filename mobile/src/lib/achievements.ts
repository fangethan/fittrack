// Personal records and badges: gym records from imported Hevy workouts, cardio and step records
// from Garmin (computed on the server), meal-logging streaks, and milestone badges.

import type { SQLiteDatabase } from 'expo-sqlite';

import { fetchRecords, fetchStatus } from './api';
import type { RecordsSummary } from './coach-types';
import { gymWorkoutsSince, mealsBetween, syncAchievements, type Achievement, type StoredAchievement } from './db';
import { addDays, dayKey, startOfDay } from './energy';
import type { ImportedWorkout } from './hevyCsv';
import { fmtDistance, fmtDuration, fmtLift, fmtLoad, fmtRunPace, type Units } from './units';

/** Epley estimated 1-rep max, same as the server's gym stats. Sets above 12 reps are too unreliable. */
const e1rm = (kg: number, reps: number) => (kg <= 0 || reps <= 0 || reps > 12 ? null : reps === 1 ? kg : kg * (1 + reps / 30));
const localDate = (iso: string) => dayKey(new Date(iso));
/** A lift needs this many sessions before its best counts as a record (filters one-off exercises). */
const MIN_SESSIONS = 3;

export function gymRecords(workouts: ImportedWorkout[]): Achievement[] {
  const out: Achievement[] = [];
  type Best = { value: number; date: string; detail: string; sessions: Set<string> };
  const lifts = new Map<string, Best>();
  const reps = new Map<string, Best>();
  let bestVolume: { value: number; date: string; detail: string } | null = null;
  const perWeek = new Map<string, { count: number; last: string }>();

  for (const w of workouts) {
    const date = localDate(w.start_time);
    let volume = 0;
    for (const ex of w.exercises) {
      for (const s of ex.sets) {
        if (s.type === 'warmup') continue;
        if (s.weight_kg && s.reps) {
          volume += s.weight_kg * s.reps;
          const e = e1rm(s.weight_kg, s.reps);
          if (e !== null) {
            const b = lifts.get(ex.title) ?? { value: 0, date, detail: '', sessions: new Set<string>() };
            b.sessions.add(w.id);
            if (e > b.value) Object.assign(b, { value: Math.round(e * 10) / 10, date, detail: `${s.weight_kg} kg × ${s.reps}` });
            lifts.set(ex.title, b);
          }
        } else if (!s.weight_kg && s.reps) {
          const b = reps.get(ex.title) ?? { value: 0, date, detail: '', sessions: new Set<string>() };
          b.sessions.add(w.id);
          if (s.reps > b.value) Object.assign(b, { value: s.reps, date, detail: w.title });
          reps.set(ex.title, b);
        }
      }
    }
    if (volume > (bestVolume?.value ?? 0)) bestVolume = { value: Math.round(volume), date, detail: w.title };
    const monday = addDays(startOfDay(new Date(w.start_time)), -((new Date(w.start_time).getDay() + 6) % 7));
    const wk = perWeek.get(dayKey(monday)) ?? { count: 0, last: date };
    wk.count++;
    if (date > wk.last) wk.last = date;
    perWeek.set(dayKey(monday), wk);
  }

  for (const [title, b] of lifts)
    if (b.sessions.size >= MIN_SESSIONS)
      out.push({ key: `lift:${title.toLowerCase()}`, category: 'gym', label: title, value: b.value, unit: 'kg_e1rm', better: 'higher', date: b.date, detail: b.detail });
  for (const [title, b] of reps)
    if (b.sessions.size >= MIN_SESSIONS)
      out.push({ key: `reps:${title.toLowerCase()}`, category: 'gym', label: `${title}: most reps`, value: b.value, unit: 'reps', better: 'higher', date: b.date, detail: b.detail });
  if (bestVolume)
    out.push({ key: 'gym:volume', category: 'gym', label: 'Most volume in one workout', value: bestVolume.value, unit: 'kg', better: 'higher', date: bestVolume.date, detail: bestVolume.detail });
  // On a tie the earlier week keeps the record: matching it isn't beating it.
  const busiest = [...perWeek.values()].sort((a, b) => b.count - a.count || a.last.localeCompare(b.last))[0];
  if (busiest && busiest.count >= 2)
    out.push({ key: 'gym:week', category: 'gym', label: 'Most gym workouts in a week', value: busiest.count, unit: 'count', better: 'higher', date: busiest.last, detail: null });
  return out;
}

/** Consecutive days with at least one meal logged: the best run ever, and the current one. */
export function loggingStreaks(mealDays: Set<string>, today: Date): { best: number; bestEnd: string | null; current: number } {
  const sorted = [...mealDays].sort();
  let best = 0;
  let bestEnd: string | null = null;
  let run = 0;
  let prev: string | null = null;
  for (const d of sorted) {
    run = prev !== null && dayKey(addDays(new Date(prev + 'T12:00:00'), 1)) === d ? run + 1 : 1;
    prev = d;
    if (run > best) {
      best = run;
      bestEnd = d;
    }
  }
  // Current: from today (if logged) or yesterday backwards.
  let current = 0;
  let day = mealDays.has(dayKey(today)) ? startOfDay(today) : addDays(startOfDay(today), -1);
  while (mealDays.has(dayKey(day))) {
    current++;
    day = addDays(day, -1);
  }
  return { best, bestEnd, current };
}

export type BadgeTrack = { id: string; emoji: string; label: (n: number) => string; steps: number[]; value: number };
export type BadgeProgress = { id: string; emoji: string; levels: number; unlocked: { at: number; label: string }[]; next: { at: number; label: string } | null; value: number };

const TRACKS: Omit<BadgeTrack, 'value'>[] = [
  { id: 'workouts', emoji: '🏋️', label: (n) => `${n} gym workouts`, steps: [10, 25, 50, 100, 250, 500, 1000] },
  { id: 'runKm', emoji: '🏃', label: (n) => `${n} km run`, steps: [25, 50, 100, 250, 500, 1000, 2500] },
  { id: 'swimKm', emoji: '🏊', label: (n) => `${n} km swum`, steps: [5, 10, 25, 50, 100, 250] },
  { id: 'stepDays', emoji: '👟', label: (n) => `Step goal hit on ${n} days`, steps: [7, 30, 100, 200, 365] },
  { id: 'stepStreak', emoji: '🔥', label: (n) => `${n}-day step streak`, steps: [3, 7, 14, 30, 60] },
  { id: 'logDays', emoji: '🍽️', label: (n) => `Meals logged on ${n} days`, steps: [7, 30, 100, 200, 365] },
  { id: 'logStreak', emoji: '📅', label: (n) => `${n}-day logging streak`, steps: [3, 7, 14, 30, 60, 100] },
];

export function badgeProgress(values: Record<string, number>): BadgeProgress[] {
  return TRACKS.map((t) => {
    const value = values[t.id] ?? 0;
    return {
      id: t.id,
      emoji: t.emoji,
      levels: t.steps.length,
      value,
      unlocked: t.steps.filter((s) => value >= s).map((s) => ({ at: s, label: t.label(s) })),
      next: (() => {
        const s = t.steps.find((x) => value < x);
        return s === undefined ? null : { at: s, label: t.label(s) };
      })(),
    };
  });
}

/** Badges as achievements, so unlocking one is remembered and celebrated like a record. */
const badgeAchievements = (progress: BadgeProgress[], today: string): Achievement[] =>
  progress.flatMap((p) =>
    p.unlocked.map((u) => ({
      key: `badge:${p.id}:${u.at}`,
      category: 'badge',
      label: `${p.emoji} ${u.label}`,
      value: u.at,
      unit: 'badge',
      better: 'higher' as const,
      date: today,
      detail: null,
    })),
  );

export type AchievementsData = {
  celebrate: StoredAchievement[];
  badges: BadgeProgress[];
  streaks: { steps: { current: number; best: number } | null; logging: { current: number; best: number } };
  garminError: string | null;
};

/**
 * Works out every record and badge from the data available, saves new or beaten ones, and returns
 * those not celebrated yet, plus badge progress and streaks for the Trophies screen.
 */
export async function refreshAchievements(db: SQLiteDatabase, today = new Date()): Promise<AchievementsData> {
  const status = await fetchStatus().catch(() => null);
  const [workouts, meals, garmin] = await Promise.all([
    gymWorkoutsSince(db, new Date(0)),
    mealsBetween(db, new Date(0), addDays(startOfDay(today), 1)),
    status?.garmin ? fetchRecords().then((r) => ({ r, e: null }), (e: unknown) => ({ r: null, e })) : Promise.resolve({ r: null, e: null }),
  ]);
  const g: RecordsSummary | null = garmin.r;
  const mealDays = new Set(meals.map((m) => dayKey(new Date(m.eatenAt))));
  const log = loggingStreaks(mealDays, today);
  const todayKey = dayKey(today);

  const found: Achievement[] = [...gymRecords(workouts), ...(g?.records ?? [])];
  if (log.best >= 3 && log.bestEnd)
    found.push({ key: 'diet:streak', category: 'diet', label: 'Longest meal-logging streak', value: log.best, unit: 'days', better: 'higher', date: log.bestEnd, detail: null });

  const badges = badgeProgress({
    workouts: workouts.length,
    runKm: g?.totals.runKm ?? 0,
    swimKm: g?.totals.swimKm ?? 0,
    stepDays: g?.totals.stepGoalDays ?? 0,
    stepStreak: g?.stepStreak.best ?? 0,
    logDays: mealDays.size,
    logStreak: log.best,
  });
  found.push(...badgeAchievements(badges, todayKey));

  const celebrate = await syncAchievements(db, found, today);
  return {
    celebrate,
    badges,
    streaks: { steps: g ? g.stepStreak : null, logging: { current: log.current, best: log.best } },
    garminError: garmin.e ? (garmin.e instanceof Error ? garmin.e.message : String(garmin.e)) : null,
  };
}

/** The record's value as text, e.g. "5:13 /km", "12 km", "92.5 kg", "15 days". */
export function fmtAchievement(a: { value: number; unit: string; category?: string }, u: Units): string {
  switch (a.unit) {
    case 'm':
      return a.category === 'swimming' ? `${Math.round(a.value).toLocaleString()} m` : fmtDistance(a.value, u);
    case 'sec_per_km':
      return fmtRunPace(a.value, u);
    case 'sec_per_100m':
      return `${fmtDuration(a.value)} /100m`;
    case 'kg_e1rm':
      return `${fmtLift(a.value, u)} est. 1RM`;
    case 'kg':
      return fmtLoad(a.value, u);
    case 'steps':
      return `${Math.round(a.value).toLocaleString()} steps`;
    case 'days':
      return `${a.value} days`;
    case 'reps':
      return `${a.value} reps`;
    case 'count':
      return String(a.value);
    default:
      return '';
  }
}

export const CATEGORY_EMOJI: Record<string, string> = { gym: '🏋️', running: '🏃', swimming: '🏊', cycling: '🚴', steps: '👟', diet: '🍽️', badge: '🏅' };
