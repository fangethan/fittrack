// Google Gemini calls that must return JSON. Free tier friendly:
// "flash" tries Gemini Flash first and drops to Flash-Lite once Flash's daily free quota is used up.
import { GoogleGenAI } from '@google/genai';

import { countAiCall, log } from './log.js';

export type ModelPref = 'flash' | 'flash-lite';
export const MODEL_IDS: Record<ModelPref, string> = {
  flash: 'gemini-3.8-flash',
  'flash-lite': 'gemini-3.5-flash-lite',
};

export type Effort = 'low' | 'medium' | 'high';
export type Part = { type: 'text'; text: string } | { type: 'image'; data: string; mime_type: string };

export const aiEnabled = () => !!process.env.GEMINI_API_KEY;

/** The model returned no answer (e.g. a safety block). */
export class RefusedError extends Error {}

/** Every allowed model is out of free quota. `resetsAt` is when the daily quota comes back (ms). */
export class QuotaError extends Error {
  constructor(
    message: string,
    public resetsAt: number | null,
  ) {
    super(message);
  }
}

export type GenerateRequest = { model: string; system: string; input: Part[]; schema: Record<string, unknown>; effort: Effort; timeoutMs: number; signal?: AbortSignal };
/** Returns the model's text output, or null when it gave none. */
export type Generate = (req: GenerateRequest) => Promise<string | null>;

let client: GoogleGenAI | null = null;
const geminiGenerate: Generate = async (req) => {
  client ??= new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  const res = await client.interactions.create({
    model: req.model,
    system_instruction: req.system,
    // The stable (v1) API takes a list of steps; raw content parts are only accepted on v1beta.
    input: [{ type: 'user_input', content: req.input }],
    response_format: { type: 'text', mime_type: 'application/json', schema: req.schema },
    generation_config: { thinking_level: req.effort },
    store: false, // don't keep meals and health data on Google's side
  }, {
    signal: req.signal, // cancels the request (and any SDK retry) when our deadline passes
    // The SDK retries 429s with backoff by default, which can stall a request for minutes and hides
    // "quota used up" from the fallback below. Only retry server hiccups, once, quickly.
    retry_codes: ['5XX'],
    retries: { strategy: 'attempt-count-backoff', maxRetries: 1, backoff: { initialInterval: 500, maxInterval: 1000, maxElapsedTime: 3000 }, retryConnectionErrors: true },
  });
  return res.output_text?.trim() || null;
};

let generate: Generate = geminiGenerate;
/** Tests swap in a fake model. */
export function setGenerator(g: Generate | null) {
  generate = g ?? geminiGenerate;
}

/** Gemini's free daily quotas reset at midnight US Pacific time. */
export function nextPacificMidnight(now = Date.now()): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Los_Angeles',
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
      .formatToParts(now)
      .map((p) => [p.type, Number(p.value)]),
  );
  // Pacific wall-clock time read as if it were UTC, minus the real time, gives the Pacific UTC offset.
  const wall = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  const offset = wall - Math.floor(now / 1000) * 1000;
  return Date.UTC(parts.year, parts.month - 1, parts.day + 1) - offset;
}

function errorText(e: unknown): string {
  if (!(e instanceof Error)) return String(e);
  const extra = (e as { error?: unknown; body?: unknown }).error ?? (e as { body?: unknown }).body;
  return `${e.message} ${extra ? JSON.stringify(extra) : ''}`;
}
/** Phones give up on a request after about 60 s, so the whole AI call (Flash, then maybe Flash-Lite) must fit in this. */
export const TOTAL_BUDGET_MS = 55_000;
/**
 * How long Flash gets before Flash-Lite takes over (Flash's free tier can be overloaded at busy times).
 * Typed meals are quick when Flash is healthy; photos and coaching (more thinking) get longer.
 */
export const FLASH_TIMEOUT_MS: Record<Effort, number> = { low: 15_000, medium: 20_000, high: 35_000 };
const isTimeout = (e: unknown) => e instanceof Error && (/timeout|abort/i.test(e.name) || /timed? ?out|aborted/i.test(e.message));

