// Turns raw Hevy workouts into numbers that answer "am I progressing?".
// Pure functions: no I/O, so they're easy to test.

import type { ExerciseTemplate, HevySet, HevyWorkout } from './hevy.js';

export type WeekSummary = {
  weekStart: string; // YYYY-MM-DD (Monday, user's local time)
  workouts: number;
  hardSets: number;
  volumeKg: number; // sum of weight x reps over working sets
  minutes: number;
};

export type MuscleSets = {
  muscle: string;
  thisWeek: number;
  avgPrior4: number; // average weekly sets over the 4 weeks before this one
};

export type LiftTrend = {
  exerciseTemplateId: string;
  title: string;
  sessions: number;
  recentE1rm: number; // best estimated 1RM in the last 2 weeks
  baselineE1rm: number | null; // best estimated 1RM 4-6 weeks ago
  changePct: number | null;
  bestSet: { weight_kg: number; reps: number; date: string };
  history: { weekStart: string; e1rm: number }[];
};

export type RecentWorkout = {
  id: string;
  title: string;
  start: string;
  minutes: number;
  exercises: number;
  hardSets: number;
  volumeKg: number;
};

export type TrainingSummary = {
  generatedAt: string;
  weeks: WeekSummary[]; // oldest -> newest, last entry = current week
  muscles: MuscleSets[];
  lifts: LiftTrend[];
  recent: RecentWorkout[];
};

/** Warm-ups don't count as training stimulus. */
const isWorking = (s: HevySet) => s.type !== 'warmup';

/**
 * Epley estimated 1-rep max. Above ~12 reps the estimate gets unreliable, so we ignore those sets.
 */
export function e1rm(weightKg: number, reps: number): number | null {
  if (weightKg <= 0 || reps <= 0 || reps > 12) return null;
  return reps === 1 ? weightKg : weightKg * (1 + reps / 30);
}

const DAY = 86_400_000;

/** Monday 00:00 of the week containing `t`, in the user's local time (given as a UTC offset). */
export function weekStartMs(t: number, tzOffsetMin: number): number {
  const local = t - tzOffsetMin * 60_000; // shift so UTC fields read as local
  const d = new Date(local);
  const dow = (d.getUTCDay() + 6) % 7; // 0 = Monday
  const midnight = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  return midnight - dow * DAY + tzOffsetMin * 60_000;
}

const ymd = (ms: number, tzOffsetMin: number) => new Date(ms - tzOffsetMin * 60_000).toISOString().slice(0, 10);
const minutesOf = (w: HevyWorkout) => Math.max(0, (Date.parse(w.end_time) - Date.parse(w.start_time)) / 60_000);
const round1 = (n: number) => Math.round(n * 10) / 10;

function workoutStats(w: HevyWorkout) {
  let hardSets = 0;
  let volumeKg = 0;
  for (const ex of w.exercises) {
    for (const s of ex.sets) {
      if (!isWorking(s)) continue;
      hardSets++;
      if (s.weight_kg && s.reps) volumeKg += s.weight_kg * s.reps;
    }
  }
  return { hardSets, volumeKg };
}

