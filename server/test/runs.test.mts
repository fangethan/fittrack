import { classifyRun, pacesFromBestEffort, runMix, runSpike, trainingPaces, vdot } from '../src/runs.ts';
import type { GarminActivity } from '../src/garmin.ts';
const assert = (c: boolean, m: string) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };

const run = (id: number, start: string, km: number, mins: number, zonesMin: number[] | null, extra: Partial<GarminActivity> = {}): GarminActivity => ({
  activityId: id, activityName: `Run ${id}`, startTimeLocal: start, activityType: { typeKey: 'running' }, distance: km * 1000, duration: mins * 60, movingDuration: mins * 60,
  averageSpeed: null, averageHR: null, maxHR: null, calories: null, elevationGain: null, averageRunningCadenceInStepsPerMinute: null,
  averageSwolf: null, averageSwimCadenceInStrokesPerMinute: null, poolLength: null, activeLengths: null, strokes: null,
  aerobicTrainingEffect: null, anaerobicTrainingEffect: null, activityTrainingLoad: null, vO2MaxValue: null,
  ...(zonesMin ? Object.fromEntries(zonesMin.map((m, i) => [`hrTimeInZone_${i + 1}`, m * 60])) : {}), ...extra,
});

// ---- classification ----
assert(classifyRun(run(1, '2026-12-01 07:00:00', 6, 35, [2, 28, 5, 0, 0]), 6000).type === 'easy', 'mostly zone 2 = easy');
const grey = classifyRun(run(2, '2026-12-01 07:00:00', 6, 35, [1, 11, 23, 0, 0]), 6000);
assert(grey.type === 'moderate' && grey.grey, 'mostly zone 3 = grey zone');
assert(classifyRun(run(3, '2026-12-01 07:00:00', 7, 37, [1, 6, 13, 16, 1]), 6000).type === 'tempo', 'a third+ in zones 4-5 = tempo');
assert(classifyRun(run(4, '2026-12-01 07:00:00', 5, 30, [5, 5, 8, 8, 4]), 6000).type === 'interval', '12%+ in zone 5 = intervals');
assert(classifyRun(run(5, '2026-12-01 07:00:00', 6, 35, [10, 20, 5, 0, 0], { activityName: 'Track Tuesday' }), 6000).type === 'interval', 'name says track');
const long = classifyRun(run(6, '2026-12-01 07:00:00', 16, 95, [2, 40, 50, 3, 0]), 6000);
assert(long.type === 'long' && long.grey, 'long run that drifted into zone 3');
assert(classifyRun(run(7, '2026-12-01 07:00:00', 12, 70, [2, 60, 8, 0, 0]), 6000).type === 'long', '2x usual distance and 10 km+ = long');
assert(classifyRun(run(8, '2026-12-01 07:00:00', 5, 30, null), 6000).type === 'unrated', 'no zones = unrated');

// ---- spikes (Frandsen 2025: >10% over the longest in the previous 30 days) ----
const hist = [run(10, '2026-11-01 07:00:00', 14, 80, null), run(11, '2026-11-20 07:00:00', 10, 60, null), run(12, '2026-11-27 07:00:00', 10.5, 62, null)];
const big = run(13, '2026-12-05 07:00:00', 13, 78, null);
const s = runSpike(big, [...hist, big]);
assert(s !== null && s.prevLongestM === 10500 && s.pct === 24, '13 km after a 10.5 km max = +24%');
assert(runSpike(run(14, '2026-12-05 07:00:00', 11.5, 70, null), [...hist]) === null, '+9.5% is not a spike');
assert(runSpike(run(15, '2026-11-02 07:00:00', 20, 120, null), []) === null, 'no history = no spike');

// ---- VDOT (Daniels): 5K in 20:00 ≈ 49.8; VDOT 50 paces: E ~5:07-5:38, M ~4:30, T ~4:15, I ~3:55 /km ----
const v = vdot(5000, 20 * 60);
assert(Math.abs(v - 49.8) < 0.3, `5K in 20:00 gives VDOT ~49.8 (${v.toFixed(1)})`);
const p = trainingPaces(50);
const near = (a: number, b: number) => Math.abs(a - b) <= 4;
assert(near(p.threshold, 255) && near(p.interval, 235) && near(p.marathon, 270), 'threshold, interval and marathon paces match Daniels tables');
assert(near(p.easy[0], 307) && near(p.easy[1], 338), 'easy range matches');
const best = pacesFromBestEffort([run(20, '2026-12-01 07:00:00', 5, 20, null), run(21, '2026-12-02 07:00:00', 10, 55, null), run(22, '2026-12-03 07:00:00', 2, 7, null)]);
assert(best?.from.distanceM === 5000 && Math.abs(best.vdot - 49.8) < 0.3, 'best effort picked, short runs ignored');

// ---- the last 4 weeks ----
const now = Date.UTC(2026, 11, 7, 20);
const weeks = [
  run(30, '2026-11-12 07:00:00', 6, 35, [2, 28, 5, 0, 0]), run(31, '2026-11-14 07:00:00', 6, 35, [1, 11, 23, 0, 0]),
  run(32, '2026-11-19 07:00:00', 7, 37, [1, 6, 13, 16, 1]), run(33, '2026-11-26 07:00:00', 6, 35, [2, 28, 5, 0, 0]),
  run(34, '2026-12-03 07:00:00', 5, 30, [5, 5, 8, 8, 4]), run(35, '2026-12-06 07:00:00', 8, 50, [2, 40, 8, 0, 0]),
  run(36, '2026-10-01 07:00:00', 6, 35, [2, 28, 5, 0, 0]), // outside the 4 weeks
];
const mix = runMix(weeks, now);
assert(mix.counts.easy === 3 && mix.counts.moderate === 1 && mix.counts.tempo === 1 && mix.counts.interval === 1, 'counts by type');
assert(mix.runsPerWeek === 1.5 && mix.qualityPerWeek === 0.5 && mix.greyRuns === 1, 'per week and grey runs');
assert(mix.latestSpike?.date === '2026-12-06' && mix.latestSpike.pct === 14, 'latest spike in the last 2 weeks');
