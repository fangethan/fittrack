import type { CardioSummary, CoachReport, CoachRequest, Wellness } from './coach-types';
import type { MealItem, SavedFood } from './db';
import type { TrainingSummary } from './training';

const API_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:8787';
// Shared secret so random people can't spend your Claude credits through the server.
// It ships inside the app bundle, so it's fine for a personal build, not for a public release.
const APP_TOKEN = process.env.EXPO_PUBLIC_APP_TOKEN ?? '';

const tzOffset = () => new Date().getTimezoneOffset();

async function call<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    method: init?.method ?? 'GET',
    headers: {
      Authorization: `Bearer ${APP_TOKEN}`,
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: init?.body ? JSON.stringify(init.body) : undefined,
  });
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      msg = (await res.json()).error ?? msg;
    } catch {}
    throw new Error(msg);
  }
  return res.json();
}

export type MealAnalysis = { label: string; items: MealItem[]; notes: string };

export const analyzeMealPhoto = (imageBase64: string, hint: string | undefined, savedFoods: SavedFood[]) =>
  call<MealAnalysis>('/v1/meals/analyze', { method: 'POST', body: { imageBase64, mediaType: 'image/jpeg', hint, savedFoods } });

export const estimateMealText = (text: string, savedFoods: SavedFood[]) =>
  call<MealAnalysis>('/v1/meals/estimate-text', { method: 'POST', body: { text, savedFoods } });

export const fetchTrainingSummary = (weeks = 8) => call<TrainingSummary>(`/v1/training/summary?weeks=${weeks}&tzOffset=${tzOffset()}`);
export const fetchCardioSummary = (weeks = 8) => call<CardioSummary>(`/v1/cardio/summary?weeks=${weeks}&tzOffset=${tzOffset()}`);
export const fetchGarminDaily = (days: number) => call<Wellness['days']>(`/v1/garmin/daily?days=${days}&tzOffset=${tzOffset()}`);
export const fetchGarminWeights = (days: number) =>
  call<{ date: string; kg: number }[]>(`/v1/garmin/weights?days=${Math.min(days, 366)}&tzOffset=${tzOffset()}`);
export const fetchWellness = (days = 21) => call<Wellness>(`/v1/garmin/wellness?days=${days}&tzOffset=${tzOffset()}`);

let statusCache: Promise<{ hevy: boolean; garmin: boolean }> | null = null;
/** Which integrations the server has keys for. Cached; a failed check is retried next time. */
export function fetchStatus() {
  statusCache ??= call<{ hevy: boolean; garmin: boolean }>('/v1/status').catch((e) => {
    statusCache = null;
    throw e;
  });
  return statusCache;
}

export const requestCoaching = (req: Omit<CoachRequest, 'tzOffset'>) =>
  call<CoachReport>('/v1/coach', { method: 'POST', body: { ...req, tzOffset: tzOffset() } });
