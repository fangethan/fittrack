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
  /** Where it's sold, as Open Food Facts tags, e.g. "en:australia". */
  countries: string[];
};

const SEARCH_URL = 'https://world.openfoodfacts.org/cgi/search.pl';
const FIELDS = 'code,product_name,brands,quantity,nutriments,countries_tags';
// Open Food Facts asks API users to identify their app.
const USER_AGENT = 'FitTrack/0.1 (personal calorie tracker)';

type RawProduct = { code?: string; product_name?: string; brands?: string; quantity?: string; nutriments?: Record<string, unknown>; countries_tags?: string[] };
export type Fetcher = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<{ ok: boolean; json(): Promise<unknown> }>;

const realFetch: Fetcher = (url, init) => fetch(url, init);
let fetcher = realFetch;
/** Tests swap in a fake database. */
export function setFoodFetcher(f: Fetcher | null) {
  fetcher = f ?? realFetch;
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
    countries: Array.isArray(p.countries_tags) ? p.countries_tags : [],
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
async function searchOnce(query: string, signal: AbortSignal): Promise<LabelProduct[]> {
  const key = query.toLowerCase();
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
    }
    cache.set(key, { at: Date.now(), products: out });
    return out;
  } catch {
    return [];
  }
}

/** Words that describe packaging or marketing rather than the product, and rarely appear in database names. */
const FILLER = new Set(['premium', 'original', 'classic', 'pouch', 'pouches', 'pack', 'packet', 'bottle', 'can', 'tub', 'cup', 'bar', 'bars', 'snack', 'serve', 'serving', 'single', 'small', 'large', 'mini', 'the', 'a', 'of', 'with']);

/**
 * Searches to try for one product, most specific first. The database only matches products whose name contains every
 * word, so filler words go first, then trailing words, then the brand with each other word on its own. At most 5.
 */
export function searchVariants(query: string): string[] {
  const words = query.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const [brand, ...rest] = words;
  const kept = [brand, ...rest.filter((w) => !FILLER.has(w.toLowerCase()))];
  const out: string[] = [words.join(' '), kept.join(' ')];
  for (let n = kept.length - 1; n >= 2; n--) out.push(kept.slice(0, n).join(' '));
  for (const w of kept.slice(1)) out.push(`${brand} ${w}`);
  return [...new Set(out)].slice(0, 5);
}

/**
 * Grams in one pack from a label's quantity, e.g. "150g" -> 150, "6 x 150 g" -> 150, "1.25 L" -> 1250 (ml counted as g).
 * Null when missing or implausible (data-entry slips like "175mg").
 */
export function packGrams(quantity: string | null): number | null {
  const m = quantity?.toLowerCase().replace(',', '.').match(/(\d+(?:\.\d+)?)\s*(kg|g|l|ml|cl)\b/);
  if (!m) return null;
  const n = Number(m[1]) * ({ kg: 1000, g: 1, l: 1000, ml: 1, cl: 10 } as const)[m[2] as 'kg' | 'g' | 'l' | 'ml' | 'cl'];
  return n >= 5 && n <= 3000 ? Math.round(n) : null;
}

/** Open Food Facts country tag for a region code, e.g. "AU" -> "en:australia". */
export function countryTag(region: string | null | undefined): string | null {
  if (!region || !/^[A-Za-z]{2}$/.test(region)) return null;
  try {
    const name = new Intl.DisplayNames(['en'], { type: 'region' }).of(region.toUpperCase());
    return name && name.toUpperCase() !== region.toUpperCase() ? `en:${name.toLowerCase().replace(/[^a-z]+/g, '-').replace(/^-|-$/g, '')}` : null;
  } catch {
    return null;
  }
}

/**
 * Up to `limit` usable label entries for a product search, trying shorter searches when nothing matches.
 * With a country (e.g. "AU"), only products sold there are kept when there are any: brands sell different
 * recipes and sizes in different countries.
 */
export async function searchLabels(query: string, opts: { country?: string | null; limit?: number; timeoutMs?: number } = {}): Promise<LabelProduct[]> {
  const { limit = 6, timeoutMs = 10_000 } = opts;
  const tag = countryTag(opts.country);
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    for (const q of searchVariants(query)) {
      if (ac.signal.aborted) break;
      const found = await searchOnce(q, ac.signal);
      if (!found.length) continue;
      const local = tag ? found.filter((p) => p.countries.includes(tag)) : [];
      return (local.length ? local : found).slice(0, limit);
    }
    return [];
  } finally {
    clearTimeout(timer);
  }
}
