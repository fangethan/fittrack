import type { CardioSummary, CoachReport, CoachRequest, RecordsSummary, Wellness } from './coach-types';
import type { BackupData, BackupInfo } from './backup';
import type { AiModel, MealItem, SavedFood } from './db';
import type { DayResponse } from './day';
import type { ImportedWorkout } from './hevyCsv';
import type { TrainingSummary } from './training';

const API_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:8787';
// Shared secret so random people can't use up your AI quota or read your data through the server.
// It ships inside the app bundle, so it's fine for a personal build, not for a public release.
const APP_TOKEN = process.env.EXPO_PUBLIC_APP_TOKEN ?? '';

const tzOffset = () => new Date().getTimezoneOffset();

/** Shown when the phone can't reach the server, e.g. away from home Wi-Fi without Tailscale. */
export const OFFLINE_MESSAGE = "Can't reach your FitTrack server. Check that your Mac is on, awake and plugged in, and that Tailscale is connected on this phone.";

/** Ordinary requests give up after this long; AI requests get longer (the server allows itself about a minute). */
const TIMEOUT_MS = 15_000;
const AI_TIMEOUT_MS = 60_000; // the server gives up after 55 s, so the phone never needs longer

/** How long the quick "is the server there?" check waits. Over Tailscale a healthy answer takes well under a second. */
const REACH_TIMEOUT_MS = 5_000;

/**
 * Before a long AI request, check in a few seconds that the server answers at all. Without this, a sleeping Mac or a
 * disconnected Tailscale left the phone waiting the full 90 s AI timeout before saying it couldn't connect.
 */
async function ensureReachable() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REACH_TIMEOUT_MS);
  try {
    const res = await fetch(`${API_URL}/health`, { signal: controller.signal });
    if (!res.ok) throw new Error('unhealthy');
  } catch {
    throw new Error(OFFLINE_MESSAGE);
  } finally {
    clearTimeout(timer);
  }
}

async function call<T>(path: string, init?: { method?: string; body?: unknown; timeoutMs?: number }): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), init?.timeoutMs ?? TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method: init?.method ?? 'GET',
      headers: {
        Authorization: `Bearer ${APP_TOKEN}`,
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: init?.body ? JSON.stringify(init.body) : undefined,
      signal: controller.signal,
    });
  } catch {
    // Timed out, or no route to the server at all.
    throw new Error(OFFLINE_MESSAGE);
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const body = (await res.json()) as { error?: string; resetsAt?: number | null };
      msg = body.error ?? msg;
      if (body.resetsAt) msg += ` It comes back at ${fmtTime(body.resetsAt)}.`;
    } catch {}
    throw new Error(msg);
  }
  return res.json();
}

export type { AiModel };
/** Which model answered; `flashBackAt` is when Flash's quota returns if it's used up. */
export type AiInfo = { model: AiModel; fellBack: boolean; fallbackReason?: 'quota' | 'slow' | null; flashBackAt: number | null };
export const MODEL_LABEL: Record<AiModel, string> = { flash: 'Gemini Flash', 'flash-lite': 'Gemini Flash-Lite' };

export const fmtTime = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/** One line saying which model answered, e.g. after Flash ran out for the day. */
export function aiNote(ai: AiInfo | undefined): string | null {
  if (!ai) return null;
  if (ai.fellBack && ai.fallbackReason === 'slow') return `Answered by ${MODEL_LABEL[ai.model]}: Flash was busy or too slow just now.`;
  if (ai.fellBack)
    return `Answered by ${MODEL_LABEL[ai.model]}: Flash's free daily limit is used up${ai.flashBackAt ? ` until ${fmtTime(ai.flashBackAt)}` : ' for now'}.`;
  return `Answered by ${MODEL_LABEL[ai.model]}.`;
}

export type MealAnalysis = { label: string; items: MealItem[]; notes: string; ai?: AiInfo };