class DeadlineError extends Error {
  name = 'TimeoutError';
}
/** Run a model call with a hard deadline: the call is cancelled and the promise rejects when time is up. */
async function withDeadline<T>(ms: number, run: (signal: AbortSignal) => Promise<T>, outer?: AbortSignal): Promise<T> {
  const ac = new AbortController();
  outer?.addEventListener('abort', () => ac.abort(), { once: true });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      ac.abort();
      reject(new DeadlineError(`Timed out after ${ms} ms`));
    }, Math.max(1, ms));
  });
  try {
    return await Promise.race([run(ac.signal), deadline]);
  } finally {
    clearTimeout(timer);
  }
}
/** Google is overloaded or had a hiccup ("high demand", 500/503/504). */
const isBusy = (e: unknown) => [500, 503, 504].includes((e as { status?: number })?.status ?? 0) || /high demand|overloaded|UNAVAILABLE/i.test(errorText(e));
const isQuota = (e: unknown) => (e as { status?: number })?.status === 429 || /RESOURCE_EXHAUSTED/.test(errorText(e));
/** Daily quota (vs. the per-minute one, which clears within a minute). */
const isDaily = (e: unknown) => /PerDay|per day|daily/i.test(errorText(e));

/** Flash's daily quota is spent until this time, so skip straight to Flash-Lite (failed calls count against quota too). */
let flashOutUntil = 0;
export const flashExhaustedUntil = () => (Date.now() < flashOutUntil ? flashOutUntil : null);
/**
 * After Flash is slow or overloaded, skip it for this long. Free-tier Flash tends to stay busy for a while, and waiting
 * 15-25 s for it to fail on every meal is what made estimates slow.
 */
export const FLASH_BUSY_SKIP_MS = 15 * 60 * 1000;
/** Pause before retrying a model that said it was busy. Tests set it to 0. */
export let RETRY_PAUSE_MS = 1_500;
export const setRetryPause = (ms: number) => (RETRY_PAUSE_MS = ms);
let flashBusyUntil = 0;
export function resetQuotaState() {
  flashOutUntil = 0;
  flashBusyUntil = 0;
}

/** `flashBackAt`: when Flash's daily quota returns, if it's currently used up. */
export type FallbackReason = 'quota' | 'slow' | null;
export type AiResult = { data: unknown; model: ModelPref; fellBack: boolean; fallbackReason: FallbackReason; flashBackAt: number | null };

