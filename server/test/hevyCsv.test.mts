import { exerciseId, HevyCsvError, parseCsv, parseHevyCsv, parseHevyDate } from '../../mobile/src/lib/hevyCsv.ts';
import { guessMuscles } from '../src/muscles.ts';
import { summarizeImported } from '../src/imported.ts';
const assert = (c: boolean, m: string) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };

// Hevy "Export Workouts" layout: one row per set. Data from a real workout (Dec 6) plus an older one.
const H = '"title","start_time","end_time","description","exercise_title","superset_id","exercise_notes","set_index","set_type","weight_kg","reps","distance_km","duration_seconds","rpe"';
const row = (title: string, start: string, end: string, ex: string, i: number, type: string, kg: string, reps: string, notes = '') =>
  `"${title}","${start}","${end}","","${ex}","","${notes}",${i},"${type}",${kg},${reps},,,`;
const S = '6 Dec 2026, 06:10', E = '6 Dec 2026, 06:54';
const csv = [
  H,
  row('Morning workout ☀️', S, E, 'Hip Abduction (Machine)', 0, 'normal', '45', '10'),
  row('Morning workout ☀️', S, E, 'Hip Abduction (Machine)', 1, 'normal', '45', '10'),
  row('Morning workout ☀️', S, E, 'Hip Abduction (Machine)', 2, 'normal', '50', '5'),
  row('Morning workout ☀️', S, E, 'Lying Leg Curl (Machine)', 0, 'normal', '10', '4', 'Right leg only'),
  row('Morning workout ☀️', S, E, 'Lying Leg Curl (Machine)', 1, 'normal', '10', '6', 'Right leg only'),
  row('Morning workout ☀️', S, E, 'Single Leg Extensions', 0, 'warmup', '40', '10'),
  row('Morning workout ☀️', S, E, 'Single Leg Extensions', 1, 'normal', '54', '10'),
  row('Morning workout ☀️', S, E, 'Single Leg Extensions', 2, 'normal', '56.5', '10'),
  row('Morning workout ☀️', S, E, 'Single Leg Extensions', 3, 'normal', '59', '10'),
  row('Morning workout ☀️', S, E, 'Seated Calf Raise', 0, 'normal', '20', '10'),
  row('Morning workout ☀️', S, E, 'Crunch (Machine)', 0, 'normal', '35', '8'),
  row('Morning workout ☀️', S, E, 'Pull Up', 0, 'normal', '', '10'),
  row('Morning workout ☀️', S, E, 'Pull Up', 1, 'normal', '', '7'),
  row('Push, with "comma" title', '28 Nov 2026, 18:00', '28 Nov 2026, 19:05', 'Bench Press (Barbell)', 0, 'normal', '80', '5'),
  row('Push, with "comma" title', '28 Nov 2026, 18:00', '28 Nov 2026, 19:05', 'Bench Press (Barbell)', 1, 'failure', '80', '4'),
  '', // trailing blank line
].join('\r\n').replace('Push, with "comma" title', 'Push, with ""comma"" title').replace('Push, with "comma" title', 'Push, with ""comma"" title');

const out = parseHevyCsv(csv);
assert(out.workouts.length === 2 && out.units === 'kg' && out.sets === 15 && out.skippedRows === 0, '2 workouts, 15 sets, kg, nothing skipped');
const [push, morning] = out.workouts;
assert(push.title === 'Push, with "comma" title', 'quoted title with comma and "" escapes');
assert(morning.title === 'Morning workout ☀️' && morning.exercises.length === 6, 'emoji title, 6 exercises in order');
const st = new Date(morning.start_time), en = new Date(morning.end_time);
assert(st.getFullYear() === 2026 && st.getMonth() === 11 && st.getDate() === 6 && st.getHours() === 6 && st.getMinutes() === 10, 'start time read as local 6 Dec 2026 06:10');
assert((en.getTime() - st.getTime()) / 60000 === 44, 'duration 44 min');
const legExt = morning.exercises[2];
assert(legExt.title === 'Single Leg Extensions' && legExt.sets.length === 4 && legExt.sets[0].type === 'warmup' && legExt.sets[2].weight_kg === 56.5, 'sets, warm-up type and decimal weights kept');
const pull = morning.exercises[5];
assert(pull.sets[0].weight_kg === null && pull.sets[0].reps === 10, 'bodyweight Pull Up: no weight, reps kept');
assert(push.exercises[0].sets[1].type === 'failure', 'failure set type kept');
assert(morning.id !== push.id && morning.id === parseHevyCsv(csv).workouts[1].id, 'workout ids are stable across imports (for de-duplication)');

// lb export
const lbCsv = H.replace('weight_kg', 'weight_lbs').replace('distance_km', 'distance_miles') + '\n' + row('Legs', '1 Dec 2026, 07:00', '1 Dec 2026, 08:00', 'Squat (Barbell)', 0, 'normal', '225', '5');
const lb = parseHevyCsv(lbCsv);
assert(lb.units === 'lb' && Math.abs(lb.workouts[0].exercises[0].sets[0].weight_kg! - 102.06) < 0.01, 'lb export converted to kg (225 lb = 102.06 kg)');

