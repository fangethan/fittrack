import { HevyClient } from '../src/hevy.ts';
import { summarize, e1rm, weekStartMs } from '../src/training.ts';

const DAY = 86_400_000;
const now = new Date('2026-12-05T18:00:00Z'); // a Saturday
// 3 workouts/week for 8 weeks; bench goes 80kg x5 -> +2.5kg every week; plus a warmup set that must be ignored
const workouts: any[] = [];
for (let wk = 0; wk < 8; wk++) {
  for (const d of [0, 2, 4]) {
    const start = new Date(Date.UTC(2026, 9, 12) + wk * 7 * DAY + d * DAY + 17 * 3600_000); // Mondays from Oct 12
    if (start > now) continue;
    workouts.push({
      id: `w${wk}-${d}`, title: d === 0 ? 'Push' : d === 2 ? 'Pull' : 'Legs',
      start_time: start.toISOString(), end_time: new Date(start.getTime() + 60 * 60_000).toISOString(),
      exercises: d === 0 ? [{ index: 0, title: 'Bench Press (Barbell)', exercise_template_id: 'BENCH', superset_id: null, sets: [
        { index: 0, type: 'warmup', weight_kg: 40, reps: 10 },
        { index: 1, type: 'normal', weight_kg: 80 + wk * 2.5, reps: 5 },
        { index: 2, type: 'normal', weight_kg: 80 + wk * 2.5, reps: 5 },
        { index: 3, type: 'normal', weight_kg: 80 + wk * 2.5, reps: 5 },
      ]}] : d === 2 ? [{ index: 0, title: 'Pull Up', exercise_template_id: 'PULLUP', superset_id: null, sets: [
        { index: 0, type: 'normal', weight_kg: null, reps: 8 }, { index: 1, type: 'normal', weight_kg: null, reps: 8 },
      ]}] : [{ index: 0, title: 'Squat (Barbell)', exercise_template_id: 'SQUAT', superset_id: null, sets: [
        { index: 0, type: 'normal', weight_kg: 100, reps: 5 }, { index: 1, type: 'normal', weight_kg: 100, reps: 20 },
      ]}],
    });
  }
}
workouts.reverse(); // newest first, like the API
const templates = new Map<string, any>([
  ['BENCH', { id: 'BENCH', title: 'Bench', type: 'weight_reps', primary_muscle_group: 'chest', secondary_muscle_groups: ['triceps', 'shoulders'] }],
  ['PULLUP', { id: 'PULLUP', title: 'Pull Up', type: 'bodyweight_reps', primary_muscle_group: 'lats', secondary_muscle_groups: ['biceps'] }],
  ['SQUAT', { id: 'SQUAT', title: 'Squat', type: 'weight_reps', primary_muscle_group: 'quadriceps', secondary_muscle_groups: ['glutes'] }],
]);

const s = summarize(workouts, templates, { now, weeks: 8, tzOffsetMin: 300 /* US Eastern */ });
const assert = (c: boolean, m: string) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };
assert(s.weeks.length === 8 && s.weeks[7].weekStart === '2026-11-30', `current week starts Mon 2026-11-30 (got ${s.weeks[7].weekStart})`);
assert(s.weeks[7].workouts === 3 && s.weeks[7].hardSets === 7, `this week: 3 workouts, 7 hard sets, warmup excluded (got ${s.weeks[7].workouts}/${s.weeks[7].hardSets})`);
assert(s.weeks[7].volumeKg === Math.round(3 * 97.5 * 5 + 100 * 5 + 100 * 20), `volume ${s.weeks[7].volumeKg}`);
const bench = s.lifts.find(l => l.exerciseTemplateId === 'BENCH')!;
assert(Math.abs(bench.recentE1rm - e1rm(97.5, 5)!) < 0.1, `bench recent e1RM ${bench.recentE1rm}`);
assert(bench.changePct !== null && bench.changePct > 0, `bench trending up ${bench.changePct}%`);
assert(!s.lifts.some(l => l.exerciseTemplateId === 'PULLUP'), 'bodyweight lift excluded from 1RM trends');
const squat = s.lifts.find(l => l.exerciseTemplateId === 'SQUAT')!;
assert(squat.recentE1rm === Math.round(e1rm(100, 5)! * 10) / 10, `20-rep set ignored for squat e1RM (${squat.recentE1rm})`);
const chest = s.muscles.find(m => m.muscle === 'chest')!, tri = s.muscles.find(m => m.muscle === 'triceps')!;
assert(chest.thisWeek === 3 && tri.thisWeek === 1.5, `muscle sets chest=${chest.thisWeek} triceps=${tri.thisWeek}`);
assert(weekStartMs(Date.parse('2026-11-30T03:00:00Z'), 300) === Date.parse('2026-11-23T05:00:00Z'), 'Mon 03:00Z is still Sunday in New York, so it falls in the previous week');

// HevyClient paging + caching against a stubbed fetch
let calls: string[] = [];
const all = [...workouts];
(globalThis as any).fetch = async (url: string, init: any) => {
  calls.push(url);
  if (init.headers['api-key'] !== 'KEY') return new Response('', { status: 401 });
  const u = new URL(url);
  if (u.pathname === '/v1/workouts') {
    const page = Number(u.searchParams.get('page')), size = Number(u.searchParams.get('pageSize'));
    return Response.json({ page, page_count: Math.ceil(all.length / size), workouts: all.slice((page - 1) * size, page * size) });
  }
  const id = u.pathname.split('/').pop()!;
  return templates.has(id) ? Response.json(templates.get(id)) : new Response('', { status: 404 });
};
const client = new HevyClient('KEY');
const since = new Date(now.getTime() - 14 * DAY);
const recent = await client.workoutsSince(since);
assert(recent.length === 6 && calls.length === 1, `fetched 6 workouts in last 14 days with ${calls.length} page request(s)`);
await client.workoutsSince(since);
assert(calls.length === 1, 'second call served from cache');
calls = [];
const t = await client.templatesFor(['BENCH', 'SQUAT', 'BENCH', 'MISSING']);
assert(t.size === 2 && calls.length === 3, `templates fetched once each, 404 tolerated (${calls.length} calls)`);
try { await new HevyClient('BAD').workoutsSince(since); assert(false, 'bad key should throw'); } catch (e: any) { assert(e.status === 401, 'bad key -> 401 HevyError'); }
