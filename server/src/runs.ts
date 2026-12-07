// Running analysis: what kind of run each one was, "grey zone" drift, single-run distance spikes, and
// training paces from your best recent effort. Pure functions, no I/O.
//
// Based on common coaching practice (e.g. OSAAT's training guide, Seiler's intensity distribution work,
// Daniels' VDOT tables) and Frandsen et al. 2025 (BJSM, ~5,200 Garmin runners): a single run more than
// ~10% longer than your longest in the previous 30 days was linked to higher overuse-injury risk.

import { sportOf, zonesOf } from './cardio.js';
import type { GarminActivity } from './garmin.js';

export type RunType = 'easy' | 'moderate' | 'tempo' | 'interval' | 'long' | 'unrated';
export type RunSpike = { prevLongestM: number; pct: number };
export type RunInfo = { type: RunType; grey: boolean; spike: RunSpike | null };

const DAY = 86_400_000;
const localMs = (s: string) => {
  const [d, t = '00:00:00'] = s.split(' ');
  const [y, mo, da] = d.split('-').map(Number);
  const [h, mi, se] = t.split(':').map(Number);
  return Date.UTC(y, mo - 1, da, h, mi, se);
};
const secsOf = (a: GarminActivity) => a.movingDuration ?? a.duration ?? 0;

export const isRun = (a: GarminActivity) => sportOf(a.activityType?.typeKey ?? 'other') === 'running' && (a.distance ?? 0) > 0;

export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * What kind of run this was, judged from heart-rate zones, length and the activity name.
 * - interval: a meaningful share in zone 5, or a high anaerobic training effect
 * - long: 75+ minutes, or 1.5× your usual run and 10 km+
 * - tempo: a third or more in zones 4–5
 * - moderate: the "grey zone": half or more in zone 3+ without being a real tempo
 * - easy: mostly zones 1–2
 * `grey` is true for moderate runs and for long runs that drifted into zone 3+ for half the time.
 */
export function classifyRun(a: GarminActivity, usualM: number | null): Pick<RunInfo, 'type' | 'grey'> {
  const name = (a.activityName ?? '').toLowerCase();
  const dist = a.distance ?? 0;
  const mins = (a.duration ?? 0) / 60;
  const isLong = mins >= 75 || (usualM !== null && dist >= usualM * 1.5 && dist >= 10_000);
  const z = zonesOf(a);
  const total = z ? z.reduce((s, v) => s + v, 0) : 0;
  const share = (from: number, to: number) => (z && total ? z.slice(from, to + 1).reduce((s, v) => s + v, 0) / total : 0);
  const hardish = share(2, 4); // zone 3+

  if (/interval|track|repeat|\breps?\b|fartlek|vo2/.test(name)) return { type: 'interval', grey: false };
  if (/tempo|threshold/.test(name)) return { type: 'tempo', grey: false };
  if (!z || !total) return { type: isLong || /long/.test(name) ? 'long' : 'unrated', grey: false };
  if (share(4, 4) >= 0.12 || (a.anaerobicTrainingEffect ?? 0) >= 2.5) return { type: 'interval', grey: false };
  if (isLong) return { type: 'long', grey: hardish >= 0.5 && share(3, 4) < 0.33 };
  if (share(3, 4) >= 0.33) return { type: 'tempo', grey: false };
  if (hardish >= 0.5) return { type: 'moderate', grey: true };
  return { type: 'easy', grey: false };
}

/** Whether this run was over 10% longer than the longest run in the 30 days before it. */
export function runSpike(a: GarminActivity, allRuns: GarminActivity[]): RunSpike | null {
  const t = localMs(a.startTimeLocal);
  const prev = allRuns.filter((r) => r !== a && r.activityId !== a.activityId && localMs(r.startTimeLocal) < t && localMs(r.startTimeLocal) >= t - 30 * DAY);
  if (!prev.length) return null;
  const longest = Math.max(...prev.map((r) => r.distance ?? 0));
  const d = a.distance ?? 0;
  if (longest <= 0 || d <= longest * 1.1) return null;
  return { prevLongestM: Math.round(longest), pct: Math.round((d / longest - 1) * 100) };
}

