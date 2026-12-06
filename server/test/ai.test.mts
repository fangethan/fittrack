import { nextPacificMidnight, QuotaError, RefusedError, resetQuotaState, setGenerator, structuredCall, type GenerateRequest } from '../src/ai.ts';
import { analyzeMealPhoto } from '../src/meals.ts';
const assert = (c: boolean, m: string) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };

// Fake Gemini: per-model behaviour, records which models were called.
const quota = (kind: 'day' | 'minute') =>
  Object.assign(new Error('429 RESOURCE_EXHAUSTED'), { status: 429, error: { details: [{ quotaId: kind === 'day' ? 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' : 'GenerateRequestsPerMinutePerProjectPerModel-FreeTier' }] } });
let calls: string[] = [];
function fake(behaviour: Record<string, 'ok' | 'day' | 'minute' | 'empty'>) {
  calls = [];
  setGenerator(async (r: GenerateRequest) => {
    calls.push(r.model);
    const b = behaviour[r.model] ?? 'ok';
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
setGenerator(async (req) => { seen = req; return JSON.stringify({ label: 'Toast', notes: '', items: [{ name: 'Toast', portion: '1 slice', grams: 30, calories: 80, protein_g: 3, carbs_g: 15, fat_g: 1, saved_food_id: null }] }); });
const meal = await analyzeMealPhoto('A'.repeat(200), 'image/jpeg', undefined, [], 'flash');
const s = seen as GenerateRequest | null;
assert(s?.input[0].type === 'image' && (s.input[0] as { mime_type: string }).mime_type === 'image/jpeg' && s.input[1].type === 'text', 'photo request sends image then text');
assert(meal.items[0].calories === 80 && meal.ai.model === 'flash' && meal.ai.fellBack === false, 'meal result carries the model that answered');
setGenerator(null);
