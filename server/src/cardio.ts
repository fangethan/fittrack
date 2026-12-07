// Turns Garmin activities into per-sport progress stats. Pure functions, no I/O.

import type { GarminActivity } from './garmin.js';
import { isRun, pacesFromBestEffort, runInfo, runMix, type RunInfo, type RunMix, type TrainingPaces } from './runs.js';
import { weekStartMs } from './training.js';

export type Sport = 'running' | 'swimming' | 'cycling' | 'other';

export function sportOf(typeKey: string): Sport | 'strength' {
  const k = typeKey.toLowerCase();
  if (k.includes('swim')) return 'swimming';
  if (k.includes('run')) return 'running';
  if (k.includes('cycl') || k.includes('bik') || k.includes('ride')) return 'cycling';
  if (k.includes('strength')) return 'strength'; // covered by Hevy
  return 'other';
}

export type SportWeek = { weekStart: string; sessions: number; distanceM: number; minutes: number; load: number };

export type SportStats = {
  sport: Sport;
  weeks: SportWeek[]; // oldest -> newest; last = current week (in progress)
  totals4w: { sessions: number; distanceM: number; minutes: number };
  /** Average pace over the last 4 weeks vs the 4 weeks before. Running: sec/km. Swimming: sec/100m. Cycling: km/h. */
  pace: { recent: number | null; baseline: number | null; unit: 'sec_per_km' | 'sec_per_100m' | 'kmh' };
  avgHR: { recent: number | null; baseline: number | null };
  /** Running only: meters per minute per heartbeat. Rising = same pace at a lower heart rate (better aerobic fitness). */
  efficiency: { recent: number | null; baseline: number | null } | null;
  longestM4w: number | null;
  swim: { avgSwolfRecent: number | null; avgSwolfBaseline: number | null; strokeRateRecent: number | null; poolLengthM: number | null } | null;
  runCadenceRecent: number | null;
  /** Minutes in heart-rate zones 1-5 over the last 4 weeks; null if no session recorded heart rate. */
  zones4w: number[] | null;
  /** Running only: kinds of run over the last 4 weeks, grey-zone drift, spikes, and paces from your best effort. */
  runs?: { mix: RunMix; paces: TrainingPaces | null } | null;
};

export type CardioSession = {
  id: number;
  name: string;
  sport: Sport;
  typeKey: string;
  start: string; // local "yyyy-MM-dd HH:mm:ss"
  distanceM: number;
  minutes: number;
  pace: number | null; // same units as SportStats.pace for the sport
  avgHR: number | null;
  trainingEffect: number | null;
  load: number | null;
  /** Minutes in heart-rate zones 1-5; null without heart-rate data. */
  zones: number[] | null;
  /** Running only: run type, grey-zone flag and distance spike. */
  run?: RunInfo | null;
};

export type CardioSummary = {
  sports: SportStats[];
  recent: CardioSession[];
  /**
   * Acute:chronic ratio of training time: last 7 days vs the weekly average of the 28 days before.
   * Above ~1.3 means a sharp jump in training, which is when injuries tend to happen.
   */
  rampRatio: number | null;
};

const DAY = 86_400_000;
const round = (n: number, d = 1) => Math.round(n * 10 ** d) / 10 ** d;

/** "yyyy-MM-dd HH:mm:ss" (local) -> epoch ms as if it were UTC, so local calendar math is timezone-free. */
const localMs = (s: string) => {
  const [d, t = '00:00:00'] = s.split(' ');
  const [y, mo, da] = d.split('-').map(Number);
  const [h, mi, se] = t.split(':').map(Number);
  return Date.UTC(y, mo - 1, da, h, mi, se);
};
const ymd = (ms: number) => new Date(ms).toISOString().slice(0, 10);

function paceOf(sport: Sport, distanceM: number, seconds: number): number | null {
  if (distanceM <= 0 || seconds <= 0) return null;
  if (sport === 'running') return seconds / (distanceM / 1000);
  if (sport === 'swimming') return seconds / (distanceM / 100);
  if (sport === 'cycling') return distanceM / 1000 / (seconds / 3600);
  return null;
}

/** Seconds in zones 1-5 for one activity, or null if Garmin has no zone data for it. */
export function zonesOf(a: GarminActivity): number[] | null {
  const z = [a.hrTimeInZone_1, a.hrTimeInZone_2, a.hrTimeInZone_3, a.hrTimeInZone_4, a.hrTimeInZone_5].map((v) => v ?? 0);
  return z.some((v) => v > 0) ? z : null;
}