export async function structuredCall(opts: {
  system: string;
  input: Part[];
  schema: Record<string, unknown>;
  effort: Effort;
  prefer: ModelPref;
  /**
   * Start Flash-Lite at the same time as Flash, so if Flash is slow its answer is already waiting instead of starting
   * from zero. Costs one extra Flash-Lite call per request (its free limit is large); used for photos, where waiting hurts.
   */
  hedge?: boolean;
}): Promise<AiResult> {
  const start = Date.now();
  const flashOut = opts.prefer === 'flash' && Date.now() < flashOutUntil;
  const flashBusy = opts.prefer === 'flash' && !flashOut && Date.now() < flashBusyUntil;
  // While Flash is in its busy pause, Flash-Lite goes first but Flash is still a backup: if Flash-Lite is busy too,
  // Flash may well have recovered, and trying it beats an error.
  const order: ModelPref[] =
    opts.prefer !== 'flash' || flashOut ? ['flash-lite'] : flashBusy ? ['flash-lite', 'flash'] : ['flash', 'flash-lite'];
  let reason: FallbackReason = flashOut ? 'quota' : flashBusy ? 'slow' : null;
  let retried = false;
  let early: { promise: Promise<string | null>; t0: number; ac: AbortController } | null = null;
  const call = (model: ModelPref, timeoutMs: number, outer?: AbortSignal) =>
    withDeadline(
      timeoutMs,
      (signal) => generate({ model: MODEL_IDS[model], system: opts.system, input: opts.input, schema: opts.schema, effort: opts.effort, timeoutMs, signal }),
      outer,
    );
  for (let i = 0; i < order.length; i++) {
    const model = order[i];
    const isLast = i === order.length - 1;
    let text: string | null;
    const left = TOTAL_BUDGET_MS - (Date.now() - start);
    if (left < 2_000) throw new QuotaError('The AI took too long to answer. Try again in a moment.', null);
    const timeoutMs = !isLast ? Math.min(FLASH_TIMEOUT_MS[opts.effort], left) : left;
    let t0 = Date.now();
    if (opts.hedge && model === 'flash' && order[i + 1] === 'flash-lite' && !early) {
      const ac = new AbortController();
      const promise = call('flash-lite', left, ac.signal);
      promise.catch(() => {}); // looked at only if Flash doesn't answer
      early = { promise, t0, ac };
    }
    try {
      if (model === 'flash-lite' && early) {
        t0 = early.t0;
        const p = early.promise;
        early = null;
        text = await p;
      } else text = await call(model, timeoutMs);
      countAiCall(model, true);
      log('ai', { model, effort: opts.effort, ms: Date.now() - t0, outcome: text ? 'ok' : 'empty' });
    } catch (e) {
      const outcome = isTimeout(e) ? 'timeout' : isBusy(e) ? 'busy' : isQuota(e) ? (isDaily(e) ? 'quota-daily' : 'quota-minute') : 'error';
      countAiCall(model, false);
      log('ai', { model, effort: opts.effort, ms: Date.now() - t0, outcome });
      if (isTimeout(e) || isBusy(e)) {
        if (model === 'flash') flashBusyUntil = Date.now() + FLASH_BUSY_SKIP_MS; // the next few minutes try Flash-Lite first
        if (!isLast) {
          if (model === 'flash') reason = 'slow';
          continue; // the other model answers this one
        }
        // Google's "busy" usually clears within seconds: one more go at the same model if there's time.
        if (isBusy(e) && !retried && TOTAL_BUDGET_MS - (Date.now() - start) > 15_000) {
          retried = true;
          await new Promise((r) => setTimeout(r, RETRY_PAUSE_MS));
          i--;
          continue;
        }
        throw new QuotaError(
          isBusy(e) ? 'Google Gemini is busy right now. Try again in a moment.' : 'The AI took too long to answer. Try again in a moment.',
          null,
        );
      }
      if (!isQuota(e)) throw e;
      const daily = isDaily(e);
      if (model === 'flash') {
        if (daily) flashOutUntil = nextPacificMidnight();
        if (!isLast) {
          reason = 'quota';
          continue; // per-minute or daily: this request goes to Flash-Lite
        }
        // Flash was only the backup because Flash-Lite was busy, so busy is the real story.
        throw new QuotaError('Google Gemini is busy right now. Try again in a moment.', null);
      }
      throw new QuotaError(
        daily
          ? "Today's free AI limit is used up (midnight US Pacific reset)."
          : 'Too many AI requests in the last minute. Wait a moment and try again.',
        daily ? nextPacificMidnight() : null,
      );
    }
    if (model === 'flash') flashBusyUntil = 0; // Flash answered: back to trying it first
    if (early) {
      // Flash answered first: drop the Flash-Lite backup (Google still counts the request).
      early.ac.abort();
      countAiCall('flash-lite', false);
      log('ai', { model: 'flash-lite', effort: opts.effort, ms: Date.now() - early.t0, outcome: 'cancelled' });
      early = null;
    }
    if (!text) throw new RefusedError('The AI returned no answer for this (it may have been blocked). Try again or enter it manually.');
    const fellBack = opts.prefer === 'flash' && model !== 'flash';
    return { data: JSON.parse(text), model, fellBack, fallbackReason: fellBack ? reason : null, flashBackAt: flashExhaustedUntil() };
  }
  throw new Error('unreachable');
}
