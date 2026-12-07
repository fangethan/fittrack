// Garmin Connect Personal API client.
// Docs: https://developer.garmin.com/gc-developer-program/personal/personal-api/
// Swagger: https://developer.garmin.com/gc-developer-program/personal/swagger-docs/
//
// Your personal API key (Garmin Connect web → Settings → Personal API Key) is exchanged for a
// 24-hour OAuth2 access token. No refresh tokens: we just request a new one.

const BASE = 'https://personal.connectapi.garmin.com';

/**
 * How long to keep a Garmin response. Anything that includes today changes as the watch syncs, so it's
 * only kept for a minute; past days don't change, so they're kept longer. (endDate is the user's local
 * date; comparing against yesterday in UTC covers every timezone.)
 */
export function cacheTtl(endDate: string, pastTtlMs: number, now = Date.now()): number {
  const yesterdayUtc = new Date(now - 86_400_000).toISOString().slice(0, 10);
  return endDate >= yesterdayUtc ? 60_000 : pastTtlMs;
}

export class GarminError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** Subset of SummarizedActivityDTO we use. Distances in meters, durations in seconds, speeds in m/s. */
export type GarminActivity = {
  activityId: number;
  activityName: string | null;
  startTimeLocal: string; // "yyyy-MM-dd HH:mm:ss", user's local time
  activityType: { typeKey: string; parentTypeId?: number };
  distance: number | null;
  duration: number | null;
  movingDuration: number | null;
  averageSpeed: number | null;
  averageHR: number | null;
  maxHR: number | null;
  calories: number | null;
  elevationGain: number | null;
  averageRunningCadenceInStepsPerMinute: number | null;
  averageSwolf: number | null;
  averageSwimCadenceInStrokesPerMinute: number | null;
  poolLength: number | null; // centimeters
  activeLengths: number | null;
  strokes: number | null;
  aerobicTrainingEffect: number | null;
  anaerobicTrainingEffect: number | null;
  activityTrainingLoad: number | null;
  vO2MaxValue: number | null;
  /** Seconds spent in each of Garmin's 5 heart-rate zones. */
  hrTimeInZone_1?: number | null;
  hrTimeInZone_2?: number | null;
  hrTimeInZone_3?: number | null;
  hrTimeInZone_4?: number | null;
  hrTimeInZone_5?: number | null;
};

export type GarminDaily = {
  date: string; // YYYY-MM-DD
  burnedActive: number | null;
  burnedResting: number | null;
  restingHR: number | null;
  steps: number | null;
  stepGoal: number | null;
};

type DailySummaryV2 = {
  calendarDate: string;
  calories?: { burnedResting?: number | null; burnedActive?: number | null; burnedTotal?: number | null } | null;
  heartRate?: { restingValue?: number | null } | null;
  movement?: { steps?: { value?: number | null; goal?: number | null } | null } | null;
};

const toDaily = (d: DailySummaryV2): GarminDaily => ({
  date: d.calendarDate,
  burnedActive: d.calories?.burnedActive ?? null,
  burnedResting: d.calories?.burnedResting ?? null,
  restingHR: d.heartRate?.restingValue ?? null,
  steps: d.movement?.steps?.value ?? null,
  stepGoal: d.movement?.steps?.goal ?? null,
});

export type Wellness = {
  days: GarminDaily[];
  vo2max: { date: string; value: number }[];
  hrv: { date: string; lastNightAvg: number | null; weeklyAvg: number | null; status: string | null }[];
  sleep: { date: string; hours: number; score: number | null }[];
};

/**
 * Garmin answers the token request with the bare JWT as plain text. Also accept a JSON body
 * ({access_token, expires_in}) in case that changes. Expiry comes from the JWT's `exp` claim.
 */
export function parseToken(raw: string): { value: string; expiresAt: number } {
  const text = raw.trim();
  let value = text.replace(/^"|"$/g, '');
  let expiresIn: number | null = null;
  if (text.startsWith('{')) {
    const body = JSON.parse(text) as Record<string, unknown>;
    value = String(body.access_token ?? body.accessToken ?? body.token ?? '');
    if (body.expires_in ?? body.expiresIn) expiresIn = Number(body.expires_in ?? body.expiresIn);
  }
  if (!value) throw new GarminError('Garmin token response had no access token.', 502);
  let expiresAt = Date.now() + (expiresIn ?? 24 * 3600) * 1000;
  if (expiresIn === null) {
    try {
      const claims = JSON.parse(Buffer.from(value.split('.')[1], 'base64url').toString()) as { exp?: number };
      if (claims.exp) expiresAt = claims.exp * 1000;
    } catch {
      // not a JWT: keep the 24h default
    }
  }
  return { value, expiresAt };
}

export class GarminClient {
  private token: { value: string; expiresAt: number } | null = null;
  private cache = new Map<string, { at: number; data: unknown }>();

  private lastClear = 0;

  constructor(private apiKey: string) {}

  /**
   * Forgets cached Garmin answers so the next requests fetch fresh data (the app's sync button).
   * Ignored within 5 s of the last clear, so several screens or repeated taps can't run into Garmin's rate limit.
   */
  clearCache(now = Date.now()): boolean {
    if (now - this.lastClear < 5_000) return false; // several screens asking at once
    this.lastClear = now;
    this.cache.clear();
    return true;
  }

  private async accessToken(): Promise<string> {
    if (this.token && this.token.expiresAt - Date.now() > 60 * 60_000) return this.token.value;
    const res = await fetch(`${BASE}/personalapitoken-service/personal-api/personal-api-key/token`, {
      method: 'POST',
      headers: { Authorization: `ApiKey ${this.apiKey}` },
    });
    if (res.status === 401 || res.status === 403)
      throw new GarminError('Garmin rejected the personal API key. It may have expired; create a new one in Garmin Connect.', res.status);
    if (!res.ok) throw new GarminError(`Garmin token request failed: ${res.status}`, res.status);
    this.token = parseToken(await res.text());
    return this.token.value;
  }

