import type { SQLiteDatabase } from 'expo-sqlite';

import { labelToItem, lookupBarcode, uniqueFoodName } from './barcode';
import { addFood, getKV, setKV, type SavedFood } from './db';

/** Settings key holding { [barcode]: savedFoodId }, so a product scanned before is instant and works offline. */
const BARCODES_KEY = 'barcodes';

async function savedFood(db: SQLiteDatabase, id: string): Promise<SavedFood | null> {
  return db.getFirstAsync<SavedFood>('SELECT id, name, serving, grams, calories, protein_g, carbs_g, fat_g FROM foods WHERE id = ?', id);
}

/** The saved food a barcode was scanned into before, if it still exists. */
export async function foodForBarcode(db: SQLiteDatabase, code: string): Promise<SavedFood | null> {
  const map = (await getKV<Record<string, string>>(db, BARCODES_KEY)) ?? {};
  return map[code] ? savedFood(db, map[code]) : null;
}

async function rememberBarcode(db: SQLiteDatabase, code: string, foodId: string) {
  const map = (await getKV<Record<string, string>>(db, BARCODES_KEY)) ?? {};
  await setKV(db, BARCODES_KEY, { ...map, [code]: foodId });
}

/**
 * Turns a scanned barcode into a saved food: the one from an earlier scan, or a new one from Open Food Facts.
 * A product is only ever added, never written over an existing food.
 * Null when the product isn't found. Throws LookupError when the lookup itself fails (e.g. no internet).
 */
export async function foodFromBarcode(db: SQLiteDatabase, code: string): Promise<SavedFood | null> {
  const known = await foodForBarcode(db, code);
  if (known) return known;
  const label = await lookupBarcode(code);
  if (!label) return null;
  // Always a new food: a same-named one (saved by hand, or the same product in another size) is never overwritten.
  const item = labelToItem(label);
  const taken = (await db.getAllAsync<{ name: string }>('SELECT name FROM foods')).map((f) => f.name);
  const id = await addFood(db, { ...item, name: uniqueFoodName(item.name, item.grams, taken) });
  await rememberBarcode(db, code, id);
  return savedFood(db, id);
}
