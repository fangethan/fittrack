// Barcode lookup through Open Food Facts (free, open database of product labels).
// The phone asks Open Food Facts directly, so scanning works even when the FitTrack server is unreachable.
// The label checks match the server's (server/src/foodDb.ts). Tested in server/test/barcode.test.mts.
import type { MealItem } from './db';

export type Label = {
  code: string;
  name: string;
  brand: string;
  quantity: string | null;
  kcal_100g: number;
  protein_100g: number;
  carbs_100g: number;
  fat_100g: number;
  /** Grams in one serving, when the label gives it. */
  servingGrams?: number | null;
};

/** The lookup couldn't be done (no internet, Open Food Facts down, bad code), as opposed to "not in the database". */
export class LookupError extends Error {}

const LOOKUP_TIMEOUT_MS = 8_000;
// Open Food Facts asks API users to identify their app.
const USER_AGENT = 'FitTrack/0.1 (personal calorie tracker)';
const FIELDS = 'code,product_name,brands,quantity,serving_quantity,nutriments';

/** EAN-8, UPC-A, EAN-13 and GTIN-14 are all 8–14 digits. */
export const isBarcode = (code: string) => /^\d{8,14}$/.test(code);

/**
 * The 13-digit form of an 8-digit UPC-E code, or null when the code isn't UPC-E.
 * Open Food Facts mostly stores small packs under the expanded code, not the short one on the pack.
 */
export function expandUpcE(code: string): string | null {
  if (!/^[01]\d{7}$/.test(code)) return null;
  const [ns, a, b, c, d, e, f, check] = code;
  const body =
    f <= '2' ? `${a}${b}${f}0000${c}${d}${e}` : f === '3' ? `${a}${b}${c}00000${d}${e}` : f === '4' ? `${a}${b}${c}${d}00000${e}` : `${a}${b}${c}${d}${e}0000${f}`;
  return `0${ns}${body}${check}`;
}

export const productUrl = (code: string) => `https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=${FIELDS}`;

const num = (v: unknown) =>
  typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null;

type RawProduct = { code?: string; product_name?: string; brands?: string; quantity?: string; serving_quantity?: unknown; nutriments?: Record<string, unknown> };

/**
 * Label values from an Open Food Facts product response, or null when it's missing, incomplete or self-contradictory.
 * User-entered data has mistakes; calories that don't roughly match 4/4/9 kcal per gram of protein/carbs/fat are dropped.
 */
export function parseProduct(json: unknown): Label | null {
  if (!json || typeof json !== 'object') return null;
  const { status, product } = json as { status?: unknown; product?: RawProduct };
  if (status !== 1 || !product || typeof product !== 'object') return null;
  const n = product.nutriments ?? {};
  const kj = num(n['energy_100g']);
  const kcal = num(n['energy-kcal_100g']) ?? (kj !== null ? kj / 4.184 : null);
  const protein = num(n['proteins_100g']);
  const carbs = num(n['carbohydrates_100g']);
  const fat = num(n['fat_100g']);
  if (!product.code || kcal === null || protein === null || carbs === null || fat === null) return null;
  if (kcal <= 0 || kcal > 900 || protein < 0 || carbs < 0 || fat < 0 || protein + carbs + fat > 101) return null;
  const fromMacros = 4 * protein + 4 * carbs + 9 * fat;
  if (fromMacros > 20 && Math.abs(kcal - fromMacros) / fromMacros > 0.3) return null;
  return {
    code: product.code,
    name: (product.product_name ?? '').trim() || 'Unnamed product',
    brand: (product.brands ?? '').split(',')[0].trim(),
    quantity: product.quantity?.trim() || null,
    kcal_100g: Math.round(kcal * 10) / 10,
    protein_100g: protein,
    carbs_100g: carbs,
    fat_100g: fat,
    servingGrams: (() => {
      const g = num(product.serving_quantity);
      return g !== null && g >= 1 && g <= 3000 ? g : null;
    })(),
  };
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

/**
 * One serving of the product as a meal item: one pack when the pack is a single serve, one labelled serving for
 * multi-serve packs (a jar, a tub), or 100 g when the label gives neither.
 */
export function labelToItem(l: Label): MealItem {
  const pack = packGrams(l.quantity);
  const serving = l.servingGrams ?? null;
  const useServing = serving !== null && (pack === null || pack >= 2 * serving);
  const grams = useServing ? serving : (pack ?? 100);
  const f = grams / 100;
  return {
    name: foodName(l),
    portion: useServing ? `1 serving (${Math.round(serving)} g)` : pack ? `1 pack (${pack} g)` : '100 g',
    grams,
    calories: l.kcal_100g * f,
    protein_g: l.protein_100g * f,
    carbs_g: l.carbs_100g * f,
    fat_g: l.fat_100g * f,
  };
}

/** "Brand Product", unless the name already has the brand (brands are sometimes company names, "COCA-COLA SERVICES SA/NV"). */
function foodName(l: Label): string {
  const brandWord = l.brand.split(/\s+/)[0]?.toLowerCase() ?? '';
  const words = l.name.toLowerCase().split(/[^a-z0-9\u00c0-\u024f-]+/);
  return l.brand && !words.includes(brandWord) ? `${l.brand} ${l.name}` : l.name;
}

/** A name not already in My foods: the same product in another size gets its amount added, e.g. "Yoghurt (900 g)". */
export function uniqueFoodName(name: string, grams: number, taken: string[]): string {
  const used = new Set(taken.map((t) => t.toLowerCase()));
  if (!used.has(name.toLowerCase())) return name;
  const sized = `${name} (${Math.round(grams)} g)`;
  for (let i = 1; ; i++) {
    const candidate = i === 1 ? sized : `${sized} ${i}`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
}

/** Looks a barcode up. Null when the product isn't in Open Food Facts or its label data can't be trusted. */
export async function lookupBarcode(code: string, fetcher: typeof fetch = fetch): Promise<Label | null> {
  if (!isBarcode(code)) throw new LookupError("That doesn't look like a food barcode.");
  const found = await fetchProduct(code, fetcher);
  if (found !== 'missing') return found;
  const expanded = expandUpcE(code);
  if (!expanded) return null;
  const retry = await fetchProduct(expanded, fetcher);
  return retry === 'missing' ? null : retry;
}

/** 'missing' when Open Food Facts doesn't have the code, null when it has it but the label can't be trusted. */
async function fetchProduct(code: string, fetcher: typeof fetch): Promise<Label | null | 'missing'> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), LOOKUP_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetcher(productUrl(code), { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' }, signal: ctrl.signal });
  } catch {
    clearTimeout(timer);
    throw new LookupError(ctrl.signal.aborted ? 'Open Food Facts took too long to answer.' : "Couldn't reach Open Food Facts. Check your internet connection.");
  }
  try {
    if (res.status === 404) return 'missing';
    if (!res.ok) throw new LookupError(`Open Food Facts answered ${res.status}. Try again in a minute.`);
    let json: unknown;
    try {
      json = await res.json();
    } catch {
      throw new LookupError(ctrl.signal.aborted ? 'Open Food Facts took too long to answer.' : 'Open Food Facts sent an unexpected answer. Try again in a minute.');
    }
    if ((json as { status?: unknown } | null)?.status === 0) return 'missing';
    return parseProduct(json);
  } finally {
    clearTimeout(timer);
  }
}
