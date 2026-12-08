// Packaged-food label lookup through Open Food Facts (free, open database of product labels).
// The model can't be trusted to remember label values, so branded items are looked up here.

export type LabelProduct = {
  code: string;
  name: string;
  brand: string;
  quantity: string | null;
  kcal_100g: number;
  protein_100g: number;
  carbs_100g: number;
  fat_100g: number;
};

const SEARCH_URL = 'https://world.openfoodfacts.org/cgi/search.pl';
const FIELDS = 'code,product_name,brands,quantity,nutriments';
// Open Food Facts asks API users to identify their app.
const USER_AGENT = 'FitTrack/0.1 (personal calorie tracker)';

type RawProduct = { code?: string; product_name?: string; brands?: string; quantity?: string; nutriments?: Record<string, unknown> };
export type Fetcher = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<{ ok: boolean; json(): Promise<unknown> }>;

let fetcher: Fetcher = (url, init) => fetch(url, init);
/** Tests swap in a fake database. */
export function setFoodFetcher(f: Fetcher | null) {
  fetcher = f ?? ((url, init) => fetch(url, init));
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null);

/**
 * Turns a database entry into label values, or null when it's incomplete or self-contradictory.
 * User-entered data has mistakes (e.g. 165 kcal per 100 g for a 60 kcal yoghurt); calories that don't
 * roughly match 4/4/9 kcal per gram of protein/carbs/fat are dropped.
 */
export function toLabel(p: RawProduct): LabelProduct | null {
  const n = p.nutriments ?? {};
  const kcal = num(n['energy-kcal_100g']) ?? (num(n['energy_100g']) !== null ? num(n['energy_100g'])! / 4.184 : null);
  const protein = num(n['proteins_100g']);
  const carbs = num(n['carbohydrates_100g']);
  const fat = num(n['fat_100g']);
  if (!p.code || kcal === null || protein === null || carbs === null || fat === null) return null;
  const fromMacros = 4 * protein + 4 * carbs + 9 * fat;
  if (kcal <= 0 || kcal > 900 || protein + carbs + fat > 101) return null;
  if (fromMacros > 20 && Math.abs(kcal - fromMacros) / fromMacros > 0.3) return null;
  return {
    code: p.code,
    name: (p.product_name ?? '').trim() || 'Unnamed product',
    brand: (p.brands ?? '').trim(),
    quantity: p.quantity?.trim() || null,
    kcal_100g: Math.round(kcal * 10) / 10,
    protein_100g: protein,
    carbs_100g: carbs,
    fat_100g: fat,
  };
}

// Open Food Facts allows about 10 searches a minute, so answers are remembered (a day for hits, 10 min for misses).
const cache = new Map<string, { at: number; products: LabelProduct[] }>();
const HIT_TTL_MS = 24 * 60 * 60 * 1000;
const MISS_TTL_MS = 10 * 60 * 1000;
export function clearFoodCache() {
  cache.clear();
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Usable label entries for one search, best matches first. Never throws: no results on any failure. */
async function searchOnce(query: string, limit: number, signal: AbortSignal): Promise<LabelProduct[]> {
  const key = `${query.toLowerCase()}|${limit}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < (hit.products.length ? HIT_TTL_MS : MISS_TTL_MS)) return hit.products;
  const url = `${SEARCH_URL}?${new URLSearchParams({ search_terms: query, search_simple: '1', json: '1', page_size: '15', fields: FIELDS })}`;
  try {
    let res = await fetcher(url, { headers: { 'User-Agent': USER_AGENT }, signal });
    if (!res.ok) {
      // Busy or rate-limited: one quick retry, and don't remember the failure.
      await sleep(1_500);
      res = await fetcher(url, { headers: { 'User-Agent': USER_AGENT }, signal });
      if (!res.ok) return [];
    }
    const body = (await res.json()) as { products?: RawProduct[] };
    const seen = new Set<string>();
    const out: LabelProduct[] = [];
    for (const p of body.products ?? []) {
      const l = toLabel(p);
      if (!l || seen.has(l.code)) continue;
      seen.add(l.code);
      out.push(l);
      if (out.length >= limit) break;
    }
    cache.set(key, { at: Date.now(), products: out });
    return out;
  } catch {
    return [];
  }
}

/**
 * Up to `limit` usable label entries for a product search. The database only matches products containing every word,
 * so when nothing is found, trailing words are dropped ("YoPRO mango yoghurt pouch" -> "YoPRO mango yoghurt" -> "YoPRO mango").
 */
export async function searchLabels(query: string, limit = 6, timeoutMs = 8_000): Promise<LabelProduct[]> {
  const words = query.trim().split(/\s+/).filter(Boolean);
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    for (let n = words.length; n >= Math.min(2, words.length) && n > 0 && !ac.signal.aborted; n--) {
      const found = await searchOnce(words.slice(0, n).join(' '), limit, ac.signal);
      if (found.length) return found;
    }
    return [];
  } finally {
    clearTimeout(timer);
  }
}