/** Run type, grey-zone flag and spike for one run, given the runs around it (for "usual" distance and the 30-day window). */
export function runInfo(a: GarminActivity, allRuns: GarminActivity[]): RunInfo {
  const t = localMs(a.startTimeLocal);
  const usual = median(allRuns.filter((r) => localMs(r.startTimeLocal) < t && localMs(r.startTimeLocal) >= t - 56 * DAY).map((r) => r.distance ?? 0));
  return { ...classifyRun(a, usual), spike: runSpike(a, allRuns) };
}

// ---------- VDOT training paces (Jack Daniels) ----------

/** VDOT from one effort: distance in meters and time in seconds. */
export function vdot(distanceM: number, seconds: number): number {
  const t = seconds / 60;
  const v = distanceM / t; // m/min
  const vo2 = -4.6 + 0.182258 * v + 0.000104 * v * v;
  const pctMax = 0.8 + 0.1894393 * Math.exp(-0.012778 * t) + 0.2989558 * Math.exp(-0.1932605 * t);
  return vo2 / pctMax;
}

/** Pace (sec/km) that costs `fraction` of VDOT's oxygen uptake. */
function paceAt(v: number, fraction: number): number {
  const vo2 = v * fraction;
  const speed = (-0.182258 + Math.sqrt(0.182258 ** 2 + 4 * 0.000104 * (4.6 + vo2))) / (2 * 0.000104); // m/min
  return Math.round((1000 / speed) * 60);
}

export type TrainingPaces = {
  vdot: number;
  from: { name: string | null; date: string; distanceM: number; seconds: number };
  /** sec/km */
  easy: [number, number];
  marathon: number;
  threshold: number;
  interval: number;
};

export function trainingPaces(v: number): Omit<TrainingPaces, 'from' | 'vdot'> {
  return { easy: [paceAt(v, 0.7), paceAt(v, 0.62)], marathon: paceAt(v, 0.82), threshold: paceAt(v, 0.88), interval: paceAt(v, 0.975) };
}

/** Paces from the best effort (highest VDOT) among runs of 3 km+ and 12 min+. */
export function pacesFromBestEffort(runs: GarminActivity[]): TrainingPaces | null {
  let best: { a: GarminActivity; v: number } | null = null;
  for (const a of runs) {
    const d = a.distance ?? 0;
    const s = secsOf(a);
    if (d < 3000 || s < 12 * 60) continue;
    const v = vdot(d, s);
    if (Number.isFinite(v) && (!best || v > best.v)) best = { a, v };
  }
  if (!best || best.v < 20) return null;
  const v = Math.round(best.v * 10) / 10;
  return {
    vdot: v,
    from: { name: best.a.activityName ?? null, date: best.a.startTimeLocal.slice(0, 10), distanceM: Math.round(best.a.distance ?? 0), seconds: Math.round(secsOf(best.a)) },
    ...trainingPaces(best.v),
  };
}

// ---------- the last 4 weeks ----------

export type RunMix = {
  /** Runs per type over the last 4 weeks. */
  counts: Record<RunType, number>;
  runsPerWeek: number;
  /** Tempo + interval sessions per week. */
  qualityPerWeek: number;
  /** Runs flagged as grey zone in the last 4 weeks. */
  greyRuns: number;
  /** The most recent run in the last 14 days that spiked over the 30 days before it. */
  latestSpike: (RunSpike & { date: string; name: string | null; distanceM: number }) | null;
};

export function runMix(runs: GarminActivity[], nowLocalMs: number): RunMix {
  const recent = runs.filter((a) => localMs(a.startTimeLocal) >= nowLocalMs - 28 * DAY);
  const counts: Record<RunType, number> = { easy: 0, moderate: 0, tempo: 0, interval: 0, long: 0, unrated: 0 };
  let grey = 0;
  let latestSpike: RunMix['latestSpike'] = null;
  for (const a of recent) {
    const info = runInfo(a, runs);
    counts[info.type]++;
    if (info.grey) grey++;
    if (info.spike && localMs(a.startTimeLocal) >= nowLocalMs - 14 * DAY && (!latestSpike || a.startTimeLocal.slice(0, 10) > latestSpike.date))
      latestSpike = { ...info.spike, date: a.startTimeLocal.slice(0, 10), name: a.activityName ?? null, distanceM: Math.round(a.distance ?? 0) };
  }
  const r1 = (n: number) => Math.round(n * 10) / 10;
  return { counts, runsPerWeek: r1(recent.length / 4), qualityPerWeek: r1((counts.tempo + counts.interval) / 4), greyRuns: grey, latestSpike };
}
