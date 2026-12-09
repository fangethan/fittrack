import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import type { SQLiteDatabase } from 'expo-sqlite';

import { fetchImportedSummary, fetchStatus, fetchTrainingSummary } from './api';
import { gymImportInfo, gymWorkoutsSince, importGymWorkouts } from './db';
import { HevyCsvError, parseHevyCsv, type ImportedWorkout } from './hevyCsv';
import { parseHevyText } from './hevyText';
import type { TrainingSummary } from './training';

export type HevyImportResult = { added: number; updated: number; total: number; first: string; last: string };

/**
 * Lets the user pick Hevy's "Export Workouts" CSV and saves every workout on the phone.
 * Returns null if they cancel. Throws HevyCsvError with a readable message for a wrong file.
 */
export async function pickAndImportHevyExport(db: SQLiteDatabase): Promise<HevyImportResult | null> {
  const pick = await DocumentPicker.getDocumentAsync({
    type: ['text/csv', 'text/comma-separated-values', 'application/csv', 'text/plain'],
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (pick.canceled || !pick.assets?.length) return null;
  const text = await new File(pick.assets[0].uri).text();
  const parsed = parseHevyCsv(text);
  const { added, updated } = await importGymWorkouts(db, parsed.workouts);
  const ws = parsed.workouts;
  return { added, updated, total: ws.length, first: ws[0].start_time, last: ws[ws.length - 1].start_time };
}

export type HevyTextResult = { workout: ImportedWorkout; added: boolean; dateFound: boolean; sets: number };

/**
 * Saves one workout pasted as text (Hevy → workout → Share → Workout Text → Copy). A workout already here with the same
 * start time (e.g. from an earlier CSV import) is replaced rather than duplicated.
 */
export async function importHevyText(db: SQLiteDatabase, text: string): Promise<HevyTextResult> {
  const { workout, dateFound, sets } = parseHevyText(text);
  const same = await db.getFirstAsync<{ id: string }>('SELECT id FROM gym_workouts WHERE start_time = ?', workout.start_time);
  const w = same ? { ...workout, id: same.id } : workout;
  const { added } = await importGymWorkouts(db, [w]);
  return { workout: w, added: added > 0, dateFound, sets };
}

export const importErrorMessage = (e: unknown) =>
  e instanceof HevyCsvError ? e.message : `Couldn't read that file. ${e instanceof Error ? e.message : String(e)}`;

/** Weeks of history used for gym stats and coaching. */
export const GYM_WEEKS = 8;

export type GymSource = 'hevy-api' | 'import' | 'none';

/**
 * Gym stats from Hevy's API when the server has a Hevy Pro key, otherwise from workouts imported
 * from a Hevy export. `source: 'none'` means neither: show the import prompt.
 */
export async function loadGymSummary(db: SQLiteDatabase): Promise<{ source: GymSource; summary: TrainingSummary | null }> {
  const status = await fetchStatus().catch(() => null);
  if (status?.hevy) return { source: 'hevy-api', summary: await fetchTrainingSummary(GYM_WEEKS) };
  const info = await gymImportInfo(db);
  if (!info.count) return { source: 'none', summary: null };
  const workouts = await gymWorkoutsSince(db, new Date(Date.now() - (GYM_WEEKS + 1) * 7 * 86_400_000));
  return { source: 'import', summary: await fetchImportedSummary(workouts, GYM_WEEKS) };
}

/** Recent imported workouts for coaching, when Hevy's API isn't connected. */
export async function gymWorkoutsForCoach(db: SQLiteDatabase) {
  const status = await fetchStatus().catch(() => null);
  if (status?.hevy) return undefined;
  const ws = await gymWorkoutsSince(db, new Date(Date.now() - (GYM_WEEKS + 1) * 7 * 86_400_000));
  return ws.length ? ws : undefined;
}
