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
};

/** The lookup couldn't be done (no internet, Open Food Facts down, bad code), as opposed to "not in the database". */
export class LookupError extends Error {}

const LOOKUP_TIMEOUT_MS = 8_000;
// Open Food Facts asks API users to identify their app.
const USER_AGENT = 'FitTrack/0.1 (personal calorie tracker)';
const FIELDS = 'code,product_name,brands,quantity,nutriments';

/** EAN-8, UPC-A, EAN-13 and GTIN-14 are all 8–14 digits. */
export const isBarcode = (code: string) => /^\d{8,14}$/.test(code);

export const productUrl = (code: string) => `https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=${FIELDS}`;

const num = (v: unknown) =>
  typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null;

type RawProduct = { code?: string; product_name?: string; brands?: string; quantity?: string; nutriments?: Record<string, unknown> };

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

/** One pack of the product as a meal item, or 100 g when the label has no pack size. */
export function labelToItem(l: Label): MealItem {
  const pack = packGrams(l.quantity);
  const grams = pack ?? 100;
  const f = grams / 100;
  // Skip the brand when the name already has it; brands are sometimes company names ("COCA-COLA SERVICES SA/NV").
  const brandWord = l.brand.split(/\s+/)[0]?.toLowerCase() ?? '';
  const name = l.brand && !l.name.toLowerCase().includes(brandWord) ? `${l.brand} ${l.name}` : l.name;
  return {
    name,
    portion: pack ? `1 pack (${pack} g)` : '100 g',
    grams,
    calories: l.kcal_100g * f,
    protein_g: l.protein_100g * f,
    carbs_g: l.carbs_100g * f,
    fat_g: l.fat_100g * f,
  };
}

/** Looks a barcode up. Null when the product isn't in Open Food Facts or its label data can't be trusted. */
export async function lookupBarcode(code: string, fetcher: typeof fetch = fetch): Promise<Label | null> {
  if (!isBarcode(code)) throw new LookupError("That doesn't look like a food barcode.");
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), LOOKUP_TIMEOUT_MS);
  try {
    const res = await fetcher(productUrl(code), { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' }, signal: ctrl.signal });
    if (res.status === 404) return null;
    if (!res.ok) throw new LookupError(`Open Food Facts answered ${res.status}.`);
    return parseProduct(await res.json());
  } catch (e) {
    if (e instanceof LookupError) throw e;
    throw new LookupError(ctrl.signal.aborted ? 'Open Food Facts took too long to answer.' : "Couldn't reach Open Food Facts. Check your internet connection.");
  } finally {
    clearTimeout(timer);
  }
}
