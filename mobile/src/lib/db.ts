import type { SQLiteDatabase } from 'expo-sqlite';

import type { ImportedWorkout } from './hevyCsv';
import type { Units } from './units';

/** An empty item for typing in by hand. */
export const blankItem = (): MealItem => ({ name: '', portion: '', grams: 100, calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0, saved_food_id: null });

export type MealItem = {
  name: string;
  portion: string;
  grams: number;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  saved_food_id?: string | null;
};

export type Meal = {
  id: number;
  eatenAt: string; // ISO timestamp
  label: string;
  items: MealItem[];
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
};

export type SavedFood = {
  id: string;
  name: string;
  serving: string;
  grams: number;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
};

export type Goal = 'lose' | 'maintain' | 'gain';

/** Mirrors the Goals schema in server/src/coach.ts. All weights stored in kg. */
export type Goals = {
  body: { goal: Goal; targetDelta: number; targetWeightKg: number | null; targetDate: string | null };
  diet: { proteinPerKg: number; notes: string };
  gym: {
    sessionsPerWeek: number | null;
    focus: 'strength' | 'hypertrophy' | 'general' | null;
    liftTargets: { name: string; weightKg: number; reps: number }[];
  };
  cardio: { runKmPerWeek: number | null; swimMPerWeek: number | null; raceGoal: string };
  notes: string;
  /** What you're training for, most important first (see lib/focus.ts). Empty = inferred from the body goal. */
  training: ('endurance' | 'speed' | 'swim' | 'strength' | 'muscle' | 'fatloss' | 'health')[];
};

export type Profile = { age: number | null; sex: 'male' | 'female' | 'other' | null; heightCm: number | null };

/** 'flash' falls back to Flash-Lite once Flash's free daily quota is used up. */
export type AiModel = 'flash' | 'flash-lite';
export type Settings = { units: Units; goals: Goals; profile: Profile; aiModel: AiModel };

export const DEFAULT_SETTINGS: Settings = {
  units: 'kg',
  aiModel: 'flash',
  goals: {
    body: { goal: 'lose', targetDelta: 500, targetWeightKg: null, targetDate: null },
    diet: { proteinPerKg: 1.8, notes: '' },
    gym: { sessionsPerWeek: null, focus: null, liftTargets: [] },
    cardio: { runKmPerWeek: null, swimMPerWeek: null, raceGoal: '' },
    notes: '',
    training: [],
  },
  profile: { age: null, sex: null, heightCm: null },
};

