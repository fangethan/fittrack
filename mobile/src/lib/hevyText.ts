// Reads a workout copied from Hevy as text: the phone's Share → Workout Text → Copy, or the text of a shared workout page
// on hevy.com. Free, no Hevy Pro, one workout at a time. Produces the same shape as the CSV import, so stats treat both alike.
//
// Phone format:                         Web page format (one item per line):
//   Evening workout 🏋️                    Morning workout ☀️
//   Wednesday, Dec 9, 2026 at 8:15 PM     Duration 44m · Volume 4,185 kg
//                                          Hip Abduction (Machine)
//   Single Leg Extensions                 45kg x 10 reps
//   Set 1: 56.5 kg x 8                    Pull Up
//   Warm-up Set: 20 kg x 10               10 reps
//   "Single leg"   (a note)
import { exerciseId, HevyCsvError, parseHevyDate, type ImportedExercise, type ImportedSet, type ImportedWorkout } from './hevyCsv';

const LB = 0.45359237;
const MILE = 1609.344;

export type HevyTextImport = { workout: ImportedWorkout; dateFound: boolean; sets: number };

const num = (s: string) => Number(s.replace(',', '.'));

/** Strips emoji and other symbols at the end of a title ("Evening workout 🏋️" → "Evening workout"). */
const cleanTitle = (s: string) => s.replace(/[\s\p{Extended_Pictographic}\p{Emoji_Modifier}‍️⃣]+$/u, '').trim();

/** "Wednesday, Dec 9, 2026 at 8:15 PM" / "9 Dec 2026 at 20:15" / "Dec 9, 2026, 8:15 PM". */
export function parseShareDate(line: string): Date | null {
  const v = line
    .trim()
    .replace(/^(mon|tue|wed|thu|fri|sat|sun)[a-z]*,?\s+/i, '')
    .replace(/\s+at\s+/i, ', ');
  return parseHevyDate(v);
}

/** "Duration 44m", "Duration: 1h 5m", "1h 05min". Seconds, or null. */
function parseDuration(line: string): number | null {
  const m = line.match(/duration[:\s]*((?:\d+\s*h(?:ours?|rs?)?\s*)?(?:\d+\s*m(?:in(?:utes?)?)?)?(?:\s*\d+\s*s(?:ec)?)?)/i);
  if (!m || !m[1].trim()) return null;
  const h = Number(m[1].match(/(\d+)\s*h/i)?.[1] ?? 0);
  const min = Number(m[1].match(/(\d+)\s*m/i)?.[1] ?? 0);
  const s = Number(m[1].match(/(\d+)\s*s/i)?.[1] ?? 0);
  const total = h * 3600 + min * 60 + s;
  return total > 0 ? total : null;
}

const SET_PREFIX = /^(?:(set\s*\d+)|(warm[\s-]?up(?:\s*set)?)|(drop\s*set)|(failure(?:\s*set)?)|([wdf]))\s*(?:\d+\s*)?[:.)-]\s*/i;
/** A set written without a prefix, as on the web page: "45kg x 10 reps", "10 reps", "+10 kg x 8", "1.2 km", "0:45". */
const BARE_SET = /^[+-]?\d+(?:[.,]\d+)?\s*(?:kg|kgs|lb|lbs|reps?|km|mi|m|s|sec|min)\b|^[+-]?\d+(?:[.,]\d+)?\s*(?:kg|lbs?)?\s*[x×]\s*\d+|^\d+:\d{2}\b/i;

/** The numbers in one set, or null if the line has none. */
export function parseSetValues(raw: string): Omit<ImportedSet, 'index' | 'type'> | null {
  const s = raw.replace(/,(?=\d{3}\b)/g, ''); // 1,000 m
  let weight_kg: number | null = null;
  let reps: number | null = null;
  let distance_meters: number | null = null;
  let duration_seconds: number | null = null;
  let rpe: number | null = null;

  const w = s.match(/([+-]?\d+(?:[.,]\d+)?)\s*(kg|kgs|lb|lbs)\b/i);
  if (w) weight_kg = Math.round(num(w[1]) * (/^lb/i.test(w[2]) ? LB : 1) * 100) / 100;
  const r = s.match(/[x×]\s*(\d+)\b/i) ?? s.match(/(\d+)\s*reps?\b/i);
  if (r) reps = Number(r[1]);
  const d = s.match(/(\d+(?:[.,]\d+)?)\s*(km|mi|miles?|m)\b(?!in)/i);
  if (d && !w) {
    const n = num(d[1]);
    distance_meters = Math.round(/^km/i.test(d[2]) ? n * 1000 : /^mi/i.test(d[2]) ? n * MILE : n);
  }
  const clock = s.match(/\b(\d+):(\d{2})(?::(\d{2}))?\b/);
  if (clock) duration_seconds = clock[3] !== undefined ? +clock[1] * 3600 + +clock[2] * 60 + +clock[3] : +clock[1] * 60 + +clock[2];
  else {
    const dm = s.match(/(\d+)\s*min\b/i);
    const ds = s.match(/(\d+)\s*s(?:ec(?:onds?)?)?\b/i);
    if (dm || ds) duration_seconds = Number(dm?.[1] ?? 0) * 60 + Number(ds?.[1] ?? 0);
  }
  const p = s.match(/@\s*(\d+(?:[.,]\d+)?)\s*rpe/i) ?? s.match(/rpe\s*(\d+(?:[.,]\d+)?)/i);
  if (p) rpe = num(p[1]);

  if (weight_kg === null && reps === null && distance_meters === null && duration_seconds === null) return null;
  return { weight_kg, reps, distance_meters, duration_seconds, rpe };
}

