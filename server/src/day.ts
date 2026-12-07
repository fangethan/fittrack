// Everything trained on one day: Garmin activities (any sport, including strength) with full detail.
// Pure function, no I/O. Gym workouts come from Hevy separately and are matched up on the phone.

import { sportOf, zoneMinutes, type Sport } from './cardio.js';
import type { GarminActivity } from './garmin.js';
import { isRun, runInfo, type RunInfo } from './runs.js';

export type DaySession = {
  id: number;
  name: string;
  sport: Sport | 'strength';
  typeKey: string;
  start: string; // "yyyy-MM-dd HH:mm:ss", local
  minutes: number;
  distanceM: number;
  /** sec/km for running, sec/100m for swimming, km/h for cycling. */
  pace: number | null;
  avgHR: number | null;
  maxHR: number | null;
  calories: number | null;
  elevationGainM: number | null;
  cadence: number | null; // running steps/min
  swolf: number | null;
  aerobicTE: number | null;
  anaerobicTE: number | null;
  load: number | null;
  zones: number[] | null; // minutes in zones 1-5
  /** Running only: run type, grey-zone flag and distance spike (needs the 30 days before in `activities`). */
  run: RunInfo | null;
};

const round = (n: number, d = 1) => Math.round(n * 10 ** d) / 10 ** d;
const num = (v: number | null | undefined, d = 0) => (v === null || v === undefined || !Number.isFinite(v) || v === 0 ? null : round(v, d));

function paceOf(sport: DaySession['sport'], distanceM: number, seconds: number): number | null {
  if (distanceM <= 0 || seconds <= 0) return null;
  if (sport === 'running') return round(seconds / (distanceM / 1000));
  if (sport === 'swimming') return round(seconds / (distanceM / 100));
  if (sport === 'cycling') return round(distanceM / 1000 / (seconds / 3600));
  return null;
}

/** Activities that started on `date` (YYYY-MM-DD, local), earliest first. Pass ~30 days before too, for running context. */
export function sessionsOn(activities: GarminActivity[], date: string): DaySession[] {
  const runs = activities.filter(isRun);
  return activities
    .filter((a) => a.startTimeLocal?.slice(0, 10) === date)
    .sort((a, b) => a.startTimeLocal.localeCompare(b.startTimeLocal))
    .map((a) => {
      const sport = sportOf(a.activityType?.typeKey ?? 'other');
      const distanceM = Math.round(a.distance ?? 0);
      return {
        id: a.activityId,
        name: a.activityName ?? a.activityType?.typeKey ?? 'Activity',
        sport,
        typeKey: a.activityType?.typeKey ?? 'other',
        start: a.startTimeLocal,
        minutes: Math.round((a.duration ?? 0) / 60),
        distanceM,
        pace: paceOf(sport, distanceM, a.movingDuration ?? a.duration ?? 0),
        avgHR: num(a.averageHR),
        maxHR: num(a.maxHR),
        calories: num(a.calories),
        elevationGainM: num(a.elevationGain),
        cadence: num(a.averageRunningCadenceInStepsPerMinute),
        swolf: num(a.averageSwolf),
        aerobicTE: num(a.aerobicTrainingEffect, 1),
        anaerobicTE: num(a.anaerobicTrainingEffect, 1),
        load: num(a.activityTrainingLoad),
        zones: zoneMinutes([a]),
        run: sport === 'running' && isRun(a) ? runInfo(a, runs) : null,
      };
    });
}
