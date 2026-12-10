import { execFileSync, spawn } from 'node:child_process';

import { serve } from '@hono/node-server';
import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { bearerAuth } from 'hono/bearer-auth';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';

import { Backup, DEFAULT_BACKUP_DIR, listBackups, readBackup, saveBackup } from './backups.js';
import { summarizeCardio } from './cardio.js';
import { sessionsOn } from './day.js';
import { aiEnabled, flashExhaustedUntil, QuotaError, RefusedError } from './ai.js';
import { coach, CoachRequest } from './coach.js';
import { GarminClient, GarminError } from './garmin.js';
import { HevyClient, HevyError, type HevyWorkout } from './hevy.js';
import { ImportedWorkouts, summarizeImported } from './imported.js';
import { aiUsage, DEFAULT_DATA_DIR, initLogging, log } from './log.js';
import { analyzeMealPhoto, estimateMealText, SavedFood } from './meals.js';
import { summarizeRecords } from './records.js';
import { summarize } from './training.js';

const APP_TOKEN = process.env.APP_TOKEN;
if (!APP_TOKEN) throw new Error('Set APP_TOKEN in server/.env (any long random string; the app sends it).');

const hevy = process.env.HEVY_API_KEY ? new HevyClient(process.env.HEVY_API_KEY) : null;
const garmin = process.env.GARMIN_API_KEY ? new GarminClient(process.env.GARMIN_API_KEY) : null;

const DAY = 86_400_000;
/** Local calendar date (YYYY-MM-DD) for the phone, given its getTimezoneOffset(). */
const localDate = (tzOffset: number, daysAgo = 0) => new Date(Date.now() - tzOffset * 60_000 - daysAgo * DAY).toISOString().slice(0, 10);

const DATA_DIR = process.env.DATA_DIR || DEFAULT_DATA_DIR;
const BACKUP_DIR = process.env.DATA_DIR ? `${DATA_DIR}/backups` : DEFAULT_BACKUP_DIR;
initLogging(DATA_DIR);

const STARTED_AT = Date.now();
/** The git commit this server runs, so /health shows whether it's up to date. */
const VERSION = (() => {
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return 'unknown';
  }
})();

const app = new Hono();

// One log line per request: route, status and time taken. Never the body or the query (no health data in logs).
app.use('*', async (c, next) => {
  const t0 = Date.now();
  await next();
  if (c.req.path !== '/health') log('request', { method: c.req.method, path: c.req.path, status: c.res.status, ms: Date.now() - t0 });
});

/** No token needed: for uptime monitors and for checking the server from a browser. Says nothing about your data. */
app.get('/health', (c) => c.json({ ok: true, version: VERSION, uptimeS: Math.round((Date.now() - STARTED_AT) / 1000) }));
app.use('/v1/*', bearerAuth({ token: APP_TOKEN }));

/** Gemini Flash's free tier allows this many requests a day (shown next to today's count in Settings). */
const FLASH_DAILY_LIMIT = 20;

/** Which integrations the server has keys for, so the app knows what to show, plus today's AI calls per model. */
app.get('/v1/status', (c) =>
  c.json({ hevy: !!hevy, garmin: !!garmin, ai: aiEnabled(), flashExhaustedUntil: flashExhaustedUntil(), aiUsage: aiUsage(), flashDailyLimit: FLASH_DAILY_LIMIT }),
);

// ---------- Backups ----------

app.post('/v1/backup', bodyLimit({ maxSize: 50 * 1024 * 1024 }), async (c) => {
  const parsed = Backup.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'Invalid backup', issues: parsed.error.issues.slice(0, 5) }, 400);
  try {
    const info = await saveBackup(BACKUP_DIR, parsed.data);
    log('backup', { date: info.date, bytes: info.bytes, meals: info.counts.meals });
    return c.json(info);
  } catch (e) {
    return handleError(c, e);
  }
});

app.get('/v1/backups', async (c) => c.json(await listBackups(BACKUP_DIR)));

app.get('/v1/backups/:name', async (c) => {
  const b = await readBackup(BACKUP_DIR, c.req.param('name'));
  return b ? c.json(b) : c.json({ error: 'No such backup' }, 404);
});

// AI features need GEMINI_API_KEY; everything else works without it.
const NO_AI = 'AI is off: add GEMINI_API_KEY to server/.env to use photo estimates, food descriptions and coaching. You can still log food under Manual or My foods.';
const requireAi: MiddlewareHandler = async (c, next) => (aiEnabled() ? next() : c.json({ error: NO_AI }, 503));
app.use('/v1/meals/*', requireAi);
app.use('/v1/coach', requireAi);

