import type { Goal } from './db';

/** ~7700 kcal per kg of body-weight change (common approximation). */
const KCAL_PER_KG = 7700;

export type DayEnergy = {
  date: string; // YYYY-MM-DD local
  intake: number | null; // null = nothing logged that day
  burned: number | null; // resting + active from Garmin (via Health), null = no data
};

/** `bodyFat` (%) comes from a smart scale via Garmin, when it measured it. */
export type WeightPoint = { date: Date; kg: number; bodyFat?: number | null };

export const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
export const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
export const dayKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Least-squares slope of weight over time, in kg/day. Smooths out daily water-weight noise. */
export function weightTrendKgPerDay(points: WeightPoint[]): number | null {
  if (points.length < 2) return null;
  const t0 = points[0].date.getTime();
  const xs = points.map((p) => (p.date.getTime() - t0) / 86_400_000);
  const ys = points.map((p) => p.kg);
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (xs[i] - mx) * (ys[i] - my);
    den += (xs[i] - mx) ** 2;
  }
  return den === 0 ? null : num / den;
}

export type AdaptiveTdee = {
  tdee: number;
  avgIntake: number;
  trendKgPerWeek: number;
  daysUsed: number;
};

/**
 * Estimates what you *actually* burn from what you ate and how your weight moved.
 * If you averaged 2200 kcal and lost 0.25 kg/week, you burn ~2200 + 0.25*7700/7 ≈ 2475.
 * Self-corrects for both watch over-estimation and portion under-logging.
 */
export function adaptiveTdee(days: DayEnergy[], weights: WeightPoint[], minLoggedDays = 10): AdaptiveTdee | null {
  const logged = days.filter((d) => d.intake !== null && d.intake > 0);
  if (logged.length < minLoggedDays || weights.length < 4) return null;
  const slope = weightTrendKgPerDay(weights);
  if (slope === null) return null;
  const avgIntake = logged.reduce((a, d) => a + (d.intake ?? 0), 0) / logged.length;
  return {
    tdee: Math.round(avgIntake - slope * KCAL_PER_KG),
    avgIntake: Math.round(avgIntake),
    trendKgPerWeek: slope * 7,
    daysUsed: logged.length,
  };
}

export type Status = 'deficit' | 'surplus' | 'maintenance';

/** Within ±150 kcal counts as maintenance — smaller than the error in any of these numbers. */
export function classify(balance: number): Status {
  if (balance <= -150) return 'deficit';
  if (balance >= 150) return 'surplus';
  return 'maintenance';
}

export function onTrack(goal: Goal, targetDelta: number, avgBalance: number): { ok: boolean; message: string } {
  const r = Math.round;
  if (goal === 'lose') {
    const deficit = -avgBalance;
    if (deficit >= targetDelta * 0.8) return { ok: true, message: `Averaging a ${r(deficit)} kcal deficit — on target.` };
    if (deficit > 0) return { ok: false, message: `Averaging a ${r(deficit)} kcal deficit; target is ${targetDelta}.` };
    return { ok: false, message: `Averaging a ${r(avgBalance)} kcal surplus while trying to lose.` };
  }
  if (goal === 'gain') {
    if (avgBalance >= targetDelta * 0.8) return { ok: true, message: `Averaging a ${r(avgBalance)} kcal surplus — on target.` };
    return { ok: false, message: `Averaging ${r(avgBalance)} kcal vs a +${targetDelta} target.` };
  }
  const ok = Math.abs(avgBalance) < 200;
  return { ok, message: ok ? 'Holding close to maintenance.' : `Averaging ${r(avgBalance)} kcal off maintenance.` };
}

/** The one-line tip under Today's rings: what to do with what's left of the day. Null when there's no calorie target. */
export function nextStep({ meals, remaining, proteinLeft }: { meals: number; remaining: number | null; proteinLeft: number | null }): string | null {
  if (meals === 0) return 'Nothing logged yet. Start with a meal that has some protein.';
  if (remaining === null) return null;
  const r = Math.round;
  if (Math.abs(remaining) <= 50) return 'Right on target for today.';
  if (remaining < 0) return `${r(-remaining).toLocaleString('en')} kcal over today's target.`;
  const kcal = `${r(remaining).toLocaleString('en')} kcal`;
  if (proteinLeft !== null && proteinLeft >= 10) return `Aim for about ${Math.round(proteinLeft / 5) * 5} g protein in your last ${kcal}.`;
  return `${kcal} left and your protein is done.`;
}
