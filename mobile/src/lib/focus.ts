// Goal-based stats: what you're training for decides which numbers matter and what "good" looks like.
// Pure functions over data the app already loads, so they're easy to test.

import { trend } from './body';
import type { CardioSummary, SportStats, Wellness } from './coach-types';
import type { Goals, Measurement, StoredAchievement } from './db';
import type { DayEnergy } from './energy';
import type { TrainingSummary } from './training';
import { muscleLabel } from './training';
import { fmtDistance, fmtDuration, fmtLift, fmtRunPace, type Units } from './units';

export type FocusId = 'endurance' | 'speed' | 'swim' | 'strength' | 'muscle' | 'fatloss' | 'health';

export const FOCUS: Record<FocusId, { emoji: string; label: string; hint: string }> = {
  endurance: { emoji: '🏃', label: 'Run longer', hint: 'Half marathon, marathon, building a base' },
  speed: { emoji: '⚡', label: 'Run faster', hint: '5K and 10K times, intervals, threshold' },
  swim: { emoji: '🏊', label: 'Swim better', hint: 'Pace, efficiency, zone 2' },
  strength: { emoji: '🏋️', label: 'Get stronger', hint: 'Heavier lifts, hitting lift targets' },
  muscle: { emoji: '💪', label: 'Build muscle', hint: 'Sets per muscle, protein, lean gain' },
  fatloss: { emoji: '🔥', label: 'Lose fat', hint: 'Deficit, protein, steps, waist' },
  health: { emoji: '❤️', label: 'Overall health', hint: 'Steps, cardio minutes, sleep, resting HR' },
};
export const FOCUS_IDS = Object.keys(FOCUS) as FocusId[];
export const MAX_FOCUS = 3;

/** The chosen focuses, or a sensible one from the body goal until the user picks. */
export function activeFocus(goals: Goals): { ids: FocusId[]; inferred: boolean } {
  if (goals.training?.length) return { ids: goals.training, inferred: false };
  return { ids: [goals.body.goal === 'lose' ? 'fatloss' : goals.body.goal === 'gain' ? 'muscle' : 'health'], inferred: true };
}

export type Status = 'good' | 'warn' | 'neutral';
export type FocusMetric = { label: string; value: string; target: string | null; status: Status; note: string };

export type FocusInput = {
  goals: Goals;
  units: Units;
  /** Completed days, oldest first. */
  days: (DayEnergy & { protein_g: number | null })[];
  latestWeightKg: number | null;
  trendKgPerWeek: number | null;
  maintenance: number | null;
  wellness: Wellness | null;
  cardio: CardioSummary | null;
  gym: TrainingSummary | null;
  records: StoredAchievement[];
  measurements: Measurement[];
};

const NO_DATA = '—';
const pct = (n: number) => `${Math.round(n)}%`;
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const sport = (i: FocusInput, s: SportStats['sport']) => i.cardio?.sports.find((x) => x.sport === s) ?? null;
const sumZ = (z: number[], from: number, to: number) => z.slice(from, to + 1).reduce((a, b) => a + b, 0);
const total = (z: number[]) => sumZ(z, 0, 4);

function missing(label: string, note: string): FocusMetric {
  return { label, value: NO_DATA, target: null, status: 'neutral', note };
}

/** Change in % between recent and baseline; `lowerIsBetter` for pace and SWOLF. */
function change(recent: number | null, base: number | null, lowerIsBetter: boolean): { pct: number; better: boolean } | null {
  if (recent === null || base === null || base === 0) return null;
  const p = ((recent - base) / base) * 100;
  return { pct: p, better: Math.abs(p) < 1 || (lowerIsBetter ? p < 0 : p > 0) };
}
const changeText = (c: { pct: number; better: boolean }, upWord: string, downWord: string) =>
  Math.abs(c.pct) < 1 ? 'about the same as the 4 weeks before' : `${Math.abs(c.pct).toFixed(0)}% ${c.pct > 0 ? upWord : downWord} than the 4 weeks before`;

// ---------- shared metrics ----------

