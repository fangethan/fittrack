import { setGenerator, resetQuotaState, type GenerateRequest } from '../src/ai.ts';
import { clearFoodCache, setFoodFetcher, toLabel } from '../src/foodDb.ts';
import { checkPer100, estimateMealText, finalize } from '../src/meals.ts';
const assert = (c: boolean, m: string) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };

// --- label sanity filter (real Open Food Facts entries for YoPRO mango) ---
const good = { code: '9344962002179', product_name: 'Mango Yoghurt', brands: 'Danone, YoPro', quantity: '150g', nutriments: { 'energy-kcal_100g': 62.9, proteins_100g: 10, carbohydrates_100g: 4.8, fat_100g: 0.333 } };
const bad = { code: '9344962001677', product_name: 'Mango Yoghurt', brands: 'Danone YoPRO', quantity: '175mg', nutriments: { 'energy-kcal_100g': 165, proteins_100g: 9.5, carbohydrates_100g: 3.8, fat_100g: 0.5 } };
assert(toLabel(good)?.kcal_100g === 62.9, 'consistent label entry kept');
assert(toLabel(bad) === null, 'entry whose calories contradict its macros (165 vs ~58 kcal) dropped');
assert(toLabel({ code: '1', nutriments: { proteins_100g: 1 } }) === null, 'incomplete entry dropped');
assert(Math.round(toLabel({ ...good, nutriments: { energy_100g: 263, proteins_100g: 10, carbohydrates_100g: 4.8, fat_100g: 0.3 } })!.kcal_100g) === 63, 'kJ-only entry converted to kcal');

// --- calories can't be below what the macros imply ---
assert(checkPer100({ kcal: 100, protein: 10, carbs: 20, fat: 10 }).kcal === 210, 'too-low calories lifted to 4/4/9');
assert(checkPer100({ kcal: 43, protein: 0.5, carbs: 3.5, fat: 0 }).kcal === 43, 'beer: calories above macros (alcohol) kept');

// --- finalize: totals from per-100 g, saved foods and labels exact ---
const item = (o: Partial<Record<string, unknown>>) => ({ name: 'x', portion: '1', grams: 100, kcal_100g: 100, protein_100g: 0, carbs_100g: 25, fat_100g: 0, saved_food_id: null, product_search: null, label_code: null, ...o });
const saved = [{ id: 's1', name: 'My shake', serving: '1 scoop', grams: 40, calories: 160, protein_g: 30, carbs_g: 4, fat_g: 2 }];
const f = finalize({ label: 'L', notes: 'n', items: [item({ grams: 80, saved_food_id: 's1', kcal_100g: 1 }), item({ grams: 150, label_code: '9344962002179', kcal_100g: 999 })] }, saved, [toLabel(good)!]);
assert(f.items[0].calories === 320 && f.items[0].protein_g === 60, 'saved food: exact values scaled to 2 servings, model numbers ignored');
assert(f.items[1].calories === 94 && f.items[1].protein_g === 15 && f.items[1].carbs_g === 7.2 && f.items[1].fat_g === 0.5, 'label match: 150 g pouch = 94 kcal, 15 g protein (official label)');
assert(f.notes.includes('Open Food Facts') && f.notes.includes('150g'), 'notes say where the label values came from');
assert(finalize({ label: 'L', notes: '', items: [item({ label_code: 'unknown' })] }, [], []).items[0].calories === 100, 'unknown label code: model estimate used');

// --- end to end: branded item looked up, second pass picks the label ---
resetQuotaState();
const prompts: string[] = [];
setGenerator(async (r: GenerateRequest) => {
  const text = r.input.map((p) => (p.type === 'text' ? p.text : '')).join('');
  prompts.push(text);
  const second = text.includes('Label data:');
  return JSON.stringify({ label: 'YoPRO', notes: 'n', items: [item({ name: 'YoPRO mango', grams: 150, kcal_100g: 70, protein_100g: 9, carbs_100g: 6, fat_100g: 1, product_search: 'YoPRO mango yoghurt pouch', label_code: second ? '9344962002179' : null })] });
});
const searched: string[] = [];
// Like the real database: only finds products when every word is in the name.
setFoodFetcher(async (url) => { const q = new URL(url).searchParams.get('search_terms') ?? ''; searched.push(q); return { ok: true, json: async () => ({ products: q.includes('pouch') ? [] : [bad, good] }) }; });
const r = await estimateMealText('YoPRO mango pouch', [], 'flash');
assert(searched.join(' | ') === 'YoPRO mango yoghurt pouch | YoPRO mango yoghurt', 'branded item searched in the label database, dropping words until something matches');
assert(prompts.length === 2 && prompts[1].includes('code 9344962002179') && !prompts[1].includes('9344962001677'), 'second pass gets only the consistent label entries');
assert(r.items[0].calories === 94 && r.items[0].protein_g === 15, 'result uses the official label');

// --- same search again: answered from the cache ---
searched.length = 0;
await estimateMealText('YoPRO mango pouch', [], 'flash');
assert(searched.length === 0, 'repeat search answered from cache (database allows ~10 searches a minute)');

// --- busy database: one retry ---
clearFoodCache();
let n = 0;
setFoodFetcher(async () => (++n === 1 ? { ok: false, json: async () => ({}) } : { ok: true, json: async () => ({ products: [good] }) }));
const rb = await estimateMealText('YoPRO mango', [], 'flash');
assert(n === 2 && rb.items[0].calories === 94, 'database busy (503): retried once, then label used');

// --- nothing found: one model call, estimate kept ---
clearFoodCache();
prompts.length = 0;
setFoodFetcher(async () => ({ ok: true, json: async () => ({ products: [] }) }));
const r2 = await estimateMealText('YoPRO mango pouch', [], 'flash');
assert(prompts.length === 1 && r2.items[0].calories === 105, 'no label found: single call, estimate used');

// --- database down: estimate still returned ---
clearFoodCache();
prompts.length = 0;
setFoodFetcher(async () => { throw new Error('network'); });
const r3 = await estimateMealText('YoPRO mango pouch', [], 'flash');
assert(prompts.length === 1 && r3.items.length === 1, 'label database unreachable: estimate still returned');
setGenerator(null); setFoodFetcher(null);