// dates
const d1 = parseHevyDate('Dec 6, 2026, 5:07 PM')!;
assert(d1.getHours() === 17 && d1.getMinutes() === 7 && d1.getDate() === 6, 'US-style date with PM');
const d2 = parseHevyDate('2026-12-06 17:00:00')!;
assert(d2.getHours() === 17, 'ISO without timezone = local time');
assert(parseHevyDate('2026-12-06T17:00:00Z')!.toISOString() === '2026-12-06T17:00:00.000Z', 'ISO with Z kept as UTC');
assert(parseHevyDate('12 Dec 2026, 12:30 am')!.getHours() === 0, '12:30 am = 00:30');
assert(parseHevyDate('not a date') === null, 'junk date -> null');

// bad files
let e: unknown = null; try { parseHevyCsv('name,calories\nApple,95'); } catch (x) { e = x; }
assert(e instanceof HevyCsvError && /doesn't look like a Hevy/.test((e as Error).message), 'non-Hevy CSV: clear error');
e = null; try { parseHevyCsv(''); } catch (x) { e = x; }
assert(e instanceof HevyCsvError, 'empty file: clear error');
assert(parseCsv('a,"b\nc",d\n1,2,3').length === 2, 'newline inside quotes stays in one field');

// muscles
const m = (t: string) => guessMuscles(t).primary;
assert(m('Hip Abduction (Machine)') === 'abductors' && m('Lying Leg Curl (Machine)') === 'hamstrings' && m('Single Leg Extensions') === 'quadriceps', 'leg machines: abductors / hamstrings / quads');
assert(m('Seated Calf Raise') === 'calves' && m('Crunch (Machine)') === 'abdominals' && m('Pull Up') === 'lats', 'calf raise / crunch / pull up');
assert(m('Bench Press (Barbell)') === 'chest' && m('Incline Bench Press (Dumbbell)') === 'chest' && m('Lateral Raise (Dumbbell)') === 'shoulders', 'bench / incline / lateral raise');
assert(m('Bicep Curl (Dumbbell)') === 'biceps' && m('Triceps Kickback (Cable)') === 'triceps' && m('Glute Kickback (Machine)') === 'glutes', 'curl vs leg curl, triceps vs glute kickback');
assert(m('Romanian Deadlift (Barbell)') === 'hamstrings' && m('Deadlift (Barbell)') === 'glutes' && m('Seated Cable Row - V Grip (Cable)') === 'upper_back', 'RDL / deadlift / row');
assert(m('crossover hops') === 'quadriceps' && m('Box Jump') === 'quadriceps' && m('forward hops') === 'quadriceps', 'jumps and hops are legs, not chest crossovers');
assert(m('Seated Wrist Extension (Barbell)') === 'forearms' && m('Cable Core Pallof Press') === 'abdominals' && m('Cable Twist (Down to up)') === 'abdominals', 'wrist extension / pallof press / cable twist');
assert(m('Treadmill') === 'cardio' && m('Some Custom Thing') === 'other', 'cardio and unknown');
assert(exerciseId(' Pull  Up ') === exerciseId('pull up'), 'exercise id ignores case and spacing');

// imported workouts feed the same gym stats as the Hevy API
const now = new Date(2026, 11, 7, 12);
// add a second bench session so bench has a trend (a lift needs 2+ sessions)
const extra = parseHevyCsv(H + '\n' + row('Push 2', '2 Dec 2026, 18:00', '2 Dec 2026, 19:00', 'Bench Press (Barbell)', 0, 'normal', '82.5', '5')).workouts;
const sum = summarizeImported([...out.workouts, ...extra], { now, weeks: 4, tzOffsetMin: now.getTimezoneOffset() });
const lastWeek = (name: string) => sum.muscles.find((x) => x.muscle === name);
assert(!!lastWeek('quadriceps') && !!lastWeek('chest') && !!lastWeek('lats'), 'muscle sets computed for quads, chest, lats');
assert(sum.lifts.some((l) => /Bench Press/.test(l.title)) && !sum.lifts.some((l) => l.title === 'Pull Up'), 'bench is a tracked lift; bodyweight pull up is not');
assert(sum.recent.length === 3 && sum.recent[0].title === 'Morning workout ☀️' && sum.recent[2].title.startsWith('Push, with'), 'recent workouts listed newest first');

// cardio logged in Hevy is left to Garmin
const runOnly = parseHevyCsv(H + '\n' + `"Intervals","5 Dec 2026, 17:00","5 Dec 2026, 18:00","","Running","","",0,"normal",,,8.83,2940,`).workouts;
const withRun = summarizeImported([...out.workouts, ...extra, ...runOnly], { now, weeks: 4, tzOffsetMin: now.getTimezoneOffset() });
assert(withRun.recent.length === 3 && !withRun.recent.some((w) => w.title === 'Intervals'), 'a run-only Hevy workout is not counted as a gym session');
assert(JSON.stringify(withRun.weeks) === JSON.stringify(sum.weeks), 'runs add no hard sets or minutes to gym weeks');