function weeklyDistance(i: FocusInput, s: 'running' | 'swimming', goalM: number | null): FocusMetric {
  const label = s === 'running' ? 'Running per week' : 'Swimming per week';
  const st = sport(i, s);
  if (!st) return missing(label, `No ${s === 'running' ? 'runs' : 'swims'} from Garmin in the last 8 weeks.`);
  const perWeek = st.totals4w.distanceM / 4;
  const fmt = (m: number) => (s === 'swimming' && i.units === 'kg' ? `${Math.round(m).toLocaleString()} m` : fmtDistance(m, i.units));
  return {
    label,
    value: fmt(perWeek),
    target: goalM ? fmt(goalM) : null,
    status: goalM ? (perWeek >= goalM * 0.9 ? 'good' : 'warn') : 'neutral',
    note: goalM ? 'Average of the last 4 weeks against your weekly goal.' : 'Average of the last 4 weeks. Set a weekly goal in Goals to track it.',
  };
}

function protein(i: FocusInput): FocusMetric {
  const target = i.latestWeightKg ? i.latestWeightKg * i.goals.diet.proteinPerKg : null;
  const logged = i.days.slice(-7).filter((d) => d.intake !== null);
  const a = avg(logged.map((d) => d.protein_g ?? 0));
  if (a === null) return missing('Protein per day', 'Log meals to track protein.');
  return {
    label: 'Protein per day',
    value: `${Math.round(a)} g`,
    target: target ? `${Math.round(target)} g` : null,
    status: target ? (a >= target * 0.9 ? 'good' : 'warn') : 'neutral',
    note: `7-day average from ${logged.length} logged day${logged.length === 1 ? '' : 's'}.`,
  };
}

function weightRate(i: FocusInput, lo: number, hi: number, label: string): FocusMetric {
  if (i.trendKgPerWeek === null || !i.latestWeightKg) return missing('Weight change per week', 'Weigh in at least 4 times over a few weeks.');
  const p = (i.trendKgPerWeek / i.latestWeightKg) * 100;
  return {
    label: 'Weight change per week',
    value: `${p > 0 ? '+' : ''}${p.toFixed(2)}%`,
    target: `${lo}% to ${hi}%`,
    status: p >= lo && p <= hi ? 'good' : 'warn',
    note: label,
  };
}

function gymSessions(i: FocusInput, fallbackGoal: number): FocusMetric {
  const weeks = i.gym?.weeks.slice(-5, -1) ?? []; // last 4 complete weeks
  if (!i.gym || !weeks.length) return missing('Gym sessions per week', 'Import your Hevy workouts on the Training tab.');
  const a = avg(weeks.map((w) => w.workouts))!;
  const goal = i.goals.gym.sessionsPerWeek ?? fallbackGoal;
  return {
    label: 'Gym sessions per week',
    value: a.toFixed(1),
    target: `${goal}+`,
    status: a >= goal - 0.25 ? 'good' : 'warn',
    note: i.goals.gym.sessionsPerWeek ? 'Average of the last 4 full weeks.' : `Average of the last 4 full weeks. ${goal}+ is a common minimum; set your own in Goals.`,
  };
}

function steps(i: FocusInput): FocusMetric {
  const days = (i.wellness?.days ?? []).filter((d) => d.steps).slice(-8, -1); // last 7 full days
  const a = avg(days.map((d) => d.steps!));
  if (a === null) return missing('Steps per day', 'Steps come from Garmin.');
  const goal = days.at(-1)?.stepGoal ?? null;
  return {
    label: 'Steps per day',
    value: Math.round(a).toLocaleString(),
    target: goal ? goal.toLocaleString() : null,
    status: goal ? (a >= goal * 0.9 ? 'good' : 'warn') : 'neutral',
    note: '7-day average.',
  };
}

// ---------- running analysis (server/src/runs.ts) ----------

