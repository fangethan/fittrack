// Labels and advice for the run analysis computed on the server (server/src/runs.ts).

import type { RunInfo, RunType } from './coach-types';
import { fmtDistance, type Units } from './units';

export const RUN_TYPE: Record<RunType, { label: string; emoji: string; what: string }> = {
  easy: { label: 'Easy', emoji: '🌱', what: 'Conversational, zones 1–2. Builds the aerobic engine and lets you recover.' },
  moderate: { label: 'Grey zone', emoji: '⚠️', what: 'Mostly zone 3: too hard to recover from, too easy to make you faster.' },
  tempo: { label: 'Tempo', emoji: '🔥', what: 'Comfortably hard, zone 4. Raises the pace you can hold before fatigue builds fast.' },
  interval: { label: 'Intervals', emoji: '⚡', what: 'Hard repeats with rest, zone 5. Builds VO₂ max and speed.' },
  long: { label: 'Long run', emoji: '🏔️', what: 'Your longest run of the week, mostly conversational. Builds endurance.' },
  unrated: { label: 'Run', emoji: '🏃', what: 'No heart-rate zones recorded, so the kind of run is unknown.' },
};

/** Short warnings for one run, e.g. grey-zone drift and a distance spike. */
export function runWarnings(run: RunInfo | null | undefined, u: Units): string[] {
  if (!run) return [];
  const out: string[] = [];
  if (run.grey)
    out.push(
      run.type === 'long'
        ? 'This long run drifted into zone 3+ for half of it. Slow down so long runs stay conversational.'
        : 'Grey zone: mostly zone 3. Easy runs should feel conversational; slow down so your hard sessions count.',
    );
  if (run.spike)
    out.push(
      `${run.spike.pct}% longer than your longest run in the 30 days before (${fmtDistance(run.spike.prevLongestM, u)}). Big single-run jumps are linked to more overuse injuries; build long runs up about 10% at a time.`,
    );
  return out;
}
