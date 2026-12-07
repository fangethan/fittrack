import { readFileSync } from 'node:fs';
import { badgeProgress, gymRecords, loggingStreaks } from '../../mobile/src/lib/achievements.ts';
import { latestBodyFat, trend } from '../../mobile/src/lib/body.ts';
import { parseHevyCsv } from '../../mobile/src/lib/hevyCsv.ts';
const assert = (c: boolean, m: string) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };

const H = '"title","start_time","end_time","description","exercise_title","superset_id","exercise_notes","set_index","set_type","weight_kg","reps","distance_km","duration_seconds","rpe"';
const row = (title: string, day: number, ex: string, i: number, kg: string, reps: string, type = 'normal') =>
  `"${title}","${day} Nov 2026, 18:00","${day} Nov 2026, 19:00","","${ex}","","",${i},"${type}",${kg},${reps},,,`;
const csv = [H,
  row('Push A', 2, 'Bench Press (Barbell)', 0, '60', '10', 'warmup'),
  row('Push A', 2, 'Bench Press (Barbell)', 1, '80', '5'),
  row('Push A', 2, 'Pull Up', 0, '', '8'),
  row('Push B', 4, 'Bench Press (Barbell)', 0, '82.5', '5'),
  row('Push B', 4, 'Pull Up', 0, '', '10'),
  row('Push C', 9, 'Bench Press (Barbell)', 0, '85', '3'),
  row('Push C', 9, 'Bench Press (Barbell)', 1, '100', '20'), // over 12 reps: ignored for 1RM
  row('Push C', 9, 'Pull Up', 0, '', '9'),
  row('Legs', 10, 'Squat (Barbell)', 0, '140', '5'),          // only 1 session: not a record yet
].join('\n');
const ws = parseHevyCsv(csv).workouts;
const recs = gymRecords(ws);
const get = (k: string) => recs.find((r) => r.key === k);
const bench = get('lift:bench press (barbell)');
assert(!!bench && bench.value === 96.3 && bench.detail === '82.5 kg × 5' && bench.date === '2026-11-04', 'bench est. 1RM record: best of 3 sessions, warm-ups and 20-rep sets ignored');
assert(!get('lift:squat (barbell)'), 'a lift done once is not a record yet');
assert(get('reps:pull up')?.value === 10, 'bodyweight pull up: most reps');
assert(get('gym:volume')?.value === 85 * 3 + 100 * 20 && get('gym:volume')?.detail === 'Push C', 'most volume in one workout (all working sets count)');
assert(get('gym:week')?.value === 2 && get('gym:week')?.date === '2026-11-04', 'most workouts in a week');

// real export, if present (not in git)
const real = '/Users/ethanfang/.claude/uploads/5ea56ac9-eb9e-4399-8108-0db7fa6330d8/99081e91-workout_data.csv';
try {
  const r = gymRecords(parseHevyCsv(readFileSync(real, 'utf8')).workouts);
  console.log('     real export:', r.length, 'gym records, e.g.', r.filter((x) => x.unit === 'kg_e1rm').slice(0, 3).map((x) => `${x.label} ${x.value}`).join('; '));
} catch {}

// logging streaks
const day = (d: string) => d;
const set = new Set(['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-05', '2026-12-06'].map(day));
let s = loggingStreaks(set, new Date(2026, 11, 7, 10));
assert(s.best === 3 && s.bestEnd === '2026-12-03' && s.current === 2, 'logging streak: best 3, current 2 (counting from yesterday)');
set.add('2026-12-07');
s = loggingStreaks(set, new Date(2026, 11, 7, 10));
assert(s.current === 3, 'logging today extends the current streak');

// badges
const b = badgeProgress({ workouts: 225, runKm: 235.5, swimKm: 10, stepDays: 130, stepStreak: 15, logDays: 0, logStreak: 0 });
const w = b.find((x) => x.id === 'workouts')!;
assert(w.unlocked.length === 4 && w.next?.at === 250 && w.levels === 7, '225 workouts: 4 badges unlocked, next at 250');
assert(b.find((x) => x.id === 'logDays')!.unlocked.length === 0 && b.find((x) => x.id === 'logDays')!.next?.at === 7, 'no meals: first badge at 7 days');

// body measurements
const m = (date: string, waist: number | null, fat: number | null) => ({ date, body_fat: fat, waist_cm: waist, chest_cm: null, hips_cm: null, arm_cm: null, thigh_cm: null, neck_cm: null });
const rows = [m('2026-10-01', 90, 20), m('2026-11-01', 88, null), m('2026-11-20', 86.5, 18.5), m('2026-12-05', 86, null)];
const tw = trend(rows, 'waist_cm')!;
assert(tw.latest === 86 && tw.since === '2026-11-01' && tw.change === -2, 'waist change vs the entry 4+ weeks earlier');
assert(trend(rows, 'body_fat')!.change === -1.5, 'body fat change skips days without a reading');
const lf = latestBodyFat(rows, [{ date: new Date('2026-12-01T08:00:00Z'), kg: 80, bodyFat: 19 }]);
assert(lf?.value === 19 && lf.source === 'scale', 'a newer smart-scale reading wins over an older hand-entered one');
