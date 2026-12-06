// Reads Hevy's "Export Workouts" CSV (Profile > Settings > Export & Import Data > Export Data > Export Workouts).
// One row per set. Works with kg or lb exports and tolerates extra or reordered columns.

export type ImportedSet = {
  index: number;
  type: 'warmup' | 'normal' | 'failure' | 'dropset';
  weight_kg: number | null;
  reps: number | null;
  distance_meters: number | null;
  duration_seconds: number | null;
  rpe: number | null;
};
export type ImportedExercise = { index: number; title: string; exercise_template_id: string; superset_id: number | null; sets: ImportedSet[] };
/** Same shape as a Hevy API workout, so the gym stats code treats both alike. */
export type ImportedWorkout = { id: string; title: string; start_time: string; end_time: string; exercises: ImportedExercise[] };

export class HevyCsvError extends Error {}

/** RFC 4180 CSV: quoted fields, "" escapes, commas and newlines inside quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const s = text.replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((f) => f.trim() !== ''));
}

const MONTHS: Record<string, number> = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };

/**
 * Hevy writes times in the phone's local time without a timezone, e.g. "6 Dec 2026, 17:00".
 * Also accepts ISO ("2026-12-06T17:00:00Z" / "2026-12-06 17:00:00") and "Dec 6, 2026, 5:00 PM".
 */
export function parseHevyDate(raw: string): Date | null {
  const v = raw.trim();
  if (!v) return null;
  let m = v.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?(\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/);
  if (m) {
    if (m[8]) return new Date(v.replace(' ', 'T'));
    return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] ?? 0));
  }
  const hour = (h: string, ampm?: string) => {
    let n = +h;
    if (ampm) {
      const pm = ampm.toLowerCase() === 'pm';
      if (pm && n < 12) n += 12;
      if (!pm && n === 12) n = 0;
    }
    return n;
  };
  m = v.match(/^(\d{1,2}) ([A-Za-z]{3})[A-Za-z]* (\d{4}),? (\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AaPp][Mm])?$/);
  if (m && MONTHS[m[2].toLowerCase()] !== undefined) return new Date(+m[3], MONTHS[m[2].toLowerCase()], +m[1], hour(m[4], m[7]), +m[5], +(m[6] ?? 0));
  m = v.match(/^([A-Za-z]{3})[A-Za-z]* (\d{1,2}),? (\d{4}),? (\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AaPp][Mm])?$/);
  if (m && MONTHS[m[1].toLowerCase()] !== undefined) return new Date(+m[3], MONTHS[m[1].toLowerCase()], +m[2], hour(m[4], m[7]), +m[5], +(m[6] ?? 0));
  return null;
}

const LB = 0.45359237;
const MILE = 1609.344;
const num = (v: string | undefined) => {
  if (v === undefined) return null;
  const t = v.trim().replace(',', '.');
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};
const SET_TYPES = new Set(['warmup', 'normal', 'failure', 'dropset']);
/** Stable id for an exercise name, so the same exercise across workouts groups together. */
export const exerciseId = (title: string) => 'csv:' + title.trim().toLowerCase().replace(/\s+/g, ' ');

export type HevyImport = { workouts: ImportedWorkout[]; units: 'kg' | 'lb'; sets: number; skippedRows: number };

export function parseHevyCsv(text: string): HevyImport {
  const rows = parseCsv(text);
  if (rows.length < 2) throw new HevyCsvError('This file is empty. Export your workouts from Hevy again.');
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const col = (...names: string[]) => names.map((n) => header.indexOf(n)).find((i) => i >= 0) ?? -1;
  const c = {
    title: col('title', 'workout_title', 'workout name'),
    start: col('start_time', 'start time'),
    end: col('end_time', 'end time'),
    exercise: col('exercise_title', 'exercise name', 'exercise'),
    superset: col('superset_id'),
    setIndex: col('set_index'),
    setType: col('set_type'),
    kg: col('weight_kg'),
    lb: col('weight_lbs', 'weight_lb'),
    reps: col('reps'),
    km: col('distance_km'),
    mi: col('distance_miles', 'distance_mi'),
    m: col('distance_meters', 'distance_m'),
    secs: col('duration_seconds'),
    rpe: col('rpe'),
  };
  if (c.title < 0 || c.start < 0 || c.exercise < 0)
    throw new HevyCsvError("This doesn't look like a Hevy workout export. In Hevy: Profile > Settings > Export & Import Data > Export Workouts.");
  const units: 'kg' | 'lb' = c.kg < 0 && c.lb >= 0 ? 'lb' : 'kg';

  const byWorkout = new Map<string, ImportedWorkout>();
  let sets = 0;
  let skippedRows = 0;
  for (const r of rows.slice(1)) {
    const get = (i: number) => (i >= 0 ? r[i] : undefined);
    const title = get(c.title)?.trim() || 'Workout';
    const start = parseHevyDate(get(c.start) ?? '');
    const exTitle = get(c.exercise)?.trim();
    if (!start || !exTitle) {
      skippedRows++;
      continue;
    }
    const end = parseHevyDate(get(c.end) ?? '') ?? start;
    const startIso = start.toISOString();
    const key = `${startIso}|${title}`;
    let w = byWorkout.get(key);
    if (!w) {
      w = { id: key, title, start_time: startIso, end_time: (end < start ? start : end).toISOString(), exercises: [] };
      byWorkout.set(key, w);
    }
    // Consecutive rows of the same exercise are one exercise; if it shows up again later, it's a new entry.
    let ex = w.exercises[w.exercises.length - 1];
    if (!ex || ex.title !== exTitle) {
      const superset = num(get(c.superset));
      ex = { index: w.exercises.length, title: exTitle, exercise_template_id: exerciseId(exTitle), superset_id: superset, sets: [] };
      w.exercises.push(ex);
    }
    const kg = num(get(c.kg));
    const lb = num(get(c.lb));
    const km = num(get(c.km));
    const mi = num(get(c.mi));
    const meters = num(get(c.m));
    const rawType = (get(c.setType) ?? 'normal').trim().toLowerCase();
    ex.sets.push({
      index: num(get(c.setIndex)) ?? ex.sets.length,
      type: (SET_TYPES.has(rawType) ? rawType : 'normal') as ImportedSet['type'],
      weight_kg: kg ?? (lb !== null ? Math.round(lb * LB * 100) / 100 : null),
      reps: num(get(c.reps)),
      distance_meters: meters ?? (km !== null ? km * 1000 : mi !== null ? Math.round(mi * MILE) : null),
      duration_seconds: num(get(c.secs)),
      rpe: num(get(c.rpe)),
    });
    sets++;
  }
  const workouts = [...byWorkout.values()].sort((a, b) => a.start_time.localeCompare(b.start_time));
  if (!workouts.length) throw new HevyCsvError('No workouts found in this file.');
  return { workouts, units, sets, skippedRows };
}
