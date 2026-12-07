import { summarizeRecords } from '../src/records.ts';
import { zoneMinutes } from '../src/cardio.ts';
import type { GarminActivity, GarminDaily } from '../src/garmin.ts';
const assert = (c: boolean, m: string) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };

const act = (id: number, typeKey: string, start: string, distance: number, secs: number, name = `act ${id}`, zones?: number[]): GarminActivity => ({
  activityId: id, activityName: name, startTimeLocal: start, activityType: { typeKey }, distance, duration: secs, movingDuration: secs,
  averageSpeed: null, averageHR: null, maxHR: null, calories: null, elevationGain: null, averageRunningCadenceInStepsPerMinute: null,
  averageSwolf: null, averageSwimCadenceInStrokesPerMinute: null, poolLength: null, activeLengths: null, strokes: null,
  aerobicTrainingEffect: null, anaerobicTrainingEffect: null, activityTrainingLoad: null, vO2MaxValue: null,
  ...(zones ? { hrTimeInZone_1: zones[0], hrTimeInZone_2: zones[1], hrTimeInZone_3: zones[2], hrTimeInZone_4: zones[3], hrTimeInZone_5: zones[4] } : {}),
});

const acts = [
  act(1, 'running', '2026-11-02 07:00:00', 5000, 25 * 60, 'Easy 5k'),          // 5:00 /km
  act(2, 'running', '2026-11-04 07:00:00', 6000, 27 * 60, 'Tempo'),            // 4:30 /km
  act(3, 'treadmill_running', '2026-11-05 07:00:00', 3000, 12 * 60, 'Short'),  // fast, but under 5 km
  act(4, 'running', '2026-11-20 07:00:00', 12000, 60 * 60, 'Long run'),        // 5:00 /km, 10k+
  act(5, 'lap_swimming', '2026-11-06 06:00:00', 1500, 30 * 60, 'Pool'),        // 2:00 /100m
  act(6, 'lap_swimming', '2026-11-08 06:00:00', 300, 4 * 60, 'Sprint'),        // fast but under 400 m
  act(7, 'road_biking', '2026-11-09 09:00:00', 40000, 90 * 60, 'Ride'),
  act(8, 'strength_training', '2026-11-10 18:00:00', 0, 3600, 'Gym'),
];
const day = (date: string, steps: number | null, goal = 10000): GarminDaily => ({ date, burnedActive: null, burnedResting: null, restingHR: null, steps, stepGoal: goal });
const days = [
  day('2026-12-01', 12000), day('2026-12-02', 11000), day('2026-12-03', 15000), day('2026-12-04', 4000),
  day('2026-12-05', 10500), day('2026-12-06', 10100), day('2026-12-07', 3000),
];
const r = summarizeRecords(acts, days, '2026-12-07');
const get = (k: string) => r.records.find((x) => x.key === k);
assert(get('run:longest')?.value === 12000 && get('run:longest')?.detail === 'Long run' && get('run:longest')?.date === '2026-11-20', 'longest run');
assert(get('run:pace5k')?.value === 270 && get('run:pace5k')?.detail === 'Tempo', 'fastest 5k+ pace ignores runs under 5 km (4:30 /km)');
assert(get('run:pace10k')?.value === 300, 'fastest 10k+ pace');
assert(get('run:week')?.value === 14000 && get('run:week')?.date === '2026-11-05', 'biggest running week (Mon 2 Nov week: 5 + 6 + 3 km)');
assert(get('swim:longest')?.value === 1500 && get('swim:pace400')?.value === 120, 'swim: longest, and pace only for 400 m+');
assert(get('ride:longest')?.value === 40000, 'longest ride; strength sessions ignored');
assert(get('steps:day')?.value === 15000 && get('steps:day')?.date === '2026-12-03', 'most steps in a day');
assert(get('steps:streak')?.value === 3 && get('steps:streak')?.date === '2026-12-03', 'longest step-goal streak (1-3 Dec)');
assert(r.stepStreak.current === 2 && r.stepStreak.best === 3, 'current streak counts back from yesterday; today not hit yet');
assert(summarizeRecords(acts, [...days.slice(0, 6), day('2026-12-07', 12000)], '2026-12-07').stepStreak.current === 3, 'today counts once the goal is hit');
assert(r.totals.runKm === 26 && r.totals.runs === 4 && r.totals.swimKm === 1.8 && r.totals.rides === 1 && r.totals.stepGoalDays === 5, 'totals');
assert(summarizeRecords([], [], '2026-12-07').records.length === 0, 'no data -> no records');

// heart-rate zones
assert(JSON.stringify(zoneMinutes([act(9, 'running', '2026-12-01 07:00:00', 5000, 1500, 'z', [60, 600, 840, 0, 0]), act(10, 'running', '2026-12-02 07:00:00', 5000, 1500, 'z2', [0, 0, 60, 300, 120])])) === '[1,10,15,5,2]', 'zone minutes summed across sessions');
assert(zoneMinutes([act(11, 'running', '2026-12-01 07:00:00', 5000, 1500)]) === null, 'no zone data -> null');