function handleError(c: Context, e: unknown) {
  if (e instanceof RefusedError) return c.json({ error: e.message }, 422);
  if (e instanceof HevyError || e instanceof GarminError) return c.json({ error: e.message }, e.status === 429 ? 429 : 502);
  if (e instanceof QuotaError) return c.json({ error: e.message, resetsAt: e.resetsAt }, 429);
  const status = (e as { status?: unknown })?.status;
  if (typeof status === 'number' && e instanceof Error && !(e instanceof z.ZodError)) {
    log('error', { kind: 'gemini', status, message: e.message });
    if (status === 400 || status === 403) return c.json({ error: 'Gemini rejected the request. Check GEMINI_API_KEY in server/.env.' }, 502);
    return c.json({ error: 'Upstream AI error, try again.' }, 502);
  }
  if (e instanceof SyntaxError) return c.json({ error: 'AI returned an unexpected format, try again.' }, 502);
  if (e instanceof z.ZodError) {
    log('error', { kind: 'ai-shape', issues: JSON.stringify(e.issues).slice(0, 500) });
    return c.json({ error: 'AI returned an unexpected format, try again.' }, 502);
  }
  log('error', { kind: 'unexpected', path: c.req.path, message: e instanceof Error ? e.message : String(e) });
  console.error(e);
  return c.json({ error: 'Something went wrong' }, 500);
}

// ---------- Food ----------

const AnalyzeBody = z.object({
  imageBase64: z.string().min(100),
  mediaType: z.enum(['image/jpeg', 'image/png', 'image/webp']).default('image/jpeg'),
  hint: z.string().max(500).optional(),
  savedFoods: z.array(SavedFood).max(500).default([]),
  model: z.enum(['flash', 'flash-lite']).default('flash'),
});

/** The phone's region from its Accept-Language header (iOS sends e.g. "en-AU,en;q=0.9"), used to pick local product labels. */
const regionOf = (acceptLanguage: string | undefined) => acceptLanguage?.split(',')[0]?.trim().match(/^[a-z]{2,3}[-_]([A-Za-z]{2})\b/)?.[1]?.toUpperCase() ?? null;

app.post('/v1/meals/analyze', bodyLimit({ maxSize: 8 * 1024 * 1024 }), async (c) => {
  const parsed = AnalyzeBody.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'Invalid request body' }, 400);
  const { imageBase64, mediaType, hint, savedFoods, model } = parsed.data;
  try {
    return c.json(await analyzeMealPhoto(imageBase64, mediaType, hint, savedFoods, model, regionOf(c.req.header('accept-language'))));
  } catch (e) {
    return handleError(c, e);
  }
});

const TextBody = z.object({
  text: z.string().min(2).max(1000),
  savedFoods: z.array(SavedFood).max(500).default([]),
  model: z.enum(['flash', 'flash-lite']).default('flash'),
});

app.post('/v1/meals/estimate-text', bodyLimit({ maxSize: 512 * 1024 }), async (c) => {
  const parsed = TextBody.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'Invalid request body' }, 400);
  try {
    return c.json(await estimateMealText(parsed.data.text, parsed.data.savedFoods, parsed.data.model, regionOf(c.req.header('accept-language'))));
  } catch (e) {
    return handleError(c, e);
  }
});

// ---------- Gym (Hevy) ----------

const WeeksQuery = z.object({
  weeks: z.coerce.number().int().min(4).max(26).default(8),
  // Minutes from Date.prototype.getTimezoneOffset() on the phone, so weeks start on the user's Monday.
  tzOffset: z.coerce.number().int().min(-840).max(840).default(0),
});

async function trainingSummary(weeks: number, tzOffset: number) {
  if (!hevy) return null;
  const now = new Date();
  // Extra week of margin so the earliest week is complete in every timezone.
  const workouts = await hevy.workoutsSince(new Date(now.getTime() - (weeks + 1) * 7 * DAY));
  const templates = await hevy.templatesFor(workouts.flatMap((w) => w.exercises.map((e) => e.exercise_template_id)));
  return summarize(workouts, templates, { now, weeks, tzOffsetMin: tzOffset });
}

app.get('/v1/training/summary', async (c) => {
  if (!hevy) return c.json({ error: 'Hevy is not connected. Set HEVY_API_KEY in server/.env.' }, 503);
  const q = WeeksQuery.safeParse(c.req.query());
  if (!q.success) return c.json({ error: 'Invalid query' }, 400);
  try {
    return c.json(await trainingSummary(q.data.weeks, q.data.tzOffset));
  } catch (e) {
    return handleError(c, e);
  }
});

