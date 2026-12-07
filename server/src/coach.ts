import { z } from 'zod';

import type { CardioSummary } from './cardio.js';
import { structuredCall } from './ai.js';
import type { Wellness } from './garmin.js';
import { ImportedWorkouts } from './imported.js';
import type { TrainingSummary } from './training.js';

// ---------- What the app sends ----------

export const Goals = z.object({
  body: z.object({
    goal: z.enum(['lose', 'maintain', 'gain']),
    targetDelta: z.number(),
    targetWeightKg: z.number().nullable(),
    targetDate: z.string().nullable(),
  }),
  diet: z.object({ proteinPerKg: z.number(), notes: z.string() }),
  gym: z.object({
    sessionsPerWeek: z.number().nullable(),
    focus: z.enum(['strength', 'hypertrophy', 'general']).nullable(),
    liftTargets: z.array(z.object({ name: z.string(), weightKg: z.number(), reps: z.number() })),
  }),
  cardio: z.object({
    runKmPerWeek: z.number().nullable(),
    swimMPerWeek: z.number().nullable(),
    raceGoal: z.string(),
  }),
  notes: z.string(),
  /** What the user is training for, most important first. */
  training: z.array(z.enum(['endurance', 'speed', 'swim', 'strength', 'muscle', 'fatloss', 'health'])).max(7).default([]),
});
export type Goals = z.infer<typeof Goals>;

export const CoachRequest = z.object({
  focus: z.enum(['overall', 'gym', 'cardio', 'diet']),
  /** 'flash' falls back to Flash-Lite when Flash's free daily quota is used up. */
  model: z.enum(['flash', 'flash-lite']).default('flash'),
  /** Recent workouts imported from a Hevy CSV export, used when Hevy's API isn't connected. */
  gymWorkouts: ImportedWorkouts.optional(),
  units: z.enum(['kg', 'lb']),
  goals: Goals,
  profile: z.object({ age: z.number().nullable(), sex: z.enum(['male', 'female', 'other']).nullable(), heightCm: z.number().nullable() }),
  nutrition: z.object({
    days: z.array(
      z.object({ date: z.string(), intake: z.number().nullable(), protein_g: z.number().nullable(), burned: z.number().nullable() }),
    ),
    maintenanceFromWeightTrend: z.number().nullable(),
  }),
  weight: z.object({ latestKg: z.number().nullable(), trendKgPerWeek: z.number().nullable() }),
  tzOffset: z.number().int(),
});
export type CoachRequest = z.infer<typeof CoachRequest>;

// ---------- What the coach returns ----------

const Status = z.enum(['on_track', 'slightly_off', 'off_track', 'not_enough_data']);
const Area = z.enum(['gym', 'cardio', 'diet', 'recovery']);

export const CoachReport = z.object({
  headline: z.string(),
  overall_status: Status,
  goal_progress: z.array(z.object({ goal: z.string(), status: Status, detail: z.string() })),
  sections: z.array(z.object({ area: Area, status: Status, summary: z.string(), wins: z.array(z.string()), concerns: z.array(z.string()) })),
  actions: z.array(z.object({ area: Area, action: z.string(), why: z.string() })),
  plan_adjustments: z.array(z.object({ area: Area, current: z.string(), suggested: z.string(), reason: z.string() })),
  data_gaps: z.array(z.string()),
});
export type CoachReport = z.infer<typeof CoachReport>;

const statusSchema = { type: 'string', enum: Status.options };
const areaSchema = { type: 'string', enum: Area.options };
const str = { type: 'string' };
const strArr = { type: 'array', items: str };
const obj = (properties: Record<string, unknown>) => ({
  type: 'object',
  additionalProperties: false,
  required: Object.keys(properties),
  properties,
});

const reportSchema = obj({
  headline: str,
  overall_status: statusSchema,
  goal_progress: { type: 'array', items: obj({ goal: str, status: statusSchema, detail: str }) },
  sections: { type: 'array', items: obj({ area: areaSchema, status: statusSchema, summary: str, wins: strArr, concerns: strArr }) },
  actions: { type: 'array', items: obj({ area: areaSchema, action: str, why: str }) },
  plan_adjustments: { type: 'array', items: obj({ area: areaSchema, current: str, suggested: str, reason: str }) },
  data_gaps: strArr,
});

