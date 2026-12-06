// Workouts imported from a Hevy CSV export on the phone (for people without Hevy Pro's API).
import { z } from 'zod';

import type { ExerciseTemplate, HevyWorkout } from './hevy.js';
import { guessMuscles } from './muscles.js';
import { summarize } from './training.js';

const ImportedSet = z.object({
  index: z.number(),
  type: z.enum(['warmup', 'normal', 'failure', 'dropset']),
  weight_kg: z.number().nullable(),
  reps: z.number().nullable(),
  distance_meters: z.number().nullable(),
  duration_seconds: z.number().nullable(),
  rpe: z.number().nullable(),
});
export const ImportedWorkout = z.object({
  id: z.string().max(300),
  title: z.string().max(300),
  start_time: z.string(),
  end_time: z.string(),
  exercises: z
    .array(
      z.object({
        index: z.number(),
        title: z.string().max(300),
        exercise_template_id: z.string().max(300),
        superset_id: z.number().nullable(),
        sets: z.array(ImportedSet).max(150),
      }),
    )
    .max(100),
});
/** Up to ~6 months of training (the app sends the recent weeks it needs). */
export const ImportedWorkouts = z.array(ImportedWorkout).max(400);

/**
 * The export has exercise names but not Hevy's muscle data, so muscles are guessed from the name.
 * Type: weighted if any set has a weight (counts toward strength trends), else reps-only/timed.
 */
export function templatesForImported(workouts: HevyWorkout[]): Map<string, ExerciseTemplate> {
  const out = new Map<string, ExerciseTemplate>();
  for (const w of workouts)
    for (const ex of w.exercises) {
      const weighted = ex.sets.some((s) => (s.weight_kg ?? 0) > 0);
      const prev = out.get(ex.exercise_template_id);
      if (prev && (prev.type === 'weight_reps' || !weighted)) continue;
      const g = guessMuscles(ex.title);
      const timed = ex.sets.every((s) => !s.reps && (s.duration_seconds || s.distance_meters));
      out.set(ex.exercise_template_id, {
        id: ex.exercise_template_id,
        title: ex.title,
        type: weighted ? 'weight_reps' : timed ? 'duration' : 'reps_only',
        primary_muscle_group: g.primary,
        secondary_muscle_groups: g.secondary,
        equipment: 'unknown',
        is_custom: true,
      });
    }
  return out;
}

/** Gym stats from imported workouts. Hevy's API lists workouts newest first; the CSV is oldest first, so sort. */
/**
 * Gym stats from imported workouts. Cardio logged in Hevy (e.g. a run) is left out: runs come from
 * Garmin, and counting them here too would double them and inflate hard sets.
 */
export function summarizeImported(workouts: HevyWorkout[], opts: Parameters<typeof summarize>[2]) {
  const newestFirst = workouts
    .map((w) => ({ ...w, exercises: w.exercises.filter((e) => guessMuscles(e.title).primary !== 'cardio') }))
    .filter((w) => w.exercises.length)
    .sort((a, b) => b.start_time.localeCompare(a.start_time));
  return summarize(newestFirst, templatesForImported(newestFirst), opts);
}