function greyRuns(i: FocusInput): FocusMetric {
  const mix = sport(i, 'running')?.runs?.mix;
  if (!mix) return missing('Grey-zone runs', 'Needs runs with heart rate from Garmin.');
  const n = Object.values(mix.counts).reduce((a, b) => a + b, 0);
  return {
    label: 'Grey-zone runs',
    value: `${mix.greyRuns} of ${n}`,
    target: '0',
    status: mix.greyRuns === 0 ? 'good' : mix.greyRuns / Math.max(1, n) > 0.25 ? 'warn' : 'neutral',
    note: 'Runs that were mostly zone 3: too hard to recover from, too easy to build speed. Keep easy runs conversational so your hard sessions can be properly hard. Last 4 weeks.',
  };
}

function quality(i: FocusInput): FocusMetric {
  const mix = sport(i, 'running')?.runs?.mix;
  if (!mix) return missing('Quality sessions per week', 'Needs runs with heart rate from Garmin.');
  const q = mix.qualityPerWeek;
  return {
    label: 'Quality sessions per week',
    value: q.toFixed(1),
    target: '1–2',
    status: q >= 0.75 && q <= 2.25 ? 'good' : 'warn',
    note:
      q < 0.75
        ? 'Tempo or interval runs, last 4 weeks. Add one a week to get faster; most runners do well on 1–2.'
        : q > 2.25
          ? 'Tempo or interval runs, last 4 weeks. More than 2 a week is hard to recover from; make the others easy.'
          : 'Tempo or interval runs, last 4 weeks. 1–2 a week is what most runners do best on.',
  };
}

function spike(i: FocusInput): FocusMetric {
  const mix = sport(i, 'running')?.runs?.mix;
  if (!mix) return missing('Long-run jumps', 'Needs runs from Garmin.');
  const s = mix.latestSpike;
  return s
    ? {
        label: 'Long-run jump',
        value: `+${s.pct}%`,
        target: '≤ 10%',
        status: 'warn',
        note: `${fmtDistance(s.distanceM, i.units)} on ${s.date} was ${s.pct}% longer than your longest run in the 30 days before. Single-run jumps over 10% are linked to more overuse injuries.`,
      }
    : {
        label: 'Long-run jumps',
        value: 'None',
        target: '≤ 10%',
        status: 'good',
        note: 'No run in the last 2 weeks was more than 10% longer than your longest in the 30 days before it. Bigger single-run jumps are linked to more overuse injuries.',
      };
}

// ---------- per focus ----------

function endurance(i: FocusInput): FocusMetric[] {
  const run = sport(i, 'running');
  const out = [weeklyDistance(i, 'running', i.goals.cardio.runKmPerWeek ? i.goals.cardio.runKmPerWeek * 1000 : null)];
  const mix = run?.runs?.mix;
  out.push(greyRuns(i));
  const z = run?.zones4w;
  // 80/20 only shows up at 6+ runs a week; with fewer, one key session is already a big share.
  if (mix && mix.runsPerWeek >= 5 && z && total(z)) {
    const easy = (sumZ(z, 0, 1) / total(z)) * 100;
    out.push({
      label: 'Easy running',
      value: pct(easy),
      target: '75–80%',
      status: easy >= 70 ? 'good' : 'warn',
      note: 'Time in zones 1–2 over 4 weeks. At 5+ runs a week, about 80% easy and 20% hard works well.',
    });
  }
  out.push(
    run?.longestM4w
      ? { label: 'Longest run, 4 weeks', value: fmtDistance(run.longestM4w, i.units), target: null, status: 'neutral', note: 'The long run builds endurance. Grow it slowly, about 10% a week.' }
      : missing('Longest run, 4 weeks', 'No runs in the last 4 weeks.'),
  );
  out.push(spike(i));
  const ramp = i.cardio?.rampRatio ?? null;
  out.push(
    ramp !== null
      ? {
          label: 'Training load',
          value: `${ramp.toFixed(2)}×`,
          target: '0.8–1.3×',
          status: ramp >= 0.8 && ramp <= 1.3 ? 'good' : 'warn',
          note: ramp > 1.3 ? 'Last 7 days are well above your usual; building too fast raises injury risk.' : 'Last 7 days compared with your usual week.',
        }
      : missing('Training load', 'Needs a few weeks of cardio.'),
  );
  const eff = run?.efficiency;
  if (eff?.recent && eff.baseline) {
    const c = change(eff.recent, eff.baseline, false)!;
    out.push({ label: 'Aerobic efficiency', value: String(eff.recent), target: null, status: c.better ? 'good' : 'warn', note: `Distance per heartbeat, ${changeText(c, 'higher', 'lower')}. Higher means fitter.` });
  }
  return out;
}

