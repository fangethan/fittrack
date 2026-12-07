import { activeFocus, focusMetrics, preferredTraining, type FocusInput } from '../../mobile/src/lib/focus.ts';
import { DEFAULT_SETTINGS } from '../../mobile/src/lib/db.ts';
import type { SportStats } from '../../mobile/src/lib/coach-types.ts';
const assert = (c: boolean, m: string) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };

const goals = structuredClone(DEFAULT_SETTINGS.goals);
assert(activeFocus(goals).inferred && activeFocus(goals).ids[0] === 'fatloss', 'lose fat body goal infers fat loss');
goals.body.goal = 'gain';
assert(activeFocus(goals).ids[0] === 'muscle', 'gain infers muscle');
goals.training = ['speed', 'muscle'];
assert(!activeFocus(goals).inferred && activeFocus(goals).ids.join() === 'speed,muscle', 'picked focuses win, in order');
assert(preferredTraining(['speed']).tab === 'cardio' && preferredTraining(['speed']).sport === 'running', 'speed opens cardio, running first');
assert(preferredTraining(['strength', 'swim']).tab === 'gym' && preferredTraining(['strength', 'swim']).sport === 'swimming', 'strength first opens gym');

const run = (over: Partial<SportStats>): SportStats => ({
  sport: 'running', weeks: [], totals4w: { sessions: 12, distanceM: 120_000, minutes: 700 },
  pace: { recent: 330, baseline: 345, unit: 'sec_per_km' }, avgHR: { recent: 150, baseline: 152 },
  efficiency: { recent: 1.2, baseline: 1.1 }, longestM4w: 18_000, swim: null, runCadenceRecent: 168, zones4w: [10, 400, 200, 60, 30], ...over,
});
const base = (over: Partial<FocusInput> = {}): FocusInput => ({
  goals: { ...goals, cardio: { ...goals.cardio, runKmPerWeek: 40 } }, units: 'kg', days: [], latestWeightKg: 80, trendKgPerWeek: null,
  maintenance: null, wellness: null, cardio: { sports: [run({})], recent: [], rampRatio: 1.1 }, gym: null, records: [], measurements: [], ...over,
});
const by = (ms: { label: string }[], l: string) => ms.find((m) => m.label === l) as any;

const e = focusMetrics('endurance', base());
assert(by(e, 'Running per week').value === '30 km' && by(e, 'Running per week').status === 'warn', '30 km/wk under a 40 km goal is flagged');
assert(by(e, 'Easy running') === undefined, 'no easy % target under 5 runs a week (80/20 only at high frequency)');
assert(by(e, 'Training load').status === 'good', 'ramp 1.1 is fine');
assert(by(e, 'Aerobic efficiency').status === 'good', 'efficiency up is good');

const s = focusMetrics('speed', base({ wellness: { days: [], hrv: [], sleep: [], vo2max: [{ date: 'a', value: 52 }, { date: 'b', value: 54 }] } }));
assert(by(s, 'Average pace').status === 'good' && /faster/.test(by(s, 'Average pace').note), 'pace getting faster is good');
assert(by(s, 'Quality sessions per week').value === '—', 'quality sessions need the run analysis');
assert(by(s, 'VO₂ max').value === '54' && by(s, 'VO₂ max').status === 'good', 'VO2 max trend');
assert(by(s, 'Best 5K+ pace').value === '—', 'no record yet shows a dash');

const days = Array.from({ length: 7 }, (_, i) => ({ date: `2026-12-0${i + 1}`, intake: 2000, burned: 2600, protein_g: 150 }));
const f = focusMetrics('fatloss', base({ days, maintenance: 2500, trendKgPerWeek: -0.6, measurements: [
  { date: '2026-11-01', body_fat: null, waist_cm: 90, chest_cm: null, hips_cm: null, arm_cm: null, thigh_cm: null, neck_cm: null },
  { date: '2026-12-01', body_fat: null, waist_cm: 88, chest_cm: null, hips_cm: null, arm_cm: null, thigh_cm: null, neck_cm: null },
] }));
assert(by(f, 'Weight change per week').value === '-0.75%' && by(f, 'Weight change per week').status === 'good', 'fat-loss rate in range');
assert(by(f, 'Daily deficit').value === '500 kcal' && by(f, 'Daily deficit').status === 'good', 'deficit vs maintenance');
assert(by(f, 'Protein per day').status === 'good', '150 g vs 144 g target');
assert(by(f, 'Waist').value === '-2.0 cm' && by(f, 'Waist').status === 'good', 'waist shrinking');

