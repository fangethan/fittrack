import { parseHevyText, parseSetValues } from '../../mobile/src/lib/hevyText.ts';
const assert = (c: boolean, m: string) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };

// Hevy phone: Share -> Workout Text -> Copy (as in the user's screenshot; iOS puts U+202F before PM)
const phone = `Evening workout 🏋️
Wednesday, Dec 9, 2026 at 8:15 PM

Single Leg Extensions
Set 1: 56.5 kg x 8
Set 2: 56.5 kg x 10
Set 3: 61 kg x 10

Seated Leg Curl (Machine)
"Single leg"
Set 1: 19 kg x 10
Set 2: 19 kg x 10

Seated Calf Raise
Warm-up Set: 20 kg x 15
Set 1: 40 kg x 12
Drop Set: 30 kg x 10

Pull Up
Set 1: 10 reps
Set 2: +10 kg x 6

Plank
Set 1: 1:30

Treadmill
Set 1: 1.2 km - 8:00

@hevyapp
https://hevy.com/workout/b3aAzjPwAVv`;
const p = parseHevyText(phone);
const w = p.workout;
assert(w.title === 'Evening workout', `title without the emoji ("${w.title}")`);
const d = new Date(w.start_time);
assert(p.dateFound && d.getFullYear() === 2026 && d.getMonth() === 11 && d.getDate() === 9 && d.getHours() === 20 && d.getMinutes() === 15, 'date and time read in local time (8:15 PM)');
assert(w.exercises.map((e) => e.title).join('|') === 'Single Leg Extensions|Seated Leg Curl (Machine)|Seated Calf Raise|Pull Up|Plank|Treadmill', 'exercises in order; note, @hevyapp and link skipped');
assert(p.sets === 12, `12 sets (got ${p.sets})`);
const ext = w.exercises[0].sets;
assert(ext[0].weight_kg === 56.5 && ext[0].reps === 8 && ext[2].weight_kg === 61 && ext[2].reps === 10, 'weights and reps');
const calf = w.exercises[2].sets;
assert(calf[0].type === 'warmup' && calf[1].type === 'normal' && calf[2].type === 'dropset', 'warm-up, normal and drop sets');
const pull = w.exercises[3].sets;
assert(pull[0].reps === 10 && pull[0].weight_kg === null && pull[1].weight_kg === 10 && pull[1].reps === 6, 'bodyweight reps and weighted (+10 kg)');
assert(w.exercises[4].sets[0].duration_seconds === 90, 'timed set 1:30 = 90 s');
assert(w.exercises[5].sets[0].distance_meters === 1200 && w.exercises[5].sets[0].duration_seconds === 480, 'distance and time');
assert(w.exercises[0].exercise_template_id === 'csv:single leg extensions', 'same exercise ids as the CSV import, so history lines up');
assert(w.id === `${w.start_time}|Evening workout`, 'same workout id scheme as the CSV import');

// hevy.com shared workout page, selected and copied
const web = `Morning workout ☀️
11 hours ago
Duration 44m · Volume 4,185 kg
Hip Abduction (Machine)
SETS
45kg x 10 reps
45kg x 10 reps
50kg x 5 reps
Best Volume
Single Leg Extensions
54kg x 10 reps · 56.5kg x 10 reps · 59kg x 10 reps
"Right leg only"
Pull Up
10 reps
7 reps`;
const fallback = new Date(2026, 11, 10, 7, 0);
const q = parseHevyText(web, fallback);
assert(!q.dateFound && q.workout.start_time === fallback.toISOString(), 'no date on the web page: uses the fallback and says so');
assert(new Date(q.workout.end_time).getTime() - fallback.getTime() === 44 * 60_000, 'duration sets the end time');
assert(q.workout.exercises.map((e) => `${e.title}:${e.sets.length}`).join('|') === 'Hip Abduction (Machine):3|Single Leg Extensions:3|Pull Up:2', 'web layout: labels skipped, sets on one line split');
assert(q.workout.exercises[1].sets[1].weight_kg === 56.5, 'decimal weights');

// lb exports, and exercise names that start with numbers
const lb = parseHevyText(`Push day\nDec 1, 2026, 6:00 PM\n21s Bicep Curl\nSet 1: 50 lbs x 21`);
assert(lb.workout.exercises[0].title === '21s Bicep Curl' && Math.abs((lb.workout.exercises[0].sets[0].weight_kg ?? 0) - 22.68) < 0.01, '"21s Bicep Curl" stays a name; lb converted to kg');

assert(parseSetValues('nothing here') === null, 'a line with no numbers is not a set');
let err = '';
try { parseHevyText('Just a title\nSome words'); } catch (e) { err = (e as Error).message; }
assert(/Couldn't find any sets/.test(err), 'text without sets: a helpful error');