function speed(i: FocusInput): FocusMetric[] {
  const run = sport(i, 'running');
  const out: FocusMetric[] = [];
  const c = run ? change(run.pace.recent, run.pace.baseline, true) : null;
  out.push(
    run?.pace.recent
      ? { label: 'Average pace', value: fmtRunPace(run.pace.recent, i.units), target: null, status: c ? (c.better ? 'good' : 'warn') : 'neutral', note: c ? `Last 4 weeks, ${changeText(c, 'slower', 'faster')}.` : 'Last 4 weeks.' }
      : missing('Average pace', 'No runs from Garmin in the last 4 weeks.'),
  );
  const best = i.records.find((r) => r.key === 'run:pace5k');
  out.push(
    best
      ? { label: 'Best 5K+ pace', value: fmtRunPace(best.value, i.units), target: null, status: 'neutral', note: `Your record, set ${best.date}${best.detail ? ` (${best.detail})` : ''}.` }
      : missing('Best 5K+ pace', 'Run 5 km or more to set one.'),
  );
  out.push(quality(i));
  const paces = run?.runs?.paces;
  out.push(
    paces
      ? {
          label: 'Tempo pace',
          value: fmtRunPace(paces.threshold, i.units),
          target: null,
          status: 'neutral',
          note: `Estimated from your best recent effort (VDOT ${paces.vdot}). Intervals: ${fmtRunPace(paces.interval, i.units)}. Easy: ${fmtRunPace(paces.easy[0], i.units)} or slower. All paces are on Training → Cardio.`,
        }
      : missing('Tempo pace', 'Run 3 km+ hard to estimate your training paces.'),
  );
  out.push(greyRuns(i));
  const vo2 = i.wellness?.vo2max ?? [];
  if (vo2.length) {
    const last = vo2.at(-1)!.value;
    const first = vo2[0].value;
    const d = last - first;
    out.push({
      label: 'VO₂ max',
      value: last.toFixed(0),
      target: null,
      status: vo2.length > 1 ? (d >= 0 ? 'good' : 'warn') : 'neutral',
      note: vo2.length > 1 && d !== 0 ? `${d > 0 ? 'Up' : 'Down'} ${Math.abs(d).toFixed(0)} in the last 3 weeks. Garmin's estimate of your aerobic ceiling.` : "Garmin's estimate of your aerobic ceiling.",
    });
  } else out.push(missing('VO₂ max', 'Garmin estimates this from outdoor runs with heart rate.'));
  return out;
}

function swim(i: FocusInput): FocusMetric[] {
  const sw = sport(i, 'swimming');
  const out = [weeklyDistance(i, 'swimming', i.goals.cardio.swimMPerWeek)];
  if (!sw) return out;
  const c = change(sw.pace.recent, sw.pace.baseline, true);
  out.push(
    sw.pace.recent
      ? { label: 'Pace per 100 m', value: fmtDuration(sw.pace.recent), target: null, status: c ? (c.better ? 'good' : 'warn') : 'neutral', note: c ? `Last 4 weeks, ${changeText(c, 'slower', 'faster')}. Per 50 m: ${fmtDuration(sw.pace.recent / 2)}.` : `Last 4 weeks. Per 50 m: ${fmtDuration(sw.pace.recent / 2)}.` }
      : missing('Pace per 100 m', 'No swims in the last 4 weeks.'),
  );
  const s = sw.swim;
  if (s?.avgSwolfRecent) {
    const sc = change(s.avgSwolfRecent, s.avgSwolfBaseline, true);
    out.push({ label: 'SWOLF', value: String(Math.round(s.avgSwolfRecent)), target: null, status: sc ? (sc.better ? 'good' : 'warn') : 'neutral', note: `Seconds + strokes per length; lower is more efficient.${sc ? ` Last 4 weeks, ${changeText(sc, 'higher', 'lower')}.` : ''}` });
  }
  const z = sw.zones4w;
  if (z && total(z)) {
    out.push({ label: 'Zone 2 time', value: `${Math.round(z[1] / 4)} min/wk`, target: null, status: 'neutral', note: `${pct((z[1] / total(z)) * 100)} of your swim time over 4 weeks. Zone 2 builds the aerobic base.` });
  }
  return out;
}