/** Gym stats from workouts the phone imported from a Hevy CSV export (no Hevy Pro needed). */
const ImportedSummaryBody = z.object({
  workouts: ImportedWorkouts,
  weeks: z.number().int().min(4).max(26).default(8),
  tzOffset: z.number().int().min(-840).max(840).default(0),
});

app.post('/v1/training/summary-imported', bodyLimit({ maxSize: 4 * 1024 * 1024 }), async (c) => {
  const parsed = ImportedSummaryBody.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'Invalid request body', issues: parsed.error.issues.slice(0, 5) }, 400);
  const { workouts, weeks, tzOffset } = parsed.data;
  return c.json(summarizeImported(workouts as HevyWorkout[], { now: new Date(), weeks, tzOffsetMin: tzOffset }));
});

// ---------- Cardio + recovery (Garmin) ----------

async function cardioSummary(weeks: number, tzOffset: number) {
  if (!garmin) return null;
  const activities = await garmin.activities(localDate(tzOffset, weeks * 7 + 7), localDate(tzOffset));
  return summarizeCardio(activities, { now: new Date(), tzOffsetMin: tzOffset, weeks });
}

app.get('/v1/cardio/summary', async (c) => {
  if (!garmin) return c.json({ error: 'Garmin is not connected. Set GARMIN_API_KEY in server/.env.' }, 503);
  const q = WeeksQuery.safeParse(c.req.query());
  if (!q.success) return c.json({ error: 'Invalid query' }, 400);
  try {
    return c.json(await cardioSummary(q.data.weeks, q.data.tzOffset));
  } catch (e) {
    return handleError(c, e);
  }
});

const WellnessQuery = z.object({
  days: z.coerce.number().int().min(1).max(60).default(21),
  tzOffset: z.coerce.number().int().min(-840).max(840).default(0),
});

app.get('/v1/garmin/wellness', async (c) => {
  if (!garmin) return c.json({ error: 'Garmin is not connected. Set GARMIN_API_KEY in server/.env.' }, 503);
  const q = WellnessQuery.safeParse(c.req.query());
  if (!q.success) return c.json({ error: 'Invalid query' }, 400);
  try {
    return c.json(await garmin.wellness(localDate(q.data.tzOffset, q.data.days), localDate(q.data.tzOffset)));
  } catch (e) {
    return handleError(c, e);
  }
});

const DailyQuery = z.object({
  days: z.coerce.number().int().min(1).max(366).default(31),
  tzOffset: z.coerce.number().int().min(-840).max(840).default(0),
});

/** Calories burned per day for long history views (week up to a year). */
app.get('/v1/garmin/daily', async (c) => {
  if (!garmin) return c.json({ error: 'Garmin is not connected. Set GARMIN_API_KEY in server/.env.' }, 503);
  const q = DailyQuery.safeParse(c.req.query());
  if (!q.success) return c.json({ error: 'Invalid query' }, 400);
  try {
    // Garmin caps a request at one year, so a 366-day request starts 365 days back.
    return c.json(await garmin.daily(localDate(q.data.tzOffset, Math.min(q.data.days, 365)), localDate(q.data.tzOffset)));
  } catch (e) {
    return handleError(c, e);
  }
});

app.get('/v1/garmin/weights', async (c) => {
  if (!garmin) return c.json({ error: 'Garmin is not connected. Set GARMIN_API_KEY in server/.env.' }, 503);
  const q = DailyQuery.safeParse(c.req.query());
  if (!q.success) return c.json({ error: 'Invalid query' }, 400);
  try {
    return c.json(await garmin.weights(localDate(q.data.tzOffset, Math.min(q.data.days, 365)), localDate(q.data.tzOffset)));
  } catch (e) {
    return handleError(c, e);
  }
});

// ---------- Personal records (Garmin) ----------

const TzQuery = z.object({ tzOffset: z.coerce.number().int().min(-840).max(840).default(0) });

// Best runs, swims, rides and step days. Activities from the last 3 years; steps from the last year (Garmin's limit).
app.get('/v1/records', async (c) => {
  if (!garmin) return c.json({ error: 'Garmin is not connected. Set GARMIN_API_KEY in server/.env.' }, 503);
  const q = TzQuery.safeParse(c.req.query());
  if (!q.success) return c.json({ error: 'Invalid query' }, 400);
  const tz = q.data.tzOffset;
  try {
    const [activities, days] = await Promise.all([
      garmin.activities(localDate(tz, 3 * 365), localDate(tz)),
      garmin.daily(localDate(tz, 364), localDate(tz)),
    ]);
    return c.json(summarizeRecords(activities, days, localDate(tz)));
  } catch (e) {
    return handleError(c, e);
  }
});

// ---------- One day's training ----------

const DayQuery = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  tzOffset: z.coerce.number().int().min(-840).max(840).default(0),
});

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

