// Daily copies of the phone's database, kept on the Mac so losing the phone doesn't lose the history.
// The phone stays the main copy: it sends everything once a day, and can restore from any kept copy.
import { chmod, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { z } from 'zod';

export const KEEP_DAYS = 30;
export const DEFAULT_BACKUP_DIR = fileURLToPath(new URL('../data/backups/', import.meta.url));

/** The tables the app stores. Only these are accepted, so a backup can't smuggle in anything else. */
export const TABLES = ['meals', 'settings', 'foods', 'gym_workouts', 'measurements', 'achievements', 'achievement_history'] as const;

const Row = z.record(z.string().regex(/^[a-z_][a-z0-9_]*$/), z.union([z.string(), z.number(), z.null()]));
const Rows = z.array(Row).max(200_000).default([]);
export const Backup = z.object({
  version: z.literal(1),
  /** The phone's local date (YYYY-MM-DD): one kept copy per day, a later backup that day replaces it. */
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  createdAt: z.string(),
  tables: z.object({
    meals: Rows,
    settings: Rows,
    foods: Rows,
    gym_workouts: Rows,
    measurements: Rows,
    achievements: Rows,
    achievement_history: Rows,
  } satisfies Record<(typeof TABLES)[number], typeof Rows>),
});
export type Backup = z.infer<typeof Backup>;

export type BackupInfo = { name: string; date: string; createdAt: string; bytes: number; counts: Record<string, number> };

const NAME = /^fittrack-(\d{4}-\d{2}-\d{2})\.json$/;
const fileName = (date: string) => `fittrack-${date}.json`;
const countsOf = (b: Backup) => Object.fromEntries(Object.entries(b.tables).map(([k, rows]) => [k, rows.length]));

/** Saves one day's copy (written to a temp file and renamed, so a crash never leaves half a file), then keeps the newest 30. */
export async function saveBackup(dir: string, backup: Backup): Promise<BackupInfo> {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const name = fileName(backup.date);
  const target = path.join(dir, name);
  const tmp = `${target}.tmp`;
  const text = JSON.stringify(backup);
  await writeFile(tmp, text, { mode: 0o600 });
  await chmod(tmp, 0o600);
  await rename(tmp, target);
  await prune(dir);
  return { name, date: backup.date, createdAt: backup.createdAt, bytes: Buffer.byteLength(text), counts: countsOf(backup) };
}

async function names(dir: string): Promise<string[]> {
  const all = await readdir(dir).catch((e: NodeJS.ErrnoException) => {
    if (e.code === 'ENOENT') return [];
    throw e;
  });
  return all.filter((n) => NAME.test(n)).sort().reverse(); // newest first (dates sort as text)
}

async function prune(dir: string) {
  for (const old of (await names(dir)).slice(KEEP_DAYS)) await rm(path.join(dir, old), { force: true });
}

/** Kept copies, newest first, with how many rows each table had. */
export async function listBackups(dir: string): Promise<BackupInfo[]> {
  const out: BackupInfo[] = [];
  for (const name of await names(dir)) {
    const file = path.join(dir, name);
    try {
      const [text, st] = await Promise.all([readFile(file, 'utf8'), stat(file)]);
      const b = Backup.parse(JSON.parse(text));
      out.push({ name, date: b.date, createdAt: b.createdAt, bytes: st.size, counts: countsOf(b) });
    } catch {
      // A damaged file is skipped rather than hiding the good ones.
    }
  }
  return out;
}

/** One kept copy by name, or null. Only names this module writes are accepted (no paths). */
export async function readBackup(dir: string, name: string): Promise<Backup | null> {
  if (!NAME.test(name)) return null;
  try {
    return Backup.parse(JSON.parse(await readFile(path.join(dir, name), 'utf8')));
  } catch {
    return null;
  }
}