const e1rm = (kg: number, reps: number) => (reps <= 1 ? kg : kg * (1 + reps / 30));

function strength(i: FocusInput): FocusMetric[] {
  const out: FocusMetric[] = [];
  const lifts = i.gym?.lifts ?? [];
  const targets = i.goals.gym.liftTargets.filter((t) => t.name.trim() && t.weightKg > 0);
  for (const t of targets.slice(0, 4)) {
    const name = t.name.trim().toLowerCase();
    const lift = lifts.find((l) => l.title.toLowerCase() === name) ?? lifts.find((l) => l.title.toLowerCase().includes(name));
    const goal = e1rm(t.weightKg, t.reps);
    if (!lift) {
      out.push(missing(t.name, `No recent sets found for this lift (target ${fmtLift(t.weightKg, i.units)} × ${t.reps}).`));
      continue;
    }
    const p = (lift.recentE1rm / goal) * 100;
    out.push({
      label: lift.title,
      value: `${fmtLift(lift.recentE1rm, i.units)}`,
      target: `${fmtLift(goal, i.units)}`,
      status: p >= 100 ? 'good' : 'neutral',
      note: p >= 100 ? `Target ${fmtLift(t.weightKg, i.units)} × ${t.reps} reached!` : `Estimated 1-rep max: ${Math.round(p)}% of the way to ${fmtLift(t.weightKg, i.units)} × ${t.reps}.`,
    });
  }
  if (!targets.length) out.push(missing('Lift targets', 'Add lift targets in Goals, e.g. Bench Press 100 kg × 1, to track progress.'));
  const withTrend = lifts.filter((l) => l.changePct !== null);
  if (withTrend.length) {
    const up = withTrend.filter((l) => l.changePct! > 1).length;
    const topUp = [...withTrend].sort((a, b) => b.changePct! - a.changePct!)[0];
    out.push({
      label: 'Lifts getting stronger',
      value: `${up} of ${withTrend.length}`,
      target: null,
      status: up >= withTrend.length / 2 ? 'good' : 'warn',
      note: `Estimated 1-rep max, last 4 weeks against the 4 before.${topUp.changePct! > 1 ? ` Biggest gain: ${topUp.title} +${topUp.changePct!.toFixed(0)}%.` : ''}`,
    });
  }
  out.push(gymSessions(i, 3));
  return out;
}

function muscle(i: FocusInput): FocusMetric[] {
  const out: FocusMetric[] = [];
  const ms = (i.gym?.muscles ?? []).filter((m) => m.avgPrior4 > 0 || m.thisWeek > 0);
  if (ms.length) {
    // Use the usual week (4-week average) so the number doesn't look bad early in the week.
    const ok = ms.filter((m) => m.avgPrior4 >= 10);
    const low = ms.filter((m) => m.avgPrior4 < 10).sort((a, b) => a.avgPrior4 - b.avgPrior4);
    out.push({
      label: 'Muscles at 10+ sets a week',
      value: `${ok.length} of ${ms.length}`,
      target: null,
      status: ok.length >= ms.length * 0.6 ? 'good' : 'warn',
      note: `10–20 hard sets per muscle per week is the usual range for growth (4-week average).${low.length ? ` Lowest: ${low.slice(0, 3).map((m) => `${muscleLabel(m.muscle)} ${m.avgPrior4.toFixed(0)}`).join(', ')}.` : ''}`,
    });
  } else out.push(missing('Sets per muscle', 'Import your Hevy workouts on the Training tab.'));
  out.push(protein(i));
  out.push(weightRate(i, 0.25, 0.5, 'Gaining about 0.25–0.5% of bodyweight a week keeps most of it muscle.'));
  out.push(gymSessions(i, 3));
  return out;
}