export async function migrate(db: SQLiteDatabase) {
  await db.execAsync(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS meals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      eaten_at TEXT NOT NULL,
      label TEXT NOT NULL,
      items_json TEXT NOT NULL,
      calories REAL NOT NULL,
      protein_g REAL NOT NULL,
      carbs_g REAL NOT NULL,
      fat_g REAL NOT NULL
    );
    CREATE INDEX IF NOT EXISTS meals_eaten_at ON meals (eaten_at);
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS foods (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      serving TEXT NOT NULL,
      grams REAL NOT NULL,
      calories REAL NOT NULL,
      protein_g REAL NOT NULL,
      carbs_g REAL NOT NULL,
      fat_g REAL NOT NULL,
      use_count INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );
    -- Workouts imported from a Hevy CSV export (for people without Hevy Pro's API).
    CREATE TABLE IF NOT EXISTS gym_workouts (
      id TEXT PRIMARY KEY,
      start_time TEXT NOT NULL,
      data_json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS gym_workouts_start ON gym_workouts (start_time);
    -- Body measurements entered by hand (cm and %), one row per day.
    CREATE TABLE IF NOT EXISTS measurements (
      date TEXT PRIMARY KEY,
      body_fat REAL,
      waist_cm REAL,
      chest_cm REAL,
      hips_cm REAL,
      arm_cm REAL,
      thigh_cm REAL,
      neck_cm REAL
    );
    -- Personal records and badges, remembered even if the data behind them is later removed.
    CREATE TABLE IF NOT EXISTS achievements (
      key TEXT PRIMARY KEY,
      category TEXT NOT NULL,
      label TEXT NOT NULL,
      value REAL NOT NULL,
      unit TEXT NOT NULL,
      better TEXT NOT NULL,
      date TEXT NOT NULL,
      detail TEXT,
      celebrated INTEGER NOT NULL DEFAULT 0
    );
    -- Every time a record was set or beaten, for the record's history.
    CREATE TABLE IF NOT EXISTS achievement_history (
      key TEXT NOT NULL,
      value REAL NOT NULL,
      date TEXT NOT NULL,
      PRIMARY KEY (key, date, value)
    );
  `);
}

// ---------- Imported gym workouts (Hevy CSV) ----------

/**
 * Saves imported workouts. Re-importing a newer export only adds what's new; workouts already
 * stored are replaced (in case they were edited in Hevy). Returns how many were new.
 */
export async function importGymWorkouts(db: SQLiteDatabase, workouts: ImportedWorkout[]): Promise<{ added: number; updated: number }> {
  let added = 0;
  let updated = 0;
  await db.withTransactionAsync(async () => {
    for (const w of workouts) {
      const existing = await db.getFirstAsync<{ id: string }>('SELECT id FROM gym_workouts WHERE id = ?', w.id);
      await db.runAsync('INSERT OR REPLACE INTO gym_workouts (id, start_time, data_json) VALUES (?, ?, ?)', w.id, w.start_time, JSON.stringify(w));
      if (existing) updated++;
      else added++;
    }
  });
  await setKV(db, 'gymImportedAt', new Date().toISOString());
  return { added, updated };
}

/** Imported workouts that started on or after `since`, newest first. */
export async function gymWorkoutsSince(db: SQLiteDatabase, since: Date): Promise<ImportedWorkout[]> {
  const rows = await db.getAllAsync<{ data_json: string }>(
    'SELECT data_json FROM gym_workouts WHERE start_time >= ? ORDER BY start_time DESC',
    since.toISOString(),
  );
  return rows.map((r) => JSON.parse(r.data_json) as ImportedWorkout);
}

export type GymImportInfo = { count: number; first: string | null; last: string | null; importedAt: string | null };
export async function gymImportInfo(db: SQLiteDatabase): Promise<GymImportInfo> {
  const r = await db.getFirstAsync<{ n: number; first: string | null; last: string | null }>(
    'SELECT COUNT(*) AS n, MIN(start_time) AS first, MAX(start_time) AS last FROM gym_workouts',
  );
  return { count: r?.n ?? 0, first: r?.first ?? null, last: r?.last ?? null, importedAt: await getKV<string>(db, 'gymImportedAt') };
}

export async function clearGymWorkouts(db: SQLiteDatabase) {
  await db.runAsync('DELETE FROM gym_workouts');
  await setKV(db, 'gymImportedAt', null);
}

// ---------- Meals ----------

type MealRow = {
  id: number;
  eaten_at: string;
  label: string;
  items_json: string;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
};

const toMeal = (r: MealRow): Meal => ({
  id: r.id,
  eatenAt: r.eaten_at,
  label: r.label,
  items: JSON.parse(r.items_json),
  calories: r.calories,
  protein_g: r.protein_g,
  carbs_g: r.carbs_g,
  fat_g: r.fat_g,
});

export function totals(items: MealItem[]) {
  return items.reduce(
    (t, i) => ({
      calories: t.calories + i.calories,
      protein_g: t.protein_g + i.protein_g,
      carbs_g: t.carbs_g + i.carbs_g,
      fat_g: t.fat_g + i.fat_g,
    }),
    { calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0 },
  );
}

export async function addMeal(db: SQLiteDatabase, label: string, items: MealItem[], eatenAt = new Date()) {
  const t = totals(items);
  await db.runAsync(
    'INSERT INTO meals (eaten_at, label, items_json, calories, protein_g, carbs_g, fat_g) VALUES (?, ?, ?, ?, ?, ?, ?)',
    eatenAt.toISOString(),
    label,
    JSON.stringify(items),
    t.calories,
    t.protein_g,
    t.carbs_g,
    t.fat_g,
  );
  await bumpFoodUse(db, items);
}

export async function updateMeal(db: SQLiteDatabase, id: number, label: string, items: MealItem[], eatenAt: Date) {
  const t = totals(items);
  await db.runAsync(
    'UPDATE meals SET eaten_at = ?, label = ?, items_json = ?, calories = ?, protein_g = ?, carbs_g = ?, fat_g = ? WHERE id = ?',
    eatenAt.toISOString(),
    label,
    JSON.stringify(items),
    t.calories,
    t.protein_g,
    t.carbs_g,
    t.fat_g,
    id,
  );
}

export async function getMeal(db: SQLiteDatabase, id: number): Promise<Meal | null> {
  const r = await db.getFirstAsync<MealRow>('SELECT * FROM meals WHERE id = ?', id);
  return r ? toMeal(r) : null;
}

export async function deleteMeal(db: SQLiteDatabase, id: number) {
  await db.runAsync('DELETE FROM meals WHERE id = ?', id);
}

export async function mealsBetween(db: SQLiteDatabase, start: Date, end: Date): Promise<Meal[]> {
  const rows = await db.getAllAsync<MealRow>(
    'SELECT * FROM meals WHERE eaten_at >= ? AND eaten_at < ? ORDER BY eaten_at DESC',
    start.toISOString(),
    end.toISOString(),
  );
  return rows.map(toMeal);
}

// ---------- Saved foods ----------

const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

/** Most-used first, so the AI and the picker see your staples first. */
export async function listFoods(db: SQLiteDatabase): Promise<SavedFood[]> {
  return db.getAllAsync<SavedFood>(
    'SELECT id, name, serving, grams, calories, protein_g, carbs_g, fat_g FROM foods ORDER BY use_count DESC, name COLLATE NOCASE',
  );
}

/** Saves an item as a reusable food. Re-saving the same name updates it instead of duplicating. */
export async function saveFood(db: SQLiteDatabase, item: MealItem): Promise<string> {
  const existing = await db.getFirstAsync<{ id: string }>('SELECT id FROM foods WHERE name = ? COLLATE NOCASE', item.name.trim());
  return writeFood(db, existing?.id ?? newId(), item);
}

/** Saves an item as a new food, never replacing one (the caller picks a name that isn't taken). */
export async function addFood(db: SQLiteDatabase, item: MealItem): Promise<string> {
  return writeFood(db, newId(), item);
}

async function writeFood(db: SQLiteDatabase, id: string, item: MealItem): Promise<string> {
  await db.runAsync(
    `INSERT INTO foods (id, name, serving, grams, calories, protein_g, carbs_g, fat_g, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET name = excluded.name, serving = excluded.serving, grams = excluded.grams,
       calories = excluded.calories, protein_g = excluded.protein_g, carbs_g = excluded.carbs_g, fat_g = excluded.fat_g,
       updated_at = excluded.updated_at`,
    id,
    item.name.trim(),
    item.portion || `${Math.round(item.grams)} g`,
    item.grams,
    item.calories,
    item.protein_g,
    item.carbs_g,
    item.fat_g,
    new Date().toISOString(),
  );
  return id;
}

export async function deleteFood(db: SQLiteDatabase, id: string) {
  await db.runAsync('DELETE FROM foods WHERE id = ?', id);
}

async function bumpFoodUse(db: SQLiteDatabase, items: MealItem[]) {
  for (const i of items) if (i.saved_food_id) await db.runAsync('UPDATE foods SET use_count = use_count + 1 WHERE id = ?', i.saved_food_id);
}

export const foodToItem = (f: SavedFood, servings = 1): MealItem => ({
  name: f.name,
  portion: servings === 1 ? f.serving : `${servings} × ${f.serving}`,
  grams: f.grams * servings,
  calories: f.calories * servings,
  protein_g: f.protein_g * servings,
  carbs_g: f.carbs_g * servings,
  fat_g: f.fat_g * servings,
  saved_food_id: f.id,
});

// ---------- Body measurements ----------

export const MEASURE_FIELDS = ['waist_cm', 'chest_cm', 'hips_cm', 'arm_cm', 'thigh_cm', 'neck_cm'] as const;
export type MeasureField = (typeof MEASURE_FIELDS)[number];
export type Measurement = { date: string; body_fat: number | null } & Record<MeasureField, number | null>;

export async function saveMeasurement(db: SQLiteDatabase, m: Measurement) {
  await db.runAsync(
    `INSERT INTO measurements (date, body_fat, waist_cm, chest_cm, hips_cm, arm_cm, thigh_cm, neck_cm) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(date) DO UPDATE SET body_fat = excluded.body_fat, waist_cm = excluded.waist_cm, chest_cm = excluded.chest_cm,
       hips_cm = excluded.hips_cm, arm_cm = excluded.arm_cm, thigh_cm = excluded.thigh_cm, neck_cm = excluded.neck_cm`,
    m.date,
    m.body_fat,
    m.waist_cm,
    m.chest_cm,
    m.hips_cm,
    m.arm_cm,
    m.thigh_cm,
    m.neck_cm,
  );
}

/** All measurements, oldest first. */
export const listMeasurements = (db: SQLiteDatabase) => db.getAllAsync<Measurement>('SELECT * FROM measurements ORDER BY date');

export async function deleteMeasurement(db: SQLiteDatabase, date: string) {
  await db.runAsync('DELETE FROM measurements WHERE date = ?', date);
}

// ---------- Achievements ----------

export type Achievement = {
  key: string;
  category: string;
  label: string;
  value: number;
  unit: string;
  better: 'higher' | 'lower';
  date: string; // YYYY-MM-DD when it was set
  detail: string | null;
};
export type StoredAchievement = Achievement & { celebrated: number };

export const listAchievements = (db: SQLiteDatabase) =>
  db.getAllAsync<StoredAchievement>('SELECT * FROM achievements ORDER BY date DESC, label');

export const achievementHistory = (db: SQLiteDatabase, key: string) =>
  db.getAllAsync<{ value: number; date: string }>('SELECT value, date FROM achievement_history WHERE key = ? ORDER BY date', key);

export async function markCelebrated(db: SQLiteDatabase, keys: string[]) {
  for (const k of keys) await db.runAsync('UPDATE achievements SET celebrated = 1 WHERE key = ?', k);
}

/** Only fresh records get a celebration; older ones found in an import or on first run are saved quietly. */
const CELEBRATE_WITHIN_DAYS = 14;

/**
 * Saves records that are new or beaten. Returns the ones worth celebrating. The first run stores
 * everything quietly, so a new user isn't shown 30 "new record" pop-ups at once.
 */
export async function syncAchievements(db: SQLiteDatabase, found: Achievement[], today = new Date()): Promise<StoredAchievement[]> {
  const seeded = await getKV<boolean>(db, 'achievementsSeeded');
  const existing = new Map((await listAchievements(db)).map((a) => [a.key, a]));
  const cutoff = new Date(today.getTime() - CELEBRATE_WITHIN_DAYS * 86_400_000).toISOString().slice(0, 10);
  for (const a of found) {
    const old = existing.get(a.key);
    const improved = !old || (a.better === 'higher' ? a.value > old.value + 1e-9 : a.value < old.value - 1e-9);
    if (!improved) continue;
    const quiet = !seeded || a.date < cutoff ? 1 : 0;
    await db.runAsync(
      `INSERT INTO achievements (key, category, label, value, unit, better, date, detail, celebrated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET label = excluded.label, value = excluded.value, unit = excluded.unit, better = excluded.better,
         date = excluded.date, detail = excluded.detail, celebrated = excluded.celebrated`,
      a.key,
      a.category,
      a.label,
      a.value,
      a.unit,
      a.better,
      a.date,
      a.detail,
      quiet,
    );
    await db.runAsync('INSERT OR IGNORE INTO achievement_history (key, value, date) VALUES (?, ?, ?)', a.key, a.value, a.date);
  }
  if (!seeded) await setKV(db, 'achievementsSeeded', true);
  return (await listAchievements(db)).filter((a) => !a.celebrated);
}

// ---------- Settings & key-value ----------

export async function getKV<T>(db: SQLiteDatabase, key: string): Promise<T | null> {
  const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM settings WHERE key = ?', key);
  return row ? (JSON.parse(row.value) as T) : null;
}

export async function setKV(db: SQLiteDatabase, key: string, value: unknown) {
  await db.runAsync(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    key,
    JSON.stringify(value),
  );
}

export async function getSettings(db: SQLiteDatabase): Promise<Settings> {
  const raw = await getKV<Partial<Settings> & { goal?: Goal; targetDelta?: number }>(db, 'settings');
  if (!raw) return DEFAULT_SETTINGS;
  const d = DEFAULT_SETTINGS;
  const g = raw.goals;
  return {
    units: raw.units ?? d.units,
    aiModel: raw.aiModel ?? d.aiModel,
    profile: { ...d.profile, ...raw.profile },
    goals: {
      // Older versions stored goal/targetDelta at the top level.
      body: { ...d.goals.body, ...(raw.goal ? { goal: raw.goal, targetDelta: raw.targetDelta ?? 500 } : {}), ...g?.body },
      diet: { ...d.goals.diet, ...g?.diet },
      gym: { ...d.goals.gym, ...g?.gym },
      cardio: { ...d.goals.cardio, ...g?.cardio },
      notes: g?.notes ?? '',
      training: g?.training ?? [],
    },
  };
}

export async function saveSettings(db: SQLiteDatabase, s: Settings) {
  await setKV(db, 'settings', s);
}

export const getCoachReport = <T>(db: SQLiteDatabase) => getKV<{ at: string; focus: string; report: T }>(db, 'coach_report');
export const saveCoachReport = (db: SQLiteDatabase, focus: string, report: unknown) =>
  setKV(db, 'coach_report', { at: new Date().toISOString(), focus, report });