// Garmin activities and Hevy workouts on one local day. Either source can fail without hiding the other.
app.get('/v1/day', async (c) => {
  const q = DayQuery.safeParse(c.req.query());
  if (!q.success) return c.json({ error: 'Invalid query' }, 400);
  const { date, tzOffset } = q.data;
  const localDay = (iso: string) => new Date(Date.parse(iso) - tzOffset * 60_000).toISOString().slice(0, 10);
  const [g, h] = await Promise.allSettled([
    // The 30 days before give each run its context (usual distance, longest recent run).
    garmin ? garmin.activities(new Date(Date.parse(date + 'T00:00:00Z') - 31 * DAY).toISOString().slice(0, 10), date) : Promise.resolve(null),
    // A day back covers every timezone; the local-date filter does the rest.
    hevy ? hevy.workoutsSince(new Date(Date.parse(date + 'T00:00:00Z') - DAY)) : Promise.resolve(null),
  ]);
  return c.json({
    garmin: g.status === 'fulfilled' && g.value ? sessionsOn(g.value, date) : null,
    gym: h.status === 'fulfilled' && h.value ? h.value.filter((w) => localDay(w.start_time) === date) : null,
    garminError: g.status === 'rejected' ? errText(g.reason) : null,
    hevyError: h.status === 'rejected' ? errText(h.reason) : null,
  });
});

// ---------- Sync ----------

// The app's sync button: drop cached Garmin data so the screens reload fresh numbers.
// (Garmin only has what your watch has already synced to Garmin Connect.)
app.post('/v1/sync', (c) => {
  const cleared = garmin ? garmin.clearCache() : false;
  return c.json({ garmin: !!garmin, cleared, syncedAt: Date.now() });
});

// ---------- AI coach ----------

app.post('/v1/coach', bodyLimit({ maxSize: 4 * 1024 * 1024 }), async (c) => {
  const parsed = CoachRequest.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'Invalid request body', issues: parsed.error.issues.slice(0, 5) }, 400);
  const req = parsed.data;
  try {
    // An integration failing (expired key, rate limit) shouldn't block coaching on the rest.
    const soft = <T>(p: Promise<T>) =>
      p.catch((e) => {
        log('warn', { kind: 'coach-source', message: e instanceof Error ? e.message : String(e) });
        return null;
      });
    const [training, cardio, wellness] = await Promise.all([
      req.focus === 'cardio' || req.focus === 'diet'
        ? null
        : hevy
          ? soft(trainingSummary(8, req.tzOffset))
          : req.gymWorkouts?.length
            ? summarizeImported(req.gymWorkouts as HevyWorkout[], { now: new Date(), weeks: 8, tzOffsetMin: req.tzOffset })
            : null,
      req.focus === 'gym' || req.focus === 'diet' ? null : soft(cardioSummary(8, req.tzOffset)),
      garmin ? soft(garmin.wellness(localDate(req.tzOffset, 28), localDate(req.tzOffset))) : null,
    ]);
    return c.json(await coach(req, { training, cardio, wellness }));
  } catch (e) {
    return handleError(c, e);
  }
});

const port = Number(process.env.PORT ?? 8787);
// Only this Mac by default: Tailscale Serve forwards the phone's requests here. HOST=0.0.0.0 opens it to the local
// network instead (for reaching it over home Wi-Fi), which also exposes it on any other network the Mac joins.
const hostname = process.env.HOST || '127.0.0.1';
/**
 * The phone can only reach the server while the Mac is awake, and macOS sleeps after a minute or two idle. On a Mac,
 * hold a "don't sleep while on power" assertion for as long as this process runs (caffeinate -s -w <pid> exits with it).
 * Nothing in System Settings changes. KEEP_AWAKE=0 turns it off.
 */
function keepAwake() {
  if (process.platform !== 'darwin' || process.env.KEEP_AWAKE === '0') return false;
  try {
    const child = spawn('caffeinate', ['-s', '-w', String(process.pid)], { stdio: 'ignore', detached: true });
    child.on('error', () => log('warn', { kind: 'keep-awake', message: 'caffeinate failed to start' }));
    child.unref();
    return true;
  } catch {
    return false;
  }
}
const awake = keepAwake();

serve({ fetch: app.fetch, port, hostname }, (info) => {
  console.log(`fittrack server ${VERSION} listening on http://${hostname}:${info.port} (ai: ${aiEnabled()}, hevy: ${!!hevy}, garmin: ${!!garmin})`);
  log('start', { version: VERSION, port: info.port, keepAwake: awake });
  if (awake) console.log('keeping this Mac awake while the server runs and the Mac is on power (KEEP_AWAKE=0 to turn off)');
});
