import { nextPacificMidnight, QuotaError, RefusedError, resetQuotaState, setGenerator, setRetryPause, structuredCall, type GenerateRequest } from '../src/ai.ts';
import { analyzeMealPhoto } from '../src/meals.ts';
const assert = (c: boolean, m: string) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };

// Fake Gemini: per-model behaviour, records which models were called.
const quota = (kind: 'day' | 'minute') =>
  Object.assign(new Error('429 RESOURCE_EXHAUSTED'), { status: 429, error: { details: [{ quotaId: kind === 'day' ? 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' : 'GenerateRequestsPerMinutePerProjectPerModel-FreeTier' }] } });
setRetryPause(0);
let calls: string[] = [];
let timeouts: number[] = [];
function fake(behaviour: Record<string, 'ok' | 'day' | 'minute' | 'empty' | 'slow' | 'busy'>) {
  calls = []; timeouts = [];
  setGenerator(async (r: GenerateRequest) => {
    calls.push(r.model); timeouts.push(r.timeoutMs);
    const b = behaviour[r.model] ?? 'ok';
    if (b === 'slow') throw Object.assign(new Error('Request timed out'), { name: 'RequestTimeoutError' });
    if (b === 'busy') throw Object.assign(new Error('503 gemini-3.8-flash is currently experiencing high demand'), { status: 503 });
    if (b === 'day' || b === 'minute') throw quota(b);
    if (b === 'empty') return null;
    return JSON.stringify({ answer: r.model });
  });
}
const call = (prefer: 'flash' | 'flash-lite') => structuredCall({ system: 's', input: [{ type: 'text', text: 'hi' }], schema: {}, effort: 'low', prefer });
const FLASH = 'gemini-3.8-flash', LITE = 'gemini-3.5-flash-lite';

// 1. Flash works
resetQuotaState(); fake({});
let r = await call('flash');
assert(r.model === 'flash' && !r.fellBack && calls.join() === FLASH, 'Flash preferred and available: Flash answers');

// 2. Flash daily quota used up -> Flash-Lite, and later calls skip Flash until reset
resetQuotaState(); fake({ [FLASH]: 'day' });
r = await call('flash');
assert(r.model === 'flash-lite' && r.fellBack && calls.join() === `${FLASH},${LITE}`, 'Flash out for the day: same request falls back to Flash-Lite');
fake({ [FLASH]: 'day' });
r = await call('flash');
assert(calls.join() === LITE && r.fellBack, 'after that, Flash is skipped (no wasted failing calls)');

// 3. Per-minute limit on Flash: this request uses Flash-Lite, but Flash isn't marked out for the day
resetQuotaState(); fake({ [FLASH]: 'minute' });
r = await call('flash');
assert(r.model === 'flash-lite' && r.fellBack, 'Flash per-minute limit: falls back for this request');
fake({});
r = await call('flash');
assert(r.model === 'flash' && calls.join() === FLASH, 'next request tries Flash again');

// 4. Flash-Lite chosen as default: never touches Flash
resetQuotaState(); fake({});
r = await call('flash-lite');
assert(r.model === 'flash-lite' && !r.fellBack && calls.join() === LITE, 'Flash-Lite preferred: only Flash-Lite is called, not a fallback');

// 5. Both out for the day -> QuotaError with reset time
resetQuotaState(); fake({ [FLASH]: 'day', [LITE]: 'day' });
let err: unknown = null; try { await call('flash'); } catch (e) { err = e; }
assert(err instanceof QuotaError && typeof (err as QuotaError).resetsAt === 'number' && (err as QuotaError).resetsAt! > Date.now(), 'both models out: QuotaError with a future reset time');
fake({ [LITE]: 'minute' });
err = null; try { await call('flash-lite'); } catch (e) { err = e; }
assert(err instanceof QuotaError && (err as QuotaError).resetsAt === null && /minute/.test((err as Error).message), 'Flash-Lite per-minute limit: "wait a moment" error, no reset time');

// 5b. Flash too slow -> Flash-Lite answers within the phone's time budget; Flash isn't marked out for the day
resetQuotaState(); fake({ [FLASH]: 'slow' });
r = await call('flash');
assert(r.model === 'flash-lite' && r.fellBack && r.fallbackReason === 'slow', 'Flash too slow: Flash-Lite answers, reason "slow"');
assert(timeouts[0] === 15_000 && timeouts[1] > 54_000 && timeouts[1] <= 55_000, 'typed meal: Flash gets 15 s; Flash-Lite gets the rest of the 55 s budget (Flash failed instantly here)');
fake({});
r = await call('flash');
assert(r.model === 'flash-lite' && r.fallbackReason === 'slow' && calls.join() === LITE, 'after Flash was slow: next request skips Flash and goes straight to Flash-Lite');
{
  const realNow = Date.now;
  const later = realNow() + (await import('../src/ai.ts')).FLASH_BUSY_SKIP_MS + 1000;
  Date.now = () => later;
  calls = [];
  r = await call('flash');
  Date.now = realNow;
  assert(r.model === 'flash' && calls.join() === FLASH, '15 minutes later: Flash is tried again');
}
fake({ [LITE]: 'slow' });
err = null; try { await call('flash-lite'); } catch (e) { err = e; }
assert(err instanceof QuotaError && /too long/.test((err as Error).message), 'Flash-Lite too slow: "took too long" error');

// Flash overloaded ("high demand" 503) -> Flash-Lite answers
resetQuotaState(); fake({ [FLASH]: 'busy' });
r = await call('flash');
assert(r.model === 'flash-lite' && r.fallbackReason === 'slow', 'Flash overloaded (503): Flash-Lite answers');
fake({ [LITE]: 'busy' });
err = null; try { await call('flash-lite'); } catch (e) { err = e; }
assert(err instanceof QuotaError && /busy/.test((err as Error).message), 'Flash-Lite overloaded: "Gemini is busy" error');

// A Flash call that hangs is cut off at the deadline, and Flash-Lite still answers in time
{
  const ai = await import('../src/ai.ts');
  resetQuotaState(); calls = [];
  setGenerator(async (req) => {
    calls.push(req.model);
    if (req.model === FLASH) return new Promise<string>(() => {}); // never answers
    return JSON.stringify({ ok: true });
  });
  const limits = ai.FLASH_TIMEOUT_MS;
  const t0 = Date.now();
  // Uses the real 15 s Flash deadline for a low-effort call, so this check takes ~15 s.
  const res = await Promise.race([
    structuredCall({ system: 's', input: [{ type: 'text', text: 'x' }], schema: {}, effort: 'low', prefer: 'flash' }),
    new Promise<null>((r) => setTimeout(() => r(null), 20_000)),
  ]);
  const took = Date.now() - t0;
  assert(limits.low === 15_000 && limits.medium === 20_000 && limits.high === 35_000, 'Flash limits: 15 s typed, 20 s photo, 35 s coaching');
  assert(res !== null && (res as { model: string }).model === 'flash-lite' && took >= 14_500 && took < 17_000, `hung Flash is cut off at 15 s and Flash-Lite answers (took ${Math.round(took / 1000)} s)`);
}

// reasons on quota fallbacks
resetQuotaState(); fake({ [FLASH]: 'day' });
r = await call('flash');
assert(r.fallbackReason === 'quota', 'quota fallback reports reason "quota"');
r = await call('flash');
assert(r.fallbackReason === 'quota', 'skipped Flash (already out) still reports "quota"');

// 6. Empty answer
resetQuotaState(); fake({ [FLASH]: 'empty' });
err = null; try { await call('flash'); } catch (e) { err = e; }
assert(err instanceof RefusedError, 'no answer from the model: RefusedError');

// 7. Quota resets at midnight US Pacific (PST in winter, PDT in summer)
assert(nextPacificMidnight(Date.parse('2026-12-06T10:00:00Z')) === Date.parse('2026-12-07T08:00:00Z'), 'winter: next midnight PST');
assert(nextPacificMidnight(Date.parse('2026-07-01T06:30:00Z')) === Date.parse('2026-07-01T07:00:00Z'), 'summer: 23:30 PDT -> midnight PDT 30 min later');

// 8. Meal photo end to end: image + text parts sent, model info returned
resetQuotaState();
let seen: GenerateRequest | null = null;
setGenerator(async (req) => { seen = req; return JSON.stringify({ label: 'Toast', notes: '', items: [{ name: 'Toast', portion: '1 slice', grams: 30, kcal_100g: 266, protein_100g: 9, carbs_100g: 49, fat_100g: 3.3, saved_food_id: null, product_search: null, label_code: null }] }); });
const meal = await analyzeMealPhoto('A'.repeat(200), 'image/jpeg', undefined, [], 'flash');
const s = seen as GenerateRequest | null;
assert(s?.input[0].type === 'image' && (s.input[0] as { mime_type: string }).mime_type === 'image/jpeg' && s.input[1].type === 'text', 'photo request sends image then text');
assert(meal.items[0].calories === 80 && meal.items[0].protein_g === 2.7 && meal.ai.model === 'flash' && meal.ai.fellBack === false, 'meal result: per-100 g values become totals for the grams, and carries the model that answered');
setGenerator(null);

// ---- Busy handling: Flash as a backup during its busy pause, and one retry before giving up ----
function seq(script: Record<string, string[]>) {
  calls = [];
  const left = Object.fromEntries(Object.entries(script).map(([k, v]) => [k, [...v]]));
  setGenerator(async (r: GenerateRequest) => {
    calls.push(r.model);
    const b = left[r.model]?.shift() ?? 'ok';
    if (b === 'busy') throw Object.assign(new Error('503 high demand'), { status: 503 });
    if (b === 'day') throw quota('day');
    return JSON.stringify({ answer: r.model });
  });
}
resetQuotaState();
seq({ [FLASH]: ['busy'] }); await call('flash'); // Flash busy -> 15 min pause
seq({ [LITE]: ['busy'], [FLASH]: ['ok'] });
r = await call('flash');
assert(calls.join() === `${LITE},${FLASH}` && r.model === 'flash' && !r.fellBack, 'in Flash busy pause: Flash-Lite busy -> Flash tried as backup and answers');
seq({});
await call('flash');
assert(calls.join() === FLASH, 'Flash answered, so the pause ends and Flash goes first again');

resetQuotaState();
seq({ [LITE]: ['busy', 'ok'] });
r = await call('flash-lite');
assert(calls.join() === `${LITE},${LITE}` && r.model === 'flash-lite', 'Flash-Lite busy once: retried and answers');

resetQuotaState();
seq({ [LITE]: ['busy', 'busy', 'busy'] });
err = null;
try { await call('flash-lite'); } catch (e) { err = e; }
assert(err instanceof QuotaError && /busy/.test(err.message) && calls.length === 2, 'Flash-Lite busy twice: one retry only, then a busy message');

resetQuotaState();
seq({ [FLASH]: ['busy'] }); await call('flash');
seq({ [LITE]: ['busy'], [FLASH]: ['day'] });
err = null;
try { await call('flash'); } catch (e) { err = e; }
assert(err instanceof QuotaError && /busy/.test(err.message), 'Flash-Lite busy and backup Flash out of quota: says busy, not "limit used up"');
seq({});
await call('flash');
assert(calls.join() === LITE, '...and Flash is skipped until its quota resets');
setGenerator(null); resetQuotaState();

// ---- Photos race Flash and Flash-Lite ----
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
function timed(script: Record<string, { ms: number; result: 'ok' | 'busy' }>) {
  calls = [];
  const started: Record<string, number> = {};
  const aborted: string[] = [];
  const t0 = Date.now();
  setGenerator(async (r: GenerateRequest) => {
    calls.push(r.model);
    started[r.model] ??= Date.now() - t0;
    const b = script[r.model];
    await sleep(b.ms);
    if (r.signal?.aborted) aborted.push(r.model);
    if (b.result === 'busy') throw Object.assign(new Error('503 high demand'), { status: 503 });
    return JSON.stringify({ answer: r.model });
  });
  return { started, aborted, t0 };
}
const photoCall = () => structuredCall({ system: 's', input: [{ type: 'text', text: 'hi' }], schema: {}, effort: 'medium', prefer: 'flash', hedge: true });

resetQuotaState();
let h = timed({ [FLASH]: { ms: 120, result: 'busy' }, [LITE]: { ms: 60, result: 'ok' } });
r = await photoCall();
let took = Date.now() - h.t0;
assert(r.model === 'flash-lite' && r.fellBack && h.started[LITE] < 20, 'photo: Flash-Lite starts together with Flash, not after it');
assert(took < 170, `photo: a failing Flash costs only its own time, the backup is ready (${took} ms, sequential would be ~180)`);

resetQuotaState();
h = timed({ [FLASH]: { ms: 40, result: 'ok' }, [LITE]: { ms: 120, result: 'ok' } });
r = await photoCall();
await sleep(150);
assert(r.model === 'flash' && !r.fellBack && h.aborted.includes(LITE), 'photo: Flash answers first, so the Flash-Lite backup is cancelled');

resetQuotaState();
timed({ [FLASH]: { ms: 10, result: 'ok' }, [LITE]: { ms: 10, result: 'ok' } });
await call('flash');
assert(calls.join() === FLASH, 'typed meals are not raced: only Flash is called');
setGenerator(null); resetQuotaState();