  private async get<T>(path: string, ttlMs = 5 * 60_000): Promise<T | null> {
    const hit = this.cache.get(path);
    if (hit && Date.now() - hit.at < ttlMs) return hit.data as T;
    const doFetch = async () =>
      fetch(`${BASE}${path}`, { headers: { Authorization: `Bearer ${await this.accessToken()}`, accept: 'application/json' } });
    let res = await doFetch();
    if (res.status === 401) {
      this.token = null; // token revoked or expired early: retry once with a fresh one
      res = await doFetch();
    }
    if (res.status === 204) {
      this.cache.set(path, { at: Date.now(), data: null }); // "no data" is an answer too; don't re-ask every time
      return null;
    }
    if (res.status === 429) throw new GarminError('Garmin rate limit hit; try again later.', 429);
    if (!res.ok) throw new GarminError(`Garmin ${path.split('?')[0]} failed: ${res.status}`, res.status);
    const data = (await res.json()) as T;
    this.cache.set(path, { at: Date.now(), data });
    return data;
  }

  /** Activities whose local start date is within [startDate, endDate] (YYYY-MM-DD), newest first. */
  async activities(startDate: string, endDate: string): Promise<GarminActivity[]> {
    const out: GarminActivity[] = [];
    for (let start = 0; start < 2000; start += 99) {
      const page =
        (await this.get<GarminActivity[]>(
          `/activitylist-service/activities/search/activities?startDate=${startDate}&endDate=${endDate}&start=${start}&limit=99`,
          cacheTtl(endDate, 5 * 60_000),
        )) ?? [];
      out.push(...page);
      if (page.length < 99) break;
    }
    return out;
  }

  /** Latest weigh-in per day, oldest first. Used instead of Apple Health when HealthKit is off. */
  async weights(startDate: string, endDate: string): Promise<{ date: string; kg: number; bodyFat: number | null }[]> {
    const res = await this.get<{
      dailyWeightSummaries?: { summaryDate: string; latestWeight?: { weight?: number | null; bodyFat?: number | null } | null }[];
    }>(`/weight-service/weight/range/${startDate}/${endDate}`, cacheTtl(endDate, 30 * 60_000));
    return (res?.dailyWeightSummaries ?? [])
      .filter((d) => d.latestWeight?.weight)
      .map((d) => {
        const w = d.latestWeight!.weight!;
        // The spec says kilograms; older Garmin endpoints used grams, so convert if it's clearly grams.
        // Body fat % comes from a smart scale (e.g. Garmin Index); null when weight was entered by hand.
        return { date: d.summaryDate, kg: w > 500 ? w / 1000 : w, bodyFat: d.latestWeight!.bodyFat ?? null };
      })
      .sort((a, b) => a.date.localeCompare(b.date));
  }

  /** Calories burned + resting HR per day. Garmin allows up to 1 year per request. */
  async daily(startDate: string, endDate: string): Promise<GarminDaily[]> {
    const summaries = await this.get<{ data: DailySummaryV2[] }>(
      `/usersummary-service/v2/dailysummaries?startDate=${startDate}&endDate=${endDate}`,
      cacheTtl(endDate, 30 * 60_000),
    );
    return (summaries?.data ?? []).map(toDaily);
  }

  async wellness(startDate: string, endDate: string): Promise<Wellness> {
    const [summaries, maxmet, hrv, sleep] = await Promise.all([
      this.get<{ data: DailySummaryV2[] }>(`/usersummary-service/v2/dailysummaries?startDate=${startDate}&endDate=${endDate}`, cacheTtl(endDate, 5 * 60_000)),
      this.get<{ generic?: { calendarDate: string; vo2MaxValue?: number; vo2MaxPreciseValue?: number } }[]>(
        `/metrics-service/metrics/maxmet/daily/${startDate}/${endDate}`,
        cacheTtl(endDate, 5 * 60_000),
      ).catch(() => null),
      this.get<{ hrvSummaries?: { calendarDate: string; lastNightAvg?: number; weeklyAvg?: number; status?: string }[] }>(
        `/hrv-service/hrv/daily/${startDate}/${endDate}`,
        cacheTtl(endDate, 5 * 60_000),
      ).catch(() => null),
      this.get<{ calendarDate: string; sleepTimeSeconds?: number; sleepScores?: { overall?: { value?: number } } }[]>(
        `/sleep-service/sleep/dailySleepSummariesByDate?startDate=${startDate}&endDate=${endDate}`,
        cacheTtl(endDate, 5 * 60_000),
      ).catch(() => null),
    ]);
    return {
      days: (summaries?.data ?? []).map(toDaily),
      vo2max: (maxmet ?? [])
        .filter((m) => m.generic && (m.generic.vo2MaxPreciseValue ?? m.generic.vo2MaxValue))
        .map((m) => ({ date: m.generic!.calendarDate, value: (m.generic!.vo2MaxPreciseValue ?? m.generic!.vo2MaxValue)! })),
      hrv: (hrv?.hrvSummaries ?? []).map((h) => ({
        date: h.calendarDate,
        lastNightAvg: h.lastNightAvg ?? null,
        weeklyAvg: h.weeklyAvg ?? null,
        status: h.status ?? null,
      })),
      sleep: (sleep ?? [])
        .filter((s) => s.sleepTimeSeconds)
        .map((s) => ({ date: s.calendarDate, hours: (s.sleepTimeSeconds ?? 0) / 3600, score: s.sleepScores?.overall?.value ?? null })),
    };
  }
}
