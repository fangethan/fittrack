// One day's training: Garmin activities plus Hevy gym workouts, with a gym workout and the watch's
// "Strength" recording of the same session merged into one entry.

import type { RunInfo } from './coach-types';
import type { ImportedExercise, ImportedWorkout } from './hevyCsv';
import { fmtDuration, fmtRunPace, toDisplay, type Units } from './units';

export type DaySport = 'running' | 'swimming' | 'cycling' | 'other' | 'strength';

/** Mirrors server/src/day.ts. */
export type DaySession = {
  id: number;
  name: string;
  sport: DaySport;
  typeKey: string;
  start: string; // "yyyy-MM-dd HH:mm:ss", local
  minutes: number;
  distanceM: number;
  pace: number | null;
  avgHR: number | null;
  maxHR: number | null;
  calories: number | null;
  elevationGainM: number | null;
  cadence: number | null;
  swolf: number | null;
  aerobicTE: number | null;
  anaerobicTE: number | null;
  load: number | null;
  zones: number[] | null;
  run?: RunInfo | null;
};

export type DayResponse = { garmin: DaySession[] | null; gym: ImportedWorkout[] | null; garminError: string | null; hevyError: string | null };

export type DayEntry =
  | { kind: 'cardio'; start: number; session: DaySession }
  | { kind: 'gym'; start: number; workout: ImportedWorkout; watch: DaySession | null };

export const SPORT_EMOJI: Record<DaySport, string> = { running: '🏃', swimming: '🏊', cycling: '🚴', strength: '🏋️', other: '❤️' };

/** "yyyy-MM-dd HH:mm:ss" in the phone's local time -> Date. */
export function parseLocal(s: string): Date {
  const [d, t = '00:00:00'] = s.split(' ');
  const [y, mo, da] = d.split('-').map(Number);
  const [h, mi, se] = t.split(':').map(Number);
  return new Date(y, mo - 1, da, h, mi, se || 0);
}

const MATCH_MS = 30 * 60_000;

/**
 * Each gym workout takes the watch's strength recording that started within 30 minutes of it
 * (for heart rate and calories). Everything is sorted by start time.
 */
export function buildDay(garmin: DaySession[], gym: ImportedWorkout[]): DayEntry[] {
  const left = [...garmin];
  const entries: DayEntry[] = gym.map((w) => {
    const start = Date.parse(w.start_time);
    const end = Date.parse(w.end_time) || start;
    let best = -1;
    let bestGap = Infinity;
    left.forEach((s, i) => {
      if (s.sport !== 'strength' && s.sport !== 'other') return;
      const t = parseLocal(s.start).getTime();
      const gap = t < start ? start - t : t > end ? t - end : 0;
      if (gap <= MATCH_MS && gap < bestGap) {
        best = i;
        bestGap = gap;
      }
    });
    const watch = best >= 0 ? left.splice(best, 1)[0] : null;
    return { kind: 'gym', start, workout: w, watch };
  });
  for (const s of left) entries.push({ kind: 'cardio', start: parseLocal(s.start).getTime(), session: s });
  return entries.sort((a, b) => a.start - b.start);
}

const working = (ex: ImportedExercise) => ex.sets.filter((s) => s.type !== 'warmup');
const num = (v: number) => String(Math.round(v * 10) / 10);

/** Compact set list, e.g. "3 × 8 @ 80 kg", "80×8 · 85×6 · 90×5 kg", "3 sets · 20, 18, 15 reps", "2 × 1:00". */
export function setSummary(ex: ImportedExercise, u: Units): string {
  const sets = working(ex);
  if (!sets.length) return 'warm-up only';
  if (sets.some((s) => s.weight_kg && s.reps)) {
    const w = sets.filter((s) => s.weight_kg && s.reps);
    const same = w.every((s) => s.weight_kg === w[0].weight_kg && s.reps === w[0].reps);
    if (same) return `${w.length} × ${w[0].reps} @ ${num(toDisplay(w[0].weight_kg!, u))} ${u}`;
    return `${w.map((s) => `${num(toDisplay(s.weight_kg!, u))}×${s.reps}`).join(' · ')} ${u}`;
  }
  if (sets.some((s) => s.reps)) {
    const reps = sets.map((s) => s.reps ?? 0);
    return reps.every((r) => r === reps[0]) ? `${sets.length} × ${reps[0]} reps` : `${sets.length} sets · ${reps.join(', ')} reps`;
  }
  if (sets.some((s) => s.duration_seconds)) {
    const d = sets.map((s) => s.duration_seconds ?? 0);
    return d.every((x) => x === d[0]) ? `${sets.length} × ${fmtDuration(d[0])}` : `${sets.length} sets · ${d.map(fmtDuration).join(', ')}`;
  }
  if (sets.some((s) => s.distance_meters)) return `${sets.length} sets · ${sets.reduce((a, s) => a + (s.distance_meters ?? 0), 0)} m`;
  return `${sets.length} sets`;
}

export function gymTotals(w: ImportedWorkout): { minutes: number; sets: number; volumeKg: number } {
  const minutes = Math.max(0, Math.round((Date.parse(w.end_time) - Date.parse(w.start_time)) / 60_000)) || 0;
  let sets = 0;
  let volumeKg = 0;
  for (const ex of w.exercises)
    for (const s of working(ex)) {
      sets++;
      if (s.weight_kg && s.reps) volumeKg += s.weight_kg * s.reps;
    }
  return { minutes, sets, volumeKg: Math.round(volumeKg) };
}

/** Pace for a sport: running per km/mi, swimming per 100 m, cycling as speed. */
export function fmtSportPace(sport: DaySport, v: number | null, u: Units): string {
  if (v === null) return '—';
  if (sport === 'running') return fmtRunPace(v, u);
  if (sport === 'swimming') return `${fmtDuration(v)} /100m`;
  if (sport === 'cycling') return u === 'kg' ? `${v.toFixed(1)} km/h` : `${(v / 1.60934).toFixed(1)} mph`;
  return '—';
}