const gym = {
  generatedAt: '', recent: [],
  weeks: [5, 3, 3, 4, 3, 1].map((w, i) => ({ weekStart: `w${i}`, workouts: w, hardSets: 0, volumeKg: 0, minutes: 0 })),
  muscles: [{ muscle: 'chest', thisWeek: 4, avgPrior4: 12 }, { muscle: 'quadriceps', thisWeek: 0, avgPrior4: 6 }, { muscle: 'lats', thisWeek: 3, avgPrior4: 11 }],
  lifts: [
    { exerciseTemplateId: 'b', title: 'Bench Press (Barbell)', sessions: 6, recentE1rm: 95, baselineE1rm: 90, changePct: 5.6, bestSet: { weight_kg: 85, reps: 4, date: '' }, history: [] },
    { exerciseTemplateId: 's', title: 'Squat (Barbell)', sessions: 6, recentE1rm: 120, baselineE1rm: 121, changePct: -0.8, bestSet: { weight_kg: 100, reps: 6, date: '' }, history: [] },
  ],
};
const m = focusMetrics('muscle', base({ gym, days, trendKgPerWeek: 0.3 }));
assert(by(m, 'Muscles at 10+ sets a week').value === '2 of 3' && /Quadriceps 6/.test(by(m, 'Muscles at 10+ sets a week').note), 'sets per muscle, lowest named');
assert(by(m, 'Gym sessions per week').value === '3.3', 'sessions from the last 4 full weeks');
const st = focusMetrics('strength', base({ gym, goals: { ...goals, gym: { ...goals.gym, liftTargets: [{ name: 'bench press', weightKg: 100, reps: 1 }] } } }));
assert(by(st, 'Bench Press (Barbell)').value === '95 kg' && by(st, 'Bench Press (Barbell)').target === '100 kg', 'lift target matched by name');
assert(by(st, 'Lifts getting stronger').value === '1 of 2', 'lifts trending up');

const h = focusMetrics('health', base({ wellness: { days: [70, 60, 58, 59, 61, 60, 59, 58].map((r, i) => ({ date: `d${i}`, burnedActive: null, burnedResting: null, restingHR: r, steps: 9000, stepGoal: 10000 })), hrv: [], vo2max: [], sleep: [{ date: 'a', hours: 6.5, score: null }] } }));
assert(by(h, 'Cardio minutes per week').value === '175' && by(h, 'Cardio minutes per week').status === 'good', 'cardio minutes vs 150');
assert(by(h, 'Steps per day').status === 'good', '9,000 is within 90% of 10,000');
assert(by(h, 'Sleep').status === 'warn', 'short sleep flagged');

// ---- running analysis ----
const withMix = base({ cardio: { sports: [run({ runs: { mix: { counts: { easy: 6, moderate: 3, tempo: 1, interval: 2, long: 2, unrated: 0 }, runsPerWeek: 6.5, qualityPerWeek: 0.8, greyRuns: 3, latestSpike: { prevLongestM: 12000, pct: 20, date: '2026-12-05', name: 'Long', distanceM: 14400 } }, paces: { vdot: 45, from: { name: 'x', date: '2026-12-01', distanceM: 5000, seconds: 1320 }, easy: [330, 365], marathon: 290, threshold: 275, interval: 255 } } })], recent: [], rampRatio: 1.1 } });
const e2 = focusMetrics('endurance', withMix);
assert(by(e2, 'Easy running').target === '75–80%', 'easy % target shown at 5+ runs a week');
assert(by(e2, 'Grey-zone runs').value === '3 of 14' && by(e2, 'Grey-zone runs').status === 'neutral', 'grey-zone runs counted');
assert(by(e2, 'Long-run jump').value === '+20%' && by(e2, 'Long-run jump').status === 'warn', 'long-run spike flagged');
const s2 = focusMetrics('speed', withMix);
assert(by(s2, 'Quality sessions per week').value === '0.8' && by(s2, 'Quality sessions per week').status === 'good', 'quality sessions 1-2');
assert(by(s2, 'Tempo pace').value === '4:35 /km', 'tempo pace from VDOT');