/** Sums zone seconds over activities and returns whole minutes per zone, or null if none had zone data. */
export function zoneMinutes(acts: GarminActivity[]): number[] | null {
  const all = acts.map(zonesOf).filter((z): z is number[] => z !== null);
  if (!all.length) return null;
  return [0, 1, 2, 3, 4].map((i) => Math.round(all.reduce((s, z) => s + z[i], 0) / 60));
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

export function summarizeCardio(activities: GarminActivity[], opts: { now: Date; tzOffsetMin: number; weeks: number }): CardioSummary {
  const nowLocal = opts.now.getTime() - opts.tzOffsetMin * 60_000;
  const currentWeek = weekStartMs(nowLocal, 0);
  const weekStarts = Array.from({ length: opts.weeks }, (_, i) => currentWeek - (opts.weeks - 1 - i) * 7 * DAY);
  const recentFrom = nowLocal - 28 * DAY;
  const baselineFrom = nowLocal - 56 * DAY;

  const acts = activities
    .map((a) => ({ a, sport: sportOf(a.activityType?.typeKey ?? 'other'), t: localMs(a.startTimeLocal) }))
    .filter((x): x is { a: GarminActivity; sport: Sport; t: number } => x.sport !== 'strength')
    .sort((x, y) => y.t - x.t);

  const allRuns = activities.filter(isRun);
  const sports: SportStats[] = [];
  for (const sport of ['running', 'swimming', 'cycling', 'other'] as Sport[]) {
    const mine = acts.filter((x) => x.sport === sport);
    if (!mine.length) continue;
    const weeks: SportWeek[] = weekStarts.map((ws) => ({ weekStart: ymd(ws), sessions: 0, distanceM: 0, minutes: 0, load: 0 }));
    for (const { a, t } of mine) {
      const i = weekStarts.indexOf(weekStartMs(t, 0));
      if (i < 0) continue;
      weeks[i].sessions++;
      weeks[i].distanceM += a.distance ?? 0;
      weeks[i].minutes += (a.duration ?? 0) / 60;
      weeks[i].load += a.activityTrainingLoad ?? 0;
    }
    weeks.forEach((w) => {
      w.distanceM = Math.round(w.distanceM);
      w.minutes = Math.round(w.minutes);
      w.load = Math.round(w.load);
    });

    const recent = mine.filter((x) => x.t >= recentFrom);
    const baseline = mine.filter((x) => x.t >= baselineFrom && x.t < recentFrom);
    const agg = (xs: typeof mine) => {
      const dist = xs.reduce((s, x) => s + (x.a.distance ?? 0), 0);
      const secs = xs.reduce((s, x) => s + (x.a.movingDuration ?? x.a.duration ?? 0), 0);
      const hrs = xs.map((x) => x.a.averageHR).filter((h): h is number => !!h);
      const eff = xs
        .filter((x) => x.a.averageSpeed && x.a.averageHR)
        .map((x) => (x.a.averageSpeed! * 60) / x.a.averageHR!);
      const swolf = xs.map((x) => x.a.averageSwolf).filter((v): v is number => !!v);
      return { pace: paceOf(sport, dist, secs), hr: mean(hrs), eff: mean(eff), swolf: mean(swolf) };
    };
    const r = agg(recent);
    const b = agg(baseline);
    const lastPool = mine.find((x) => x.a.poolLength)?.a.poolLength ?? null;

    sports.push({
      sport,
      weeks,
      totals4w: {
        sessions: recent.length,
        distanceM: Math.round(recent.reduce((s, x) => s + (x.a.distance ?? 0), 0)),
        minutes: Math.round(recent.reduce((s, x) => s + (x.a.duration ?? 0), 0) / 60),
      },
      pace: {
        recent: r.pace === null ? null : round(r.pace),
        baseline: b.pace === null ? null : round(b.pace),
        unit: sport === 'running' ? 'sec_per_km' : sport === 'swimming' ? 'sec_per_100m' : 'kmh',
      },
      avgHR: { recent: r.hr === null ? null : Math.round(r.hr), baseline: b.hr === null ? null : Math.round(b.hr) },
      efficiency: sport === 'running' ? { recent: r.eff === null ? null : round(r.eff, 2), baseline: b.eff === null ? null : round(b.eff, 2) } : null,
      longestM4w: recent.length ? Math.round(Math.max(...recent.map((x) => x.a.distance ?? 0))) : null,
      swim:
        sport === 'swimming'
          ? {
              avgSwolfRecent: r.swolf === null ? null : round(r.swolf),
              avgSwolfBaseline: b.swolf === null ? null : round(b.swolf),
              strokeRateRecent: mean(recent.map((x) => x.a.averageSwimCadenceInStrokesPerMinute).filter((v): v is number => !!v)),
              poolLengthM: lastPool ? lastPool / 100 : null,
            }
          : null,
      runCadenceRecent:
        sport === 'running'
          ? (() => {
              const c = mean(recent.map((x) => x.a.averageRunningCadenceInStepsPerMinute).filter((v): v is number => !!v));
              return c === null ? null : Math.round(c);
            })()
          : null,
      zones4w: zoneMinutes(recent.map((x) => x.a)),
      runs: sport === 'running' ? { mix: runMix(allRuns, nowLocal), paces: pacesFromBestEffort(allRuns) } : null,
    });
  }

  // Acute:chronic on training minutes across all cardio.
  const minutesBetween = (from: number, to: number) =>
    acts.filter((x) => x.t >= from && x.t < to).reduce((s, x) => s + (x.a.duration ?? 0) / 60, 0);
  const acute = minutesBetween(nowLocal - 7 * DAY, nowLocal + DAY);
  const chronicWeekly = minutesBetween(nowLocal - 35 * DAY, nowLocal - 7 * DAY) / 4;
  const rampRatio = chronicWeekly > 30 ? round(acute / chronicWeekly, 2) : null;

  const recentSessions: CardioSession[] = acts.slice(0, 12).map(({ a, sport }) => ({
    id: a.activityId,
    name: a.activityName ?? a.activityType.typeKey,
    sport,
    typeKey: a.activityType.typeKey,
    start: a.startTimeLocal,
    distanceM: Math.round(a.distance ?? 0),
    minutes: Math.round((a.duration ?? 0) / 60),
    pace: (() => {
      const p = paceOf(sport, a.distance ?? 0, a.movingDuration ?? a.duration ?? 0);
      return p === null ? null : round(p);
    })(),
    avgHR: a.averageHR ? Math.round(a.averageHR) : null,
    trainingEffect: a.aerobicTrainingEffect ?? null,
    load: a.activityTrainingLoad ? Math.round(a.activityTrainingLoad) : null,
    zones: zoneMinutes([a]),
    run: sport === 'running' && isRun(a) ? runInfo(a, allRuns) : null,
  }));

  return { sports, recent: recentSessions, rampRatio };
}
