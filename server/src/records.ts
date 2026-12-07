// Personal records and running totals from Garmin activities and daily steps. Pure functions, no I/O.

import { sportOf } from './cardio.js';
import type { GarminActivity, GarminDaily } from './garmin.js';
import { weekStartMs } from './training.js';

export type RecordUnit = 'm' | 'sec_per_km' | 'sec_per_100m' | 'steps' | 'days';

export type PersonalRecord = {
  key: string;
  category: 'running' | 'swimming' | 'cycling' | 'steps';
  label: string;
  value: number;
  unit: RecordUnit;
  /** Which direction is an improvement. */
  better: 'higher' | 'lower';
  date: string; // YYYY-MM-DD (local) when it was set
  detail: string | null; // e.g. the activity name
};

export type RecordsSummary = {
  records: PersonalRecord[];
  totals: { runKm: number; swimKm: number; rideKm: number; runs: number; swims: number; rides: number; stepGoalDays: number };
  stepStreak: { current: number; best: number };
};

const DAY = 86_400_000;
const localDay = (s: string) => s.slice(0, 10);
const dayMs = (d: string) => Date.parse(d + 'T00:00:00Z');
const movingSecs = (a: GarminActivity) => a.movingDuration ?? a.duration ?? 0;

function best<T>(xs: T[], score: (x: T) => number | null, better: 'higher' | 'lower'): T | null {
  let out: T | null = null;
  let top = better === 'higher' ? -Infinity : Infinity;
  for (const x of xs) {
    const v = score(x);
    if (v === null || !Number.isFinite(v)) continue;
    if (better === 'higher' ? v > top : v < top) {
      top = v;
      out = x;
    }
  }
  return out;
}

/** Most distance in one Monday-start week, with the date that week's best session happened. */
function biggestWeek(acts: GarminActivity[]): { meters: number; date: string } | null {
  const weeks = new Map<number, { meters: number; last: string }>();
  for (const a of acts) {
    const d = localDay(a.startTimeLocal);
    const k = weekStartMs(dayMs(d), 0);
    const w = weeks.get(k) ?? { meters: 0, last: d };
    w.meters += a.distance ?? 0;
    if (d > w.last) w.last = d;
    weeks.set(k, w);
  }
  const top = best([...weeks.values()], (w) => w.meters, 'higher');
  return top && top.meters > 0 ? { meters: Math.round(top.meters), date: top.last } : null;
}

export function summarizeRecords(activities: GarminActivity[], days: GarminDaily[], todayLocal: string): RecordsSummary {
  const by = (s: string) => activities.filter((a) => sportOf(a.activityType?.typeKey ?? 'other') === s && (a.distance ?? 0) > 0);
  const runs = by('running');
  const swims = by('swimming');
  const rides = by('cycling');
  const records: PersonalRecord[] = [];
  const push = (r: Omit<PersonalRecord, 'date' | 'detail'>, a: GarminActivity) =>
    records.push({ ...r, date: localDay(a.startTimeLocal), detail: a.activityName ?? null });

  const longest = (xs: GarminActivity[]) => best(xs, (a) => a.distance, 'higher');
  const fastest = (xs: GarminActivity[], minM: number, per: number) =>
    best(
      xs.filter((a) => (a.distance ?? 0) >= minM && movingSecs(a) > 0),
      (a) => movingSecs(a) / ((a.distance ?? 0) / per),
      'lower',
    );

  const lr = longest(runs);
  if (lr) push({ key: 'run:longest', category: 'running', label: 'Longest run', value: Math.round(lr.distance!), unit: 'm', better: 'higher' }, lr);
  for (const [km, key] of [
    [5, 'run:pace5k'],
    [10, 'run:pace10k'],
  ] as const) {
    const f = fastest(runs, km * 1000, 1000);
    if (f)
      push(
        { key, category: 'running', label: `Fastest pace, ${km} km+ run`, value: Math.round(movingSecs(f) / (f.distance! / 1000)), unit: 'sec_per_km', better: 'lower' },
        f,
      );
  }
  const rw = biggestWeek(runs);
  if (rw) records.push({ key: 'run:week', category: 'running', label: 'Most running in a week', value: rw.meters, unit: 'm', better: 'higher', date: rw.date, detail: null });

  const ls = longest(swims);
  if (ls) push({ key: 'swim:longest', category: 'swimming', label: 'Longest swim', value: Math.round(ls.distance!), unit: 'm', better: 'higher' }, ls);
  const fs = fastest(swims, 400, 100);
  if (fs)
    push(
      { key: 'swim:pace400', category: 'swimming', label: 'Fastest pace, 400 m+ swim', value: Math.round(movingSecs(fs) / (fs.distance! / 100)), unit: 'sec_per_100m', better: 'lower' },
      fs,
    );
  const sw = biggestWeek(swims);
  if (sw) records.push({ key: 'swim:week', category: 'swimming', label: 'Most swimming in a week', value: sw.meters, unit: 'm', better: 'higher', date: sw.date, detail: null });

  const lb = longest(rides);
  if (lb) push({ key: 'ride:longest', category: 'cycling', label: 'Longest ride', value: Math.round(lb.distance!), unit: 'm', better: 'higher' }, lb);

  // Steps: best day, and streaks of days hitting the step goal (today counts once it's hit).
  const stepDays = days.filter((d) => d.steps !== null).sort((a, b) => a.date.localeCompare(b.date));
  const topDay = best(stepDays, (d) => d.steps, 'higher');
  if (topDay?.steps)
    records.push({ key: 'steps:day', category: 'steps', label: 'Most steps in a day', value: topDay.steps, unit: 'steps', better: 'higher', date: topDay.date, detail: null });
  const hit = (d: GarminDaily) => !!d.steps && !!d.stepGoal && d.steps >= d.stepGoal;
  let run = 0;
  let bestRun = 0;
  let bestEnd = '';
  let lastHit: string | null = null;
  for (const d of stepDays) {
    if (!hit(d)) continue;
    run = lastHit !== null && dayMs(d.date) - dayMs(lastHit) === DAY ? run + 1 : 1;
    lastHit = d.date;
    if (run > bestRun) {
      bestRun = run;
      bestEnd = d.date;
    }
  }
  // Current streak: count back from yesterday (today isn't over), plus today if already hit.
  const byDate = new Map(stepDays.map((d) => [d.date, d]));
  let current = 0;
  const today = byDate.get(todayLocal);
  for (let t = dayMs(todayLocal) - DAY; ; t -= DAY) {
    const d = byDate.get(new Date(t).toISOString().slice(0, 10));
    if (!d || !hit(d)) break;
    current++;
  }
  if (today && hit(today)) current++;
  if (bestRun >= 2)
    records.push({ key: 'steps:streak', category: 'steps', label: 'Longest step-goal streak', value: bestRun, unit: 'days', better: 'higher', date: bestEnd, detail: null });

  const km = (xs: GarminActivity[]) => Math.round(xs.reduce((s, a) => s + (a.distance ?? 0), 0) / 100) / 10;
  return {
    records,
    totals: {
      runKm: km(runs),
      swimKm: km(swims),
      rideKm: km(rides),
      runs: runs.length,
      swims: swims.length,
      rides: rides.length,
      stepGoalDays: stepDays.filter(hit).length,
    },
    stepStreak: { current, best: Math.max(bestRun, current) },
  };
}
