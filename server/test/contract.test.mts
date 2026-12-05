import { DEFAULT_SETTINGS } from '../../mobile/src/lib/db.ts';
import { CoachRequest, CoachReport } from '../src/coach.ts';
const s = structuredClone(DEFAULT_SETTINGS);
s.goals.gym.liftTargets.push({ name: 'Bench Press', weightKg: 100, reps: 1 }); s.goals.gym.focus = 'strength';
const req = { focus: 'overall', units: 'lb', goals: s.goals, profile: { age: 30, sex: null, heightCm: null },
  nutrition: { days: [{ date: '2026-12-04', intake: 2100, protein_g: 150, burned: null }], maintenanceFromWeightTrend: null },
  weight: { latestKg: 82, trendKgPerWeek: -0.4 }, tzOffset: 300 };
const r = CoachRequest.safeParse(req);
console.log(r.success ? 'ok   app coach request passes server validation' : 'FAIL ' + JSON.stringify(r.error.issues));
// The report shape the app renders must match what the server returns
const sample = { headline: 'x', overall_status: 'on_track', goal_progress: [], sections: [{ area: 'gym', status: 'on_track', summary: 's', wins: [], concerns: [] }], actions: [], plan_adjustments: [], data_gaps: [] };
console.log(CoachReport.safeParse(sample).success ? 'ok   report schema round-trips' : 'FAIL report');
