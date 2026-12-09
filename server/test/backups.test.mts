import { mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { Backup, KEEP_DAYS, listBackups, readBackup, saveBackup, TABLES } from '../src/backups.ts';
import { TABLES as APP_TABLES } from '../../mobile/src/lib/backup.ts';
import { aiUsage, countAiCall, pacificDay, resetUsage } from '../src/log.ts';
import { resetQuotaState, setGenerator, structuredCall } from '../src/ai.ts';
const assert = (c: boolean, m: string) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };

const dir = await mkdtemp(path.join(tmpdir(), 'fittrack-backups-'));
const backup = (date: string, meals = 1) => Backup.parse({
  version: 1, date, createdAt: `${date}T20:00:00.000Z`,
  tables: {
    meals: Array.from({ length: meals }, (_, i) => ({ id: i + 1, eaten_at: `${date}T08:00:00.000Z`, label: 'Oats', items_json: '[]', calories: 300, protein_g: 10, carbs_g: 50, fat_g: 5 })),
    settings: [{ key: 'settings', value: '{"units":"kg"}' }],
    foods: [], gym_workouts: [], measurements: [{ date, body_fat: null, waist_cm: 80, chest_cm: null, hips_cm: null, arm_cm: null, thigh_cm: null, neck_cm: null }],
    achievements: [], achievement_history: [],
  },
});

try {
  assert(JSON.stringify(TABLES) === JSON.stringify(APP_TABLES), 'app and server back up the same tables');

  const info = await saveBackup(dir, backup('2026-12-01', 3));
  assert(info.name === 'fittrack-2026-12-01.json' && info.counts.meals === 3 && info.counts.measurements === 1, 'save returns name and row counts');
  const mode = (await stat(path.join(dir, info.name))).mode & 0o777;
  assert(mode === 0o600, `backup file is readable only by you (mode ${mode.toString(8)})`);

  await saveBackup(dir, backup('2026-12-01', 5));
  let list = await listBackups(dir);
  assert(list.length === 1 && list[0].counts.meals === 5, 'a later backup the same day replaces that day');

  const back = await readBackup(dir, 'fittrack-2026-12-01.json');
  assert(back?.tables.meals.length === 5 && back.tables.meals[0].label === 'Oats', 'read returns the full copy');
  assert((await readBackup(dir, '../../.env')) === null && (await readBackup(dir, 'fittrack-2026-12-01.json/../x')) === null, 'read refuses anything but backup names (no paths)');

  for (let d = 2; d <= 40; d++) await saveBackup(dir, backup(`2026-11-${String(d % 30 + 1).padStart(2, '0')}`.replace('2026-11-', d <= 29 ? '2026-11-' : '2026-10-')));
  list = await listBackups(dir);
  const files = (await readdir(dir)).filter((f) => f.endsWith('.json'));
  assert(list.length === KEEP_DAYS && files.length === KEEP_DAYS, `keeps only the newest ${KEEP_DAYS} (have ${files.length})`);
  assert(list[0].date === '2026-12-01' && list.every((b, i) => i === 0 || b.date < list[i - 1].date), 'listed newest first, today kept');
  assert(!files.some((f) => f.endsWith('.tmp')), 'no temp files left behind');

  await writeFile(path.join(dir, 'fittrack-2099-01-01.json'), 'not json');
  list = await listBackups(dir);
  assert(list.length === KEEP_DAYS && list[0].date === '2026-12-01', 'a damaged file is skipped, the rest still listed');

  const bad = Backup.safeParse({ version: 1, date: '2026-12-01', createdAt: 'x', tables: { meals: [{ 'id; DROP TABLE meals': 1 }] } });
  assert(!bad.success, 'column names must be plain identifiers');
  const extra = Backup.parse({ version: 1, date: '2026-12-01', createdAt: 'x', tables: { meals: [], secrets: [{ a: 1 }] } });
  assert(!('secrets' in extra.tables), 'unknown tables are dropped');
  assert(!Backup.safeParse({ ...backup('2026-12-01'), date: '../../x' }).success, 'date must be YYYY-MM-DD');

  // AI usage counter (Gemini quotas reset at midnight Pacific)
  resetUsage();
  const noonPacific = Date.parse('2026-12-09T20:00:00Z'); // 12:00 in Los Angeles
  countAiCall('flash', true, noonPacific);
  countAiCall('flash', false, noonPacific);
  let u = aiUsage(noonPacific);
  assert(u.day === '2026-12-09' && u.models.flash?.calls === 2 && u.models.flash.failed === 1, 'counts calls and failures per model');
  assert(aiUsage(Date.parse('2026-12-10T09:00:00Z')).models.flash === undefined, 'next Pacific day starts at zero (1am LA)');
  assert(pacificDay(Date.parse('2026-12-10T07:30:00Z')) === '2026-12-09', 'still the same Pacific day at 11:30pm LA');

  resetUsage(); resetQuotaState();
  setGenerator(async (r) => { if (r.model.includes('3.8-flash')) throw Object.assign(new Error('503 high demand'), { status: 503 }); return '{"a":1}'; });
  await structuredCall({ system: 's', input: [{ type: 'text', text: 'hi' }], schema: {}, effort: 'low', prefer: 'flash' });
  u = aiUsage();
  assert(u.models.flash?.failed === 1 && u.models['flash-lite']?.ok === 1, 'a busy Flash then Flash-Lite answer counts one of each');
  setGenerator(null); resetQuotaState();
} finally {
  await rm(dir, { recursive: true, force: true });
}