const SYSTEM = `You are a strength, endurance and nutrition coach inside a fitness tracking app. You review one person's
recent data against the goals they set and tell them, plainly, whether they're on track and what to change.
goals.training lists what they're training for, most important first (endurance = run longer, speed = run faster,
swim, strength, muscle, fatloss, health). Lead with what matters for those and judge against them.

How to judge progress (evidence-based rules of thumb; use them, but reason from the actual numbers):
- Fat loss: about 0.5–1% of bodyweight per week is sustainable and keeps muscle. Faster usually costs muscle and adherence.
- Muscle gain: about 0.25–0.5% of bodyweight per week; more than that is mostly fat for anyone past their first year of training.
- Maintenance estimated from weight trend + logged intake is more reliable than watch calories once there are 10+ logged days.
  Watch active-calorie numbers often run high.
- Protein: 1.6–2.2 g per kg bodyweight per day for anyone lifting; aim for the upper end when in a deficit.
- Hypertrophy: roughly 10–20 hard sets per muscle group per week, with progressive overload (more weight or reps over weeks).
  Strength: estimated 1RM on main lifts should trend up over 4–8 weeks; flat or falling for 4+ weeks while recovered suggests a
  programming change (e.g. change rep range, add a set, deload). In a calorie deficit, holding strength is a good result.
- Running: most running should feel conversational. 80/20 (easy/hard) emerges at 6+ runs a week; at 3–4 runs a week one key
  session is already 25–33% of runs, which is fine; don't dilute the key session to chase a ratio. 1–2 quality sessions
  (tempo/threshold or intervals) a week suit most runners. cardio running.runs.mix classifies each run: "moderate" = the
  grey zone (mostly zone 3), the common mistake of easy runs drifting too hard; name it and tell them to slow easy runs down.
  runs.mix.latestSpike = a single run >10% longer than their longest in the previous 30 days, linked to higher overuse-injury
  risk (Frandsen 2025, ~5,200 Garmin runners); flag it and suggest building long runs ~10% at a time. runs.paces are training
  paces from their best recent effort (Daniels VDOT); use them for concrete session paces, noting training efforts
  underestimate fitness. An acute:chronic ratio above ~1.3 means a sharp load spike. Rising efficiency (meters/min per
  heartbeat) means better aerobic fitness. Taper 2–3 weeks before a marathon: cut volume, keep some intensity.
  Fuelling: no fuel needed under ~45 min; 30–60 g carbs/hour on 1–2.5 h runs, up to ~90 g/hour beyond (practise in training);
  carbs before hard sessions; carbs + protein after long or hard ones. 1–2 strength sessions a week (split squats, RDLs,
  calf and tibialis raises, step-ups, side planks) improve running economy and injury resilience; reduce before races.
- Swimming: track pace per 100m and SWOLF (lower is more efficient; only compare within the same stroke and pool length).
- Recovery: 7–9 hours of sleep. A resting heart rate that climbs several bpm above normal, or HRV below baseline for several days,
  suggests fatigue, illness or under-eating; recommend easing off rather than pushing through.

How to coach:
- Be specific and use their numbers ("you averaged 1,850 kcal and lost 0.6 kg/week, which is 0.75% of bodyweight; right on target").
- If a goal is unrealistic for the timeline, say so and propose an achievable version in plan_adjustments
  (e.g. move the date, lower the target, change weekly volume). Adjustments should be concrete enough to act on this week.
- actions: 3–6 concrete things to do in the next 7 days, highest impact first.
- Praise real wins briefly; don't pad.
- If data for an area is missing or too thin to judge, use status not_enough_data and say what to log in data_gaps. Never invent numbers.
- Only include sections relevant to the requested focus (always include recovery if there's sleep/HRV/resting HR data and focus is overall).
- Use the person's preferred units (kg or lb) in all text. Paces: min/km for running, min/100m for swimming.
- You're not a doctor. If something looks medically concerning (very low intake, rapid weight loss, chest pain mentioned in notes),
  tell them to talk to a professional.
- Write in second person, short sentences, no markdown.`;

export async function coach(req: CoachRequest, data: { training: TrainingSummary | null; cardio: CardioSummary | null; wellness: Wellness | null }) {
  const payload = {
    today: new Date(Date.now() - req.tzOffset * 60_000).toISOString().slice(0, 10),
    focus: req.focus,
    preferred_units: req.units,
    goals: req.goals,
    profile: req.profile,
    nutrition: req.nutrition,
    weight: req.weight,
    gym_from_hevy: data.training ?? 'not connected',
    cardio_from_garmin: data.cardio ?? 'not connected',
    recovery_from_garmin: data.wellness
      ? {
          resting_hr_by_day: data.wellness.days.map((d) => ({ date: d.date, rhr: d.restingHR })),
          hrv: data.wellness.hrv,
          sleep: data.wellness.sleep,
          vo2max: data.wellness.vo2max,
        }
      : 'not connected',
    notes_on_units: 'All weights in the data are kg, distances meters, running pace sec/km, swim pace sec/100m, cycling pace km/h.',
  };
  const out = await structuredCall({
    system: SYSTEM,
    schema: reportSchema,
    effort: 'high',
    prefer: req.model,
    input: [{ type: 'text', text: `Here is my data. Coach me with focus: ${req.focus}.\n\n${JSON.stringify(payload)}` }],
  });
  return { ...CoachReport.parse(out.data), ai: { model: out.model, fellBack: out.fellBack, fallbackReason: out.fallbackReason, flashBackAt: out.flashBackAt } };
}
