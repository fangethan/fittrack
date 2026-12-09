// Daily copies of everything on this phone, kept on the FitTrack server (your Mac). The phone stays the main copy:
// after a sync it sends one copy a day, and Settings can restore from any of the last 30.
import type { SQLiteDatabase } from 'expo-sqlite';

import { uploadBackup } from './api';
import { getKV, setKV } from './db';

/** Every table the app stores, in the order they're restored. */
export const TABLES = ['meals', 'settings', 'foods', 'gym_workouts', 'measurements', 'achievements', 'achievement_history'] as const;
type Table = (typeof TABLES)[number];
type Row = Record<string, string | number | null>;
export type BackupData = { version: 1; date: string; createdAt: string; tables: Record<Table, Row[]> };
export type BackupInfo = { name: string; date: string; createdAt: string; bytes: number; counts: Partial<Record<Table, number>> };

const LAST_KEY = 'lastBackup';

const localDate = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export async function exportData(db: SQLiteDatabase): Promise<BackupData> {
  const tables = {} as Record<Table, Row[]>;
  for (const t of TABLES) tables[t] = await db.getAllAsync<Row>(`SELECT * FROM ${t}`);
  return { version: 1, date: localDate(), createdAt: new Date().toISOString(), tables };
}

/** Anything worth keeping? A fresh install has only defaults, and backing that up would replace a good copy. */
const hasData = (b: BackupData) => b.tables.meals.length + b.tables.foods.length + b.tables.measurements.length + b.tables.gym_workouts.length > 0;

export type LastBackup = { date: string; at: string };
export const lastBackup = (db: SQLiteDatabase) => getKV<LastBackup>(db, LAST_KEY);

/** Sends a copy now. Returns null (and sends nothing) when the phone has no data yet. */
export async function backupNow(db: SQLiteDatabase): Promise<BackupInfo | null> {
  const data = await exportData(db);
  if (!hasData(data)) return null;
  const info = await uploadBackup(data);
  await setKV(db, LAST_KEY, { date: data.date, at: data.createdAt } satisfies LastBackup);
  return info;
}

/** After a sync: one copy a day. Never throws (a failed backup is retried at the next sync). */
export async function backupIfDue(db: SQLiteDatabase) {
  try {
    if ((await lastBackup(db))?.date === localDate()) return;
    await backupNow(db);
  } catch {}
}

/** Replaces everything on this phone with a kept copy, all or nothing. Columns the app no longer has are skipped. */
export async function restoreData(db: SQLiteDatabase, b: BackupData) {
  await db.withExclusiveTransactionAsync(async (tx) => {
    for (const t of TABLES) {
      const cols = new Set((await tx.getAllAsync<{ name: string }>(`PRAGMA table_info(${t})`)).map((c) => c.name));
      await tx.runAsync(`DELETE FROM ${t}`);
      for (const row of b.tables[t] ?? []) {
        const keys = Object.keys(row).filter((k) => cols.has(k));
        if (!keys.length) continue;
        await tx.runAsync(`INSERT INTO ${t} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`, keys.map((k) => row[k]));
      }
    }
  });
}