/** A set line without a "Set 1:" prefix must be only numbers and units, so "21s Bicep Curl" stays an exercise. */
const isBareSet = (l: string) =>
  BARE_SET.test(l) && l.replace(/kgs?|lbs?|reps?|km|miles?|mi|sec(?:onds?)?|min|rpe|[x×sm]/gi, '').replace(/[\d\s.,:+\-@·]/g, '') === '';

/** Lines that are part of Hevy's layout, not exercises: links, stats headers, "11 hours ago". */
const isNoise = (l: string) =>
  /^(https?:\/\/|www\.|hevy\.com|@|#)/i.test(l) ||
  /\bhevy\b.*\b(app|logged|tracked)\b/i.test(l) ||
  /^(best (volume|1 ?rep max|set)|sets?|reps?|volume|records?|duration|workout text|workout link|copy|share)\b/i.test(l) ||
  /\b(ago|yesterday|today)$/i.test(l) ||
  /^(set|weight|reps|kg|lbs)(\s+(set|weight|reps|kg|lbs))+$/i.test(l);

/**
 * Parses one copied workout. Without a date in the text (the web page only says "11 hours ago"), the workout is dated
 * `fallbackDate` and `dateFound` is false so the app can say so.
 */
export function parseHevyText(text: string, fallbackDate = new Date()): HevyTextImport {
  const lines = text
    .replace(/\r/g, '')
    .replace(/[\u00a0\u2007\u202f]/g, ' ') // iOS puts a narrow no-break space before AM/PM
    .split('\n')
    .flatMap((l) => l.split(/\s+·\s+(?=[+-]?\d)/)) // "45kg x 10 reps · 50kg x 5 reps" on one line
    .map((l) => l.trim());
  const nonEmpty = lines.filter(Boolean);
  if (!nonEmpty.length) throw new HevyCsvError('Nothing to import. In Hevy, open the workout, tap Share, then copy the Workout Text.');

  const title = cleanTitle(nonEmpty[0]) || 'Workout';
  let start: Date | null = null;
  let duration: number | null = null;
  const exercises: ImportedExercise[] = [];
  let current: ImportedExercise | null = null;

  for (const line of nonEmpty.slice(1)) {
    if (!start) {
      const d = parseShareDate(line);
      if (d) {
        start = d;
        continue;
      }
    }
    if (duration === null && /^duration\b/i.test(line)) {
      duration = parseDuration(line);
      continue;
    }
    if (/^["“'].*["”']$/.test(line)) continue; // an exercise note, e.g. "Single leg"

    const prefix = line.match(SET_PREFIX);
    if (prefix || isBareSet(line)) {
      const values = parseSetValues(prefix ? line.slice(prefix[0].length) : line);
      if (values && current) {
        const type: ImportedSet['type'] = prefix?.[2] || /^w$/i.test(prefix?.[5] ?? '') ? 'warmup' : prefix?.[3] || /^d$/i.test(prefix?.[5] ?? '') ? 'dropset' : prefix?.[4] || /^f$/i.test(prefix?.[5] ?? '') ? 'failure' : 'normal';
        current.sets.push({ index: current.sets.length, type, ...values });
      }
      continue;
    }
    if (isNoise(line)) continue;
    // Anything else is an exercise name.
    current = { index: exercises.length, title: line, exercise_template_id: exerciseId(line), superset_id: null, sets: [] };
    exercises.push(current);
  }

  const withSets = exercises.filter((e) => e.sets.length).map((e, i) => ({ ...e, index: i }));
  const sets = withSets.reduce((n, e) => n + e.sets.length, 0);
  if (!sets)
    throw new HevyCsvError("Couldn't find any sets in that text. In Hevy, open the workout, tap Share, then Copy next to Workout Text, and paste it here.");

  const dateFound = !!start;
  const begin = start ?? fallbackDate;
  const startIso = begin.toISOString();
  const end = new Date(begin.getTime() + (duration ?? 0) * 1000).toISOString();
  return {
    workout: { id: `${startIso}|${title}`, title, start_time: startIso, end_time: end, exercises: withSets },
    dateFound,
    sets,
  };
}
