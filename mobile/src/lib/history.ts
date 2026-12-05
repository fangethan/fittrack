// Groups daily calorie data into chart buckets for week / month / 6 months / year. Pure functions.

import { addDays, dayKey, weightTrendKgPerDay, type WeightPoint } from './energy';

export type HistoryRange = 'week' | 'month' | '6m' | 'year';

/** Days of data to load per range (year needs up to 365 to cover 12 calendar months). */
export const RANGE_DAYS: Record<HistoryRange, number> = { week: 7, month: 30, '6m': 182, year: 366 };
export const RANGE_BUCKET: Record<HistoryRange, 'day' | 'week' | 'month'> = { week: 'day', month: 'day', '6m': 'week', year: 'month' };

/** One calendar day. null = nothing logged / no data. */
export type HistoryDay = { date: string; intake: number | null; protein_g: number | null; burned: number | null };

export type Bucket = {
  key: string; // first day, YYYY-MM-DD
  label: string; // short axis label
  title: string; // full label for the detail line
  days: string[];
  loggedDays: number;
  avgIntake: number | null; // per logged day
  avgBurn: number | null; // per day with burn data
  /** Average of (intake - burn) over days that have both. */
  avgBalance: number | null;
  avgProtein: number | null;
  avgWeightKg: number | null;
};

export type HistorySummary = {
  totalDays: number;
  loggedDays: number;
  avgIntake: number | null;
  avgBurn: number | null;
  avgBalance: number | null;
  /** Sum of daily balances over days with both numbers; ÷ 7700 ≈ kg of body fat. */
  totalBalance: number | null;
  balanceDays: number;
  avgProtein: number | null;
  weightStartKg: number | null;
  weightEndKg: number | null;
  trendKgPerWeek: number | null;
};

const parse = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
};
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DOW = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const DOW_LONG = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Days in the range, oldest first, ending yesterday (today is still in progress and shown on the Today tab). */
export function rangeDays(range: HistoryRange, today: Date): string[] {
  // Year = the current month plus the 11 before it, so it shows 12 whole calendar months.
  const n =
    range === 'year'
      ? Math.round((today.getTime() - new Date(today.getFullYear(), today.getMonth() - 11, 1).getTime()) / 86_400_000)
      : RANGE_DAYS[range];
  return Array.from({ length: n }, (_, i) => dayKey(addDays(today, i - n)));
}

/** Monday-start week key for a date. */
const weekKey = (d: Date) => dayKey(addDays(d, -((d.getDay() + 6) % 7)));
const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;

export function buildHistory(range: HistoryRange, days: HistoryDay[], weights: WeightPoint[], today: Date) {
  const keys = rangeDays(range, today);
  const byDate = new Map(days.map((d) => [d.date, d]));
  const bucketKind = RANGE_BUCKET[range];

  // Average weigh-in per day, so a bucket's weight isn't skewed by days with several weigh-ins.
  const weightByDay = new Map<string, number[]>();
  for (const w of weights) {
    const k = dayKey(w.date);
    weightByDay.set(k, [...(weightByDay.get(k) ?? []), w.kg]);
  }

  const groups = new Map<string, string[]>();
  for (const k of keys) {
    const d = parse(k);
    const g = bucketKind === 'day' ? k : bucketKind === 'week' ? weekKey(d) : monthKey(d);
    groups.set(g, [...(groups.get(g) ?? []), k]);
  }

  const buckets: Bucket[] = [...groups.entries()].map(([g, ds]) => {
    const rows = ds.map((k) => byDate.get(k)).filter((r): r is HistoryDay => !!r);
    const logged = rows.filter((r) => r.intake !== null && r.intake > 0);
    const burned = rows.filter((r) => r.burned !== null && r.burned > 0);
    const both = logged.filter((r) => r.burned !== null && r.burned > 0);
    const wts = ds.flatMap((k) => weightByDay.get(k) ?? []);
    const d = parse(g);
    let label: string;
    let title: string;
    if (bucketKind === 'day') {
      label = range === 'week' ? DOW[d.getDay()] : String(d.getDate());
      title = `${DOW_LONG[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
    } else if (bucketKind === 'week') {
      label = d.getDate() <= 7 ? MONTHS[d.getMonth()] : '';
      title = `Week of ${d.getDate()} ${MONTHS[d.getMonth()]}`;
    } else {
      label = MONTHS[d.getMonth()][0];
      title = `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
    }
    return {
      key: g,
      label,
      title,
      days: ds,
      loggedDays: logged.length,
      avgIntake: mean(logged.map((r) => r.intake!)),
      avgBurn: mean(burned.map((r) => r.burned!)),
      avgBalance: mean(both.map((r) => r.intake! - r.burned!)),
      avgProtein: mean(logged.map((r) => r.protein_g ?? 0)),
      avgWeightKg: mean(wts),
    };
  });

  const rows = keys.map((k) => byDate.get(k)).filter((r): r is HistoryDay => !!r);
  const logged = rows.filter((r) => r.intake !== null && r.intake > 0);
  const burned = rows.filter((r) => r.burned !== null && r.burned > 0);
  const both = logged.filter((r) => r.burned !== null && r.burned > 0);
  const rangeWeights = weights.filter((w) => {
    const k = dayKey(w.date);
    return k >= keys[0] && k <= keys[keys.length - 1];
  });
  const slope = rangeWeights.length >= 4 ? weightTrendKgPerDay(rangeWeights) : null;
  const totalBalance = both.length ? both.reduce((a, r) => a + (r.intake! - r.burned!), 0) : null;

  const summary: HistorySummary = {
    totalDays: keys.length,
    loggedDays: logged.length,
    avgIntake: mean(logged.map((r) => r.intake!)),
    avgBurn: mean(burned.map((r) => r.burned!)),
    avgBalance: mean(both.map((r) => r.intake! - r.burned!)),
    totalBalance,
    balanceDays: both.length,
    avgProtein: mean(logged.map((r) => r.protein_g ?? 0)),
    weightStartKg: rangeWeights[0]?.kg ?? null,
    weightEndKg: rangeWeights.at(-1)?.kg ?? null,
    trendKgPerWeek: slope === null ? null : slope * 7,
  };

  return { buckets, summary, bucketKind };
}