function fatloss(i: FocusInput): FocusMetric[] {
  const out: FocusMetric[] = [weightRate(i, -1, -0.5, 'Losing 0.5–1% of bodyweight a week keeps muscle and is easier to stick to.')];
  const logged = i.days.slice(-7).filter((d) => d.intake !== null);
  const intake = avg(logged.map((d) => d.intake!));
  if (intake !== null && i.maintenance) {
    const bal = intake - i.maintenance;
    const want = i.goals.body.targetDelta;
    out.push({
      label: 'Daily deficit',
      value: `${Math.round(-bal).toLocaleString()} kcal`,
      target: `${want.toLocaleString()} kcal`,
      status: -bal >= want * 0.7 && -bal <= want * 1.5 ? 'good' : 'warn',
      note: `7-day average from ${logged.length} logged day${logged.length === 1 ? '' : 's'}.`,
    });
  } else out.push(missing('Daily deficit', 'Log meals for a few days to see your deficit.'));
  out.push(protein(i));
  out.push(steps(i));
  const waist = trend(i.measurements, 'waist_cm');
  if (waist && waist.change !== null) {
    const d = i.units === 'kg' ? waist.change! : waist.change! / 2.54;
    out.push({ label: 'Waist', value: `${d > 0 ? '+' : ''}${d.toFixed(1)} ${i.units === 'kg' ? 'cm' : 'in'}`, target: null, status: d <= 0 ? 'good' : 'warn', note: `Change since ${waist.since}. A shrinking waist means fat is coming off, even when the scale stalls.` });
  } else out.push(missing('Waist', 'Measure your waist on the Body screen every couple of weeks.'));
  return out;
}

function health(i: FocusInput): FocusMetric[] {
  const out: FocusMetric[] = [steps(i)];
  const mins = i.cardio ? i.cardio.sports.reduce((s, x) => s + x.totals4w.minutes, 0) / 4 : null;
  out.push(
    mins !== null
      ? { label: 'Cardio minutes per week', value: String(Math.round(mins)), target: '150+', status: mins >= 150 ? 'good' : 'warn', note: 'Health guidelines suggest at least 150 minutes of moderate cardio a week (4-week average).' }
      : missing('Cardio minutes per week', 'Cardio comes from Garmin.'),
  );
  out.push(gymSessions(i, 2));
  const rhr = (i.wellness?.days ?? []).map((d) => d.restingHR).filter((v): v is number => !!v);
  if (rhr.length > 3) {
    const last = rhr.at(-1)!;
    const base = avg(rhr.slice(0, -1))!;
    out.push({ label: 'Resting heart rate', value: `${last} bpm`, target: null, status: last - base >= 5 ? 'warn' : 'good', note: `3-week average ${Math.round(base)}. Lower over months means fitter; 5+ above average can mean stress, illness or poor recovery.` });
  }
  const sleep = (i.wellness?.sleep ?? []).slice(-7);
  const sa = avg(sleep.map((s) => s.hours));
  out.push(
    sa !== null
      ? { label: 'Sleep', value: `${sa.toFixed(1)} h`, target: '7–9 h', status: sa >= 7 ? 'good' : 'warn', note: `Average of the last ${sleep.length} nights.` }
      : missing('Sleep', 'Wear your watch to bed to track sleep.'),
  );
  return out;
}

const BUILDERS: Record<FocusId, (i: FocusInput) => FocusMetric[]> = { endurance, speed, swim, strength, muscle, fatloss, health };

export function focusMetrics(id: FocusId, input: FocusInput): FocusMetric[] {
  return BUILDERS[id](input);
}

/** Which Training tab and cardio sport to show first for the user's focus. */
export function preferredTraining(ids: FocusId[]): { tab: 'gym' | 'cardio'; sport: SportStats['sport'] | null } {
  const first = ids[0];
  if (first === 'endurance' || first === 'speed') return { tab: 'cardio', sport: 'running' };
  if (first === 'swim') return { tab: 'cardio', sport: 'swimming' };
  return { tab: 'gym', sport: ids.includes('swim') ? 'swimming' : ids.includes('endurance') || ids.includes('speed') ? 'running' : null };
}