export function summarize(
  workouts: HevyWorkout[],
  templates: Map<string, ExerciseTemplate>,
  opts: { now: Date; weeks: number; tzOffsetMin: number },
): TrainingSummary {
  const { now, weeks, tzOffsetMin } = opts;
  const currentWeek = weekStartMs(now.getTime(), tzOffsetMin);
  const weekStarts = Array.from({ length: weeks }, (_, i) => currentWeek - (weeks - 1 - i) * 7 * DAY);
  const weekIndex = (t: number) => weekStarts.indexOf(weekStartMs(t, tzOffsetMin));

  // --- Weekly totals ---
  const weekly: WeekSummary[] = weekStarts.map((ws) => ({
    weekStart: ymd(ws, tzOffsetMin),
    workouts: 0,
    hardSets: 0,
    volumeKg: 0,
    minutes: 0,
  }));
  for (const w of workouts) {
    const i = weekIndex(Date.parse(w.start_time));
    if (i < 0) continue;
    const st = workoutStats(w);
    weekly[i].workouts++;
    weekly[i].hardSets += st.hardSets;
    weekly[i].volumeKg += st.volumeKg;
    weekly[i].minutes += minutesOf(w);
  }
  weekly.forEach((wk) => {
    wk.volumeKg = Math.round(wk.volumeKg);
    wk.minutes = Math.round(wk.minutes);
  });

  // --- Sets per muscle group: primary = 1 set, each secondary = 0.5 ---
  const muscleWeeks = new Map<string, number[]>();
  const addMuscle = (m: string, i: number, n: number) => {
    if (!m || m === 'other' || m === 'cardio') return;
    if (!muscleWeeks.has(m)) muscleWeeks.set(m, new Array(weeks).fill(0));
    muscleWeeks.get(m)![i] += n;
  };
  for (const w of workouts) {
    const i = weekIndex(Date.parse(w.start_time));
    if (i < 0) continue;
    for (const ex of w.exercises) {
      const t = templates.get(ex.exercise_template_id);
      if (!t) continue;
      const n = ex.sets.filter(isWorking).length;
      addMuscle(t.primary_muscle_group, i, n);
      for (const m of t.secondary_muscle_groups ?? []) addMuscle(m, i, n * 0.5);
    }
  }
  const last = weeks - 1;
  const muscles: MuscleSets[] = [...muscleWeeks.entries()]
    .map(([muscle, arr]) => {
      const prior = arr.slice(Math.max(0, last - 4), last);
      return {
        muscle,
        thisWeek: round1(arr[last]),
        avgPrior4: round1(prior.length ? prior.reduce((a, b) => a + b, 0) / prior.length : 0),
      };
    })
    .sort((a, b) => b.thisWeek + b.avgPrior4 - (a.thisWeek + a.avgPrior4));

  // --- Strength trends on weighted lifts ---
  type Agg = { title: string; sessions: Set<string>; weekBest: Map<number, number>; best: LiftTrend['bestSet'] & { e: number } };
  const lifts = new Map<string, Agg>();
  for (const w of workouts) {
    const t = Date.parse(w.start_time);
    const ws = weekStartMs(t, tzOffsetMin);
    for (const ex of w.exercises) {
      const tpl = templates.get(ex.exercise_template_id);
      if (tpl && tpl.type !== 'weight_reps') continue; // skip bodyweight, cardio, timed
      for (const s of ex.sets) {
        if (!isWorking(s) || !s.weight_kg || !s.reps) continue;
        const e = e1rm(s.weight_kg, s.reps);
        if (e === null) continue;
        let a = lifts.get(ex.exercise_template_id);
        if (!a) {
          a = { title: ex.title, sessions: new Set(), weekBest: new Map(), best: { weight_kg: 0, reps: 0, date: '', e: 0 } };
          lifts.set(ex.exercise_template_id, a);
        }
        a.sessions.add(w.id);
        a.weekBest.set(ws, Math.max(a.weekBest.get(ws) ?? 0, e));
        if (e > a.best.e) a.best = { weight_kg: s.weight_kg, reps: s.reps, date: w.start_time, e };
      }
    }
  }
  const bestIn = (a: Agg, fromWeek: number, toWeek: number) => {
    let b = 0;
    for (const [ws, e] of a.weekBest) if (ws >= fromWeek && ws <= toWeek) b = Math.max(b, e);
    return b || null;
  };
  const liftTrends: LiftTrend[] = [...lifts.entries()]
    .filter(([, a]) => a.sessions.size >= 2)
    .map(([id, a]) => {
      const recent = bestIn(a, currentWeek - 7 * DAY, currentWeek);
      const baseline = bestIn(a, currentWeek - 6 * 7 * DAY, currentWeek - 4 * 7 * DAY);
      return {
        exerciseTemplateId: id,
        title: a.title,
        sessions: a.sessions.size,
        recentE1rm: round1(recent ?? 0),
        baselineE1rm: baseline ? round1(baseline) : null,
        changePct: recent && baseline ? round1(((recent - baseline) / baseline) * 100) : null,
        bestSet: { weight_kg: a.best.weight_kg, reps: a.best.reps, date: a.best.date },
        history: [...a.weekBest.entries()]
          .sort(([x], [y]) => x - y)
          .map(([ws, e]) => ({ weekStart: ymd(ws, tzOffsetMin), e1rm: round1(e) })),
      };
    })
    .filter((l) => l.recentE1rm > 0)
    .sort((a, b) => b.sessions - a.sessions)
    .slice(0, 8);

  const recent: RecentWorkout[] = workouts.slice(0, 10).map((w) => {
    const st = workoutStats(w);
    return {
      id: w.id,
      title: w.title,
      start: w.start_time,
      minutes: Math.round(minutesOf(w)),
      exercises: w.exercises.length,
      hardSets: st.hardSets,
      volumeKg: Math.round(st.volumeKg),
    };
  });

  return { generatedAt: now.toISOString(), weeks: weekly, muscles, lifts: liftTrends, recent };
}
