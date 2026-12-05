// Shape returned by GET /v1/training/summary (mirrors server/src/training.ts).

export type WeekSummary = {
  weekStart: string;
  workouts: number;
  hardSets: number;
  volumeKg: number;
  minutes: number;
};

export type MuscleSets = { muscle: string; thisWeek: number; avgPrior4: number };

export type LiftTrend = {
  exerciseTemplateId: string;
  title: string;
  sessions: number;
  recentE1rm: number;
  baselineE1rm: number | null;
  changePct: number | null;
  bestSet: { weight_kg: number; reps: number; date: string };
  history: { weekStart: string; e1rm: number }[];
};

export type RecentWorkout = {
  id: string;
  title: string;
  start: string;
  minutes: number;
  exercises: number;
  hardSets: number;
  volumeKg: number;
};

export type TrainingSummary = {
  generatedAt: string;
  weeks: WeekSummary[];
  muscles: MuscleSets[];
  lifts: LiftTrend[];
  recent: RecentWorkout[];
};

export const muscleLabel = (m: string) =>
  m.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
