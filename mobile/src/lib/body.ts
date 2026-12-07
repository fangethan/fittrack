import type { Measurement, MeasureField } from './db';
import type { WeightPoint } from './energy';
import type { Units } from './units';

export const MEASURE_LABEL: Record<MeasureField, string> = {
  waist_cm: 'Waist',
  chest_cm: 'Chest',
  hips_cm: 'Hips',
  arm_cm: 'Arm',
  thigh_cm: 'Thigh',
  neck_cm: 'Neck',
};

const CM_PER_IN = 2.54;
/** Lengths follow the units setting: cm with kg, inches with lb. */
export const lenUnit = (u: Units) => (u === 'kg' ? 'cm' : 'in');
export const cmToDisplay = (cm: number, u: Units) => (u === 'kg' ? cm : cm / CM_PER_IN);
export const displayToCm = (v: number, u: Units) => (u === 'kg' ? v : v * CM_PER_IN);
export const fmtLen = (cm: number, u: Units) => `${cmToDisplay(cm, u).toFixed(1)} ${lenUnit(u)}`;

/** Latest value of a field and its change since the earliest entry at least 4 weeks before it (or the first entry). */
export function trend(rows: Measurement[], field: MeasureField | 'body_fat'): { latest: number; date: string; change: number | null; since: string | null } | null {
  const xs = rows.filter((r) => r[field] !== null);
  if (!xs.length) return null;
  const last = xs[xs.length - 1];
  const cutoff = new Date(new Date(last.date + 'T12:00:00').getTime() - 28 * 86_400_000).toISOString().slice(0, 10);
  const base = [...xs].reverse().find((r) => r.date <= cutoff) ?? (xs.length > 1 ? xs[0] : null);
  return { latest: last[field]!, date: last.date, change: base ? last[field]! - base[field]! : null, since: base?.date ?? null };
}

/** Body fat: the most recent of a hand-entered value and a smart-scale reading from Garmin. */
export function latestBodyFat(rows: Measurement[], weights: WeightPoint[]): { value: number; date: string; source: 'manual' | 'scale' } | null {
  const manual = trend(rows, 'body_fat');
  const scale = [...weights].reverse().find((w) => w.bodyFat);
  const scaleDate = scale ? scale.date.toISOString().slice(0, 10) : null;
  if (manual && (!scaleDate || manual.date >= scaleDate)) return { value: manual.latest, date: manual.date, source: 'manual' };
  if (scale && scaleDate) return { value: scale.bodyFat!, date: scaleDate, source: 'scale' };
  return null;
}