export const analyzeMealPhoto = async (imageBase64: string, hint: string | undefined, savedFoods: SavedFood[], model: AiModel) => {
  await ensureReachable();
  return call<MealAnalysis>('/v1/meals/analyze', { method: 'POST', body: { imageBase64, mediaType: 'image/jpeg', hint, savedFoods, model }, timeoutMs: AI_TIMEOUT_MS });
};

export const estimateMealText = async (text: string, savedFoods: SavedFood[], model: AiModel) => {
  await ensureReachable();
  return call<MealAnalysis>('/v1/meals/estimate-text', { method: 'POST', body: { text, savedFoods, model }, timeoutMs: AI_TIMEOUT_MS });
};

export const fetchTrainingSummary = (weeks = 8) => call<TrainingSummary>(`/v1/training/summary?weeks=${weeks}&tzOffset=${tzOffset()}`);
/** Gym stats from workouts imported from a Hevy export (sent from the phone; nothing is stored on the server). */
export const fetchImportedSummary = (workouts: ImportedWorkout[], weeks = 8) =>
  call<TrainingSummary>('/v1/training/summary-imported', { method: 'POST', body: { workouts, weeks, tzOffset: tzOffset() } });
export const fetchCardioSummary = (weeks = 8) => call<CardioSummary>(`/v1/cardio/summary?weeks=${weeks}&tzOffset=${tzOffset()}`);
export const fetchGarminDaily = (days: number) => call<Wellness['days']>(`/v1/garmin/daily?days=${days}&tzOffset=${tzOffset()}`);
export const fetchGarminWeights = (days: number) =>
  call<{ date: string; kg: number; bodyFat?: number | null }[]>(`/v1/garmin/weights?days=${Math.min(days, 366)}&tzOffset=${tzOffset()}`);
export const fetchWellness = (days = 21) => call<Wellness>(`/v1/garmin/wellness?days=${days}&tzOffset=${tzOffset()}`);

/** Today's AI calls per model (Pacific day, when Gemini's free quotas reset). */
export type AiUsage = { day: string; models: Partial<Record<AiModel, { calls: number; ok: number; failed: number }>> };
export type ServerStatus = { hevy: boolean; garmin: boolean; ai: boolean; flashExhaustedUntil?: number | null; aiUsage?: AiUsage; flashDailyLimit?: number };
let statusCache: Promise<ServerStatus> | null = null;
/** Which integrations the server has keys for. Cached (pass `fresh` to re-check); a failed check is retried next time. */
export function fetchStatus(fresh = false) {
  if (fresh) statusCache = null;
  statusCache ??= call<ServerStatus>('/v1/status').catch((e) => {
    statusCache = null;
    throw e;
  });
  return statusCache;
}

export const requestCoaching = async (req: Omit<CoachRequest, 'tzOffset'>) => {
  await ensureReachable();
  return call<CoachReport>('/v1/coach', { method: 'POST', body: { ...req, tzOffset: tzOffset() }, timeoutMs: AI_TIMEOUT_MS });
};

/** Asks the server to drop its cached Garmin data, so the next loads fetch fresh numbers. */
export const syncNow = () => call<{ garmin: boolean; cleared: boolean; syncedAt: number }>('/v1/sync', { method: 'POST' });

/** Garmin activities and Hevy (Pro) workouts on one local day, YYYY-MM-DD. */
export const fetchDay = (date: string) => call<DayResponse>(`/v1/day?date=${date}&tzOffset=${tzOffset()}`);
/** Best runs, swims, rides and step days from Garmin, plus totals for badges. */
export const fetchRecords = () => call<RecordsSummary>(`/v1/records?tzOffset=${tzOffset()}`);

// ---------- Backups (kept on the server; see lib/backup.ts) ----------

const BACKUP_TIMEOUT_MS = 60_000;
export const uploadBackup = (data: BackupData) => call<BackupInfo>('/v1/backup', { method: 'POST', body: data, timeoutMs: BACKUP_TIMEOUT_MS });
export const listBackups = () => call<BackupInfo[]>('/v1/backups');
export const fetchBackup = (name: string) => call<BackupData>(`/v1/backups/${encodeURIComponent(name)}`, { timeoutMs: BACKUP_TIMEOUT_MS });
