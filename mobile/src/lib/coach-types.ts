// Shapes returned by the server (mirrors server/src/cardio.ts, garmin.ts, coach.ts).
import type { AiInfo, AiModel } from './api';
import type { Goals, Profile } from './db';
import type { ImportedWorkout } from './hevyCsv';
import type { Units } from './units';

export type Sport = 'running' | 'swimming' | 'cycling' | 'other';

// Mirrors server/src/runs.ts.
export type RunType = 'easy' | 'moderate' | 'tempo' | 'interval' | 'long' | 'unrated';
export type RunSpike = { prevLongestM: number; pct: number };
export type RunInfo = { type: RunType; grey: boolean; spike: RunSpike | null };
export type RunMix = {
  counts: Record<RunType, number>;
  runsPerWeek: number;
  qualityPerWeek: number;
  greyRuns: number;
  latestSpike: (RunSpike & { date: string; name: string | null; distanceM: number }) | null;
};
export type TrainingPaces = {
  vdot: number;
  from: { name: string | null; date: string; distanceM: number; seconds: number };
  easy: [number, number];
  marathon: number;
  threshold: number;
  interval: number;
};

export type SportWeek = { weekStart: string; sessions: number; distanceM: number; minutes: number; load: number };

export type SportStats = {
  sport: Sport;
  weeks: SportWeek[];
  totals4w: { sessions: number; distanceM: number; minutes: number };
  pace: { recent: number | null; baseline: number | null; unit: 'sec_per_km' | 'sec_per_100m' | 'kmh' };
  avgHR: { recent: number | null; baseline: number | null };
  efficiency: { recent: number | null; baseline: number | null } | null;
  longestM4w: number | null;
  swim: { avgSwolfRecent: number | null; avgSwolfBaseline: number | null; strokeRateRecent: number | null; poolLengthM: number | null } | null;
  runCadenceRecent: number | null;
  /** Minutes in heart-rate zones 1-5 over the last 4 weeks. */
  zones4w?: number[] | null;
  runs?: { mix: RunMix; paces: TrainingPaces | null } | null;
};

export type CardioSession = {
  id: number;
  name: string;
  sport: Sport;
  typeKey: string;
  start: string;
  distanceM: number;
  minutes: number;
  pace: number | null;
  avgHR: number | null;
  trainingEffect: number | null;
  load: number | null;
  zones?: number[] | null;
  run?: RunInfo | null;
};

export type CardioSummary = { sports: SportStats[]; recent: CardioSession[]; rampRatio: number | null };

export type Wellness = {
  days: {
    date: string;
    burnedActive: number | null;
    burnedResting: number | null;
    restingHR: number | null;
    steps?: number | null;
    stepGoal?: number | null;
  }[];
  vo2max: { date: string; value: number }[];
  hrv: { date: string; lastNightAvg: number | null; weeklyAvg: number | null; status: string | null }[];
  sleep: { date: string; hours: number; score: number | null }[];
};

export type CoachFocus = 'overall' | 'gym' | 'cardio' | 'diet';
export type CoachStatus = 'on_track' | 'slightly_off' | 'off_track' | 'not_enough_data';
export type CoachArea = 'gym' | 'cardio' | 'diet' | 'recovery';

export type CoachRequest = {
  focus: CoachFocus;
  model: AiModel;
  /** Recent workouts imported from a Hevy export (when Hevy's API isn't connected). */
  gymWorkouts?: ImportedWorkout[];
  units: Units;
  goals: Goals;
  profile: Profile;
  nutrition: {
    days: { date: string; intake: number | null; protein_g: number | null; burned: number | null }[];
    maintenanceFromWeightTrend: number | null;
  };
  weight: { latestKg: number | null; trendKgPerWeek: number | null };
  tzOffset: number;
};

export type CoachReport = {
  headline: string;
  overall_status: CoachStatus;
  goal_progress: { goal: string; status: CoachStatus; detail: string }[];
  sections: { area: CoachArea; status: CoachStatus; summary: string; wins: string[]; concerns: string[] }[];
  actions: { area: CoachArea; action: string; why: string }[];
  plan_adjustments: { area: CoachArea; current: string; suggested: string; reason: string }[];
  data_gaps: string[];
  /** Which model wrote it (missing on reports saved before Gemini). */
  ai?: AiInfo;
};

// Personal records from Garmin (mirrors server/src/records.ts).
export type RecordUnit = 'm' | 'sec_per_km' | 'sec_per_100m' | 'steps' | 'days';
export type PersonalRecord = {
  key: string;
  category: 'running' | 'swimming' | 'cycling' | 'steps';
  label: string;
  value: number;
  unit: RecordUnit;
  better: 'higher' | 'lower';
  date: string;
  detail: string | null;
};
export type RecordsSummary = {
  records: PersonalRecord[];
  totals: { runKm: number; swimKm: number; rideKm: number; runs: number; swims: number; rides: number; stepGoalDays: number };
  stepStreak: { current: number; best: number };
};
