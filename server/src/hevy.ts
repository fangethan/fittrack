// Minimal Hevy API client. Spec: https://developers.hevy.com/openapi.json
// Personal API key (Hevy Pro) from https://developers.hevy.com/api-key, sent as the `api-key` header.

const BASE = 'https://api.hevyapp.com';

export type SetType = 'warmup' | 'normal' | 'failure' | 'dropset';

export type HevySet = {
  index: number;
  type: SetType;
  weight_kg: number | null;
  reps: number | null;
  distance_meters: number | null;
  duration_seconds: number | null;
  rpe: number | null;
};

export type HevyExercise = {
  index: number;
  title: string;
  exercise_template_id: string;
  superset_id: number | null;
  sets: HevySet[];
};

export type HevyWorkout = {
  id: string;
  title: string;
  start_time: string;
  end_time: string;
  exercises: HevyExercise[];
};

export type ExerciseTemplate = {
  id: string;
  title: string;
  type: string; // weight_reps, reps_only, bodyweight_reps, duration, distance_duration, ...
  primary_muscle_group: string;
  secondary_muscle_groups: string[];
  equipment: string;
  is_custom: boolean;
};

export class HevyError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export class HevyClient {
  private templates = new Map<string, ExerciseTemplate>();
  private workoutCache: { since: number; at: number; workouts: HevyWorkout[] } | null = null;

  constructor(private apiKey: string) {}

  private async get<T>(path: string): Promise<T> {
    const res = await fetch(`${BASE}${path}`, { headers: { 'api-key': this.apiKey, accept: 'application/json' } });
    if (res.status === 429) throw new HevyError('Hevy rate limit hit; try again in a few minutes.', 429);
    if (res.status === 401 || res.status === 403)
      throw new HevyError('Hevy rejected the API key. Check HEVY_API_KEY (requires Hevy Pro).', res.status);
    if (!res.ok) throw new HevyError(`Hevy ${path} failed: ${res.status}`, res.status);
    return res.json() as Promise<T>;
  }

  /** Workouts that started at or after `since`, newest first. Cached for 5 minutes. */
  async workoutsSince(since: Date): Promise<HevyWorkout[]> {
    const c = this.workoutCache;
    if (c && c.since <= since.getTime() && Date.now() - c.at < 5 * 60_000) {
      return c.workouts.filter((w) => new Date(w.start_time) >= since);
    }
    const out: HevyWorkout[] = [];
    for (let page = 1; page <= 50; page++) {
      const data = await this.get<{ page: number; page_count: number; workouts: HevyWorkout[] }>(
        `/v1/workouts?page=${page}&pageSize=10`,
      );
      let reachedOlder = false;
      for (const w of data.workouts) {
        if (new Date(w.start_time) >= since) out.push(w);
        else reachedOlder = true;
      }
      if (reachedOlder || page >= data.page_count || data.workouts.length === 0) break;
    }
    out.sort((a, b) => b.start_time.localeCompare(a.start_time));
    this.workoutCache = { since: since.getTime(), at: Date.now(), workouts: out };
    return out;
  }

  /** Looks up templates (for muscle groups), cached for the life of the process. */
  async templatesFor(ids: Iterable<string>): Promise<Map<string, ExerciseTemplate>> {
    const missing = [...new Set(ids)].filter((id) => !this.templates.has(id));
    // Small batches to stay polite with the rate limit.
    for (let i = 0; i < missing.length; i += 5) {
      const batch = missing.slice(i, i + 5);
      const results = await Promise.all(
        batch.map((id) =>
          this.get<ExerciseTemplate>(`/v1/exercise_templates/${encodeURIComponent(id)}`).catch((e) => {
            if (e instanceof HevyError && e.status === 404) return null;
            throw e;
          }),
        ),
      );
      results.forEach((t, j) => {
        if (t) this.templates.set(batch[j], t);
      });
    }
    return this.templates;
  }
}
