import { sessionsOn } from '../src/day.ts';
import type { GarminActivity } from '../src/garmin.ts';
import { buildDay, setSummary, gymTotals, type DaySession } from '../../mobile/src/lib/day.ts';
import type { ImportedWorkout } from '../../mobile/src/lib/hevyCsv.ts';
const assert = (c: boolean, m: string) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };

const act = (id: number, typeKey: string, start: string, distance: number, secs: number, extra: Partial<GarminActivity> = {}): GarminActivity => ({
  activityId: id, activityName: `act ${id}`, startTimeLocal: start, activityType: { typeKey }, distance, duration: secs, movingDuration: secs,
  averageSpeed: null, averageHR: null, maxHR: null, calories: null, elevationGain: null, averageRunningCadenceInStepsPerMinute: null,
  averageSwolf: null, averageSwimCadenceInStrokesPerMinute: null, poolLength: null, activeLengths: null, strokes: null,
  aerobicTrainingEffect: null, anaerobicTrainingEffect: null, activityTrainingLoad: null, vO2MaxValue: null, ...extra,
});

// ---- server: sessionsOn ----
const acts = [
  act(1, 'running', '2026-12-07 17:28:00', 6000, 30 * 60, { averageHR: 139.4, maxHR: 165, calories: 410, hrTimeInZone_2: 600, hrTimeInZone_3: 1200 }),
  act(2, 'lap_swimming', '2026-12-07 06:30:00', 2000, 40 * 60),
  act(3, 'strength_training', '2026-12-07 12:05:00', 0, 3600, { averageHR: 110 }),
  act(4, 'running', '2026-12-06 07:00:00', 5000, 1500),
];
const s = sessionsOn(acts, '2026-12-07');
assert(s.length === 3, 'only activities on that day');
assert(s[0].sport === 'swimming' && s[2].sport === 'running', 'sorted earliest first');
assert(s[2].pace === 300, 'running pace is sec/km (5:00)');
assert(s[0].pace === 120, 'swim pace is sec/100m (2:00)');
assert(s[2].avgHR === 139 && s[2].maxHR === 165 && s[2].calories === 410, 'heart rate and calories carried over');
assert(JSON.stringify(s[2].zones) === JSON.stringify([0, 10, 20, 0, 0]), 'zone minutes');
assert(s[1].sport === 'strength' && s[1].pace === null, 'strength has no pace');

// ---- mobile: buildDay merges a gym workout with the watch's strength recording ----
const local = (h: number, m: number) => new Date(2026, 11, 7, h, m).toISOString();
const set = (w: number | null, r: number | null, type: 'normal' | 'warmup' = 'normal', dur: number | null = null) =>
  ({ index: 0, type, weight_kg: w, reps: r, distance_meters: null, duration_seconds: dur, rpe: null });
const gym: ImportedWorkout = {
  id: 'w1', title: 'Push', start_time: local(12, 0), end_time: local(13, 10), exercises: [
    { index: 0, title: 'Bench Press', exercise_template_id: 'b', superset_id: null, sets: [set(40, 10, 'warmup'), set(80, 8), set(80, 8), set(80, 8)] },
    { index: 1, title: 'Incline DB', exercise_template_id: 'i', superset_id: null, sets: [set(30, 10), set(32.5, 8), set(35, 6)] },
    { index: 2, title: 'Dips', exercise_template_id: 'd', superset_id: null, sets: [set(null, 15), set(null, 12)] },
    { index: 3, title: 'Plank', exercise_template_id: 'p', superset_id: null, sets: [set(null, null, 'normal', 60), set(null, null, 'normal', 60)] },
  ],
};
const entries = buildDay(s as DaySession[], [gym]);
assert(entries.length === 3, 'gym + watch strength merged into one entry');
assert(entries[1].kind === 'gym' && entries[1].watch?.id === 3, 'gym entry has the watch recording');
assert(entries[0].kind === 'cardio' && entries[2].kind === 'cardio', 'cardio entries kept, in time order');
const far = buildDay([{ ...(s[1] as DaySession), start: '2026-12-07 18:00:00' }], [gym]);
assert(far.length === 2 && far.some((e) => e.kind === 'gym' && e.watch === null), 'no match more than 30 min away');

assert(setSummary(gym.exercises[0], 'kg') === '3 × 8 @ 80 kg', 'same sets summarised, warm-ups skipped');
assert(setSummary(gym.exercises[1], 'kg') === '30×10 · 32.5×8 · 35×6 kg', 'different sets listed');
assert(setSummary(gym.exercises[2], 'kg') === '2 sets · 15, 12 reps', 'bodyweight reps');
assert(setSummary(gym.exercises[3], 'kg') === '2 × 1:00', 'timed sets');
const tot = gymTotals(gym);
assert(tot.minutes === 70 && tot.sets === 10 && tot.volumeKg === 3*640 + 300 + 260 + 210, 'gym totals');
