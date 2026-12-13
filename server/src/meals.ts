import { z } from 'zod';

import { structuredCall, type AiResult, type FallbackReason, type ModelPref, type Part } from './ai.js';
import { packGrams, searchLabels, type LabelProduct } from './foodDb.js';

// What the app receives: totals per item (the phone rescales them when grams change).
const MealItem = z.object({
  name: z.string(),
  portion: z.string(),
  grams: z.number().nonnegative(),
  calories: z.number().nonnegative(),
  protein_g: z.number().nonnegative(),
  carbs_g: z.number().nonnegative(),
  fat_g: z.number().nonnegative(),
  saved_food_id: z.string().nullable(),
});

export const MealAnalysis = z.object({
  label: z.string(),
  items: z.array(MealItem),
  notes: z.string(),
});
export type MealAnalysis = z.infer<typeof MealAnalysis>;

export const SavedFood = z.object({
  id: z.string(),
  name: z.string(),
  serving: z.string(),
  grams: z.number(),
  calories: z.number(),
  protein_g: z.number(),
  carbs_g: z.number(),
  fat_g: z.number(),
});
export type SavedFood = z.infer<typeof SavedFood>;

// What the model returns: grams plus nutrition per 100 g. The server does the multiplication, because
// models are good at "what is this and how much" and per-100 g densities, but sloppy at arithmetic.
const ModelItem = z.object({
  name: z.string(),
  portion: z.string(),
  grams: z.number().nonnegative(),
  kcal_100g: z.number().nonnegative(),
  protein_100g: z.number().nonnegative(),
  carbs_100g: z.number().nonnegative(),
  fat_100g: z.number().nonnegative(),
  saved_food_id: z.string().nullable(),
  product_search: z.string().nullable(),
  label_code: z.string().nullable(),
  packs: z.number().positive().nullable().default(null),
  weight_stated: z.boolean().default(false),
});
const ModelAnalysis = z.object({ label: z.string(), items: z.array(ModelItem), notes: z.string() });
type ModelItem = z.infer<typeof ModelItem>;

const RULES = `List what was eaten as items, each with its weight in grams and its nutrition PER 100 g (kcal, protein, carbs, fat).
The app multiplies per-100 g values by grams itself, so never give totals in the per-100 g fields.

Mixed or home-cooked dishes (fried rice, stir-fry, curry, pasta, burrito bowl, sandwich, salad): list the main components
as separate items named "<dish>: <component>" (e.g. "Fried rice: cooked rice", "Fried rice: pork mince", "Fried rice: egg",
"Fried rice: cooking oil"), each with its own grams and per-100 g values. Always include the protein source with a realistic
weight, and the cooking oil, butter, sauces and dressings that are typical for the dish. Simple single foods stay one item.

Use standard food-composition values (e.g. cooked white rice ~130 kcal / 2.7 g protein per 100 g, lean pork mince cooked
~250 kcal / 26 g protein, whole egg ~143 kcal / 12.6 g protein, oil ~884 kcal / 100 g fat, cooked instant (fried) noodles ~190 kcal /
4 g protein / 8 g fat, where one 85 g block weighs ~200 g cooked and is ~380 kcal). Give grams and per-100 g values for the same state
(both cooked, or both dry), never cooked grams with dry values.
Give your single best estimate, not a range.

Packaged products in a photo: if the packaging shows the pack weight, use it. On a nutrition panel the pack weight is the serving
size times the servings per pack (e.g. "Serving size 30 g, servings per package 1" is 30 g); a net weight ("Net wt", "Berat bersih")
also counts. Trust these over batch, date or code stamps and over your own guess. If the panel lists values per 100 g, copy them;
if only per serving, divide by the serving size. Check that grams times kcal per 100 g matches the panel's kcal per serving times
the servings eaten. If no weight is visible and the user gave none, estimate it and say in "notes" that the pack weight is a guess.

"product_search": for packaged or branded products (supermarket items, protein bars, yoghurt pouches, drinks, chain-restaurant
items), a short search query to look up the official label: brand, then product line or flavour, most important words first, e.g.
"YoPRO mango" or "YoPRO Perform mango passionfruit" (no generic words like "pouch" or "pack").
null for unbranded and home-made food, and for saved foods.
"label_code": null unless the user message lists label data and one entry is clearly this exact product (see below).
"packs": for packaged products, how many packs, pouches, bars, cans or bottles were eaten (1 if not said); null for other food.
"weight_stated": true if the user gave the weight or volume (e.g. "200 g", "330 ml") or a part of a pack ("half the bar"), or if
you read the pack weight off the packaging in the photo.
"label" is a short name for the whole meal (e.g. "Pork fried rice and watermelon").
"portion" is a human description of the amount (e.g. "1 cup", "2 slices", "1 pouch").
"saved_food_id" is null unless the item comes from the user's saved foods (see below).
"notes" is one or two sentences on your main assumptions or uncertainty.`;

const SAVED_FOODS_RULES = `The user keeps a list of saved foods with known nutrition (each with a serving in grams). When an item
matches one of them (by name, nickname, or obvious reference like "my shake"), set "saved_food_id" to its id and "grams" to the
amount eaten (e.g. "2 servings" is twice its grams). Only estimate items that don't match a saved food.`;

const LABEL_RULES = `Label data from a product database is listed below for some branded items. If one entry is clearly the exact
product eaten (same brand, product line and flavour), set "label_code" to its code and copy its per-100 g values. A nutrition
panel readable in the photo beats this data: then leave "label_code" null and use the panel. Products in
the same range can differ a lot (e.g. a "Perform" or "high protein" version), so don't pick a near miss; leave "label_code" null
and estimate instead. If the user didn't give an amount, use the pack size from the entry's quantity.`;

const itemSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['name', 'portion', 'grams', 'kcal_100g', 'protein_100g', 'carbs_100g', 'fat_100g', 'saved_food_id', 'product_search', 'label_code', 'packs', 'weight_stated'],
  properties: {
    name: { type: 'string' },
    portion: { type: 'string' },
    grams: { type: 'number' },
    kcal_100g: { type: 'number' },
    protein_100g: { type: 'number' },
    carbs_100g: { type: 'number' },
    fat_100g: { type: 'number' },
    saved_food_id: { type: ['string', 'null'] },
    product_search: { type: ['string', 'null'] },
    label_code: { type: ['string', 'null'] },
    packs: { type: ['number', 'null'] },
    weight_stated: { type: 'boolean' },
  },
};

const analysisSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['label', 'items', 'notes'],
  properties: { label: { type: 'string' }, items: { type: 'array', items: itemSchema }, notes: { type: 'string' } },
};

/** Which model answered, and whether Flash was out of quota so Flash-Lite stepped in. */
export type AiInfo = { model: ModelPref; fellBack: boolean; fallbackReason: FallbackReason; flashBackAt: number | null };
export type MealResult = MealAnalysis & { ai: AiInfo };

const savedFoodsBlock = (foods: SavedFood[]) =>
  foods.length ? `\n\nSaved foods (JSON):\n${JSON.stringify(foods.slice(0, 300))}` : '';

const round1 = (n: number) => Math.round(n * 10) / 10;

type Per100 = { kcal: number; protein: number; carbs: number; fat: number };

/**
 * Calories can't be lower than protein, carbs and fat imply (4/4/9 kcal per gram), so a low figure is lifted to match.
 * Higher is allowed (alcohol, and fibre rounding).
 */
export function checkPer100(p: Per100): Per100 {
  const protein = Math.min(p.protein, 100);
  const carbs = Math.min(p.carbs, 100);
  const fat = Math.min(p.fat, 100);
  const fromMacros = 4 * protein + 4 * carbs + 9 * fat;
  const kcal = Math.min(p.kcal < fromMacros * 0.85 ? fromMacros : p.kcal, 900);
  return { kcal, protein, carbs, fat };
}

/** Turns the model's per-100 g answer into the totals the app stores, using exact numbers for saved foods and label matches. */
export function finalize(raw: z.infer<typeof ModelAnalysis>, savedFoods: SavedFood[], labels: LabelProduct[]): MealAnalysis {
  const savedById = new Map(savedFoods.map((f) => [f.id, f]));
  const labelByCode = new Map(labels.map((l) => [l.code, l]));
  const used: LabelProduct[] = [];
  const items = raw.items.map((it: ModelItem) => {
    const saved = it.saved_food_id ? savedById.get(it.saved_food_id) : undefined;
    const label = it.label_code ? labelByCode.get(it.label_code) : undefined;
    let per100: Per100;
    if (saved && saved.grams > 0) {
      const k = 100 / saved.grams;
      per100 = { kcal: saved.calories * k, protein: saved.protein_g * k, carbs: saved.carbs_g * k, fat: saved.fat_g * k };
    } else if (label) {
      used.push(label);
      per100 = { kcal: label.kcal_100g, protein: label.protein_100g, carbs: label.carbs_100g, fat: label.fat_100g };
    } else {
      per100 = checkPer100({ kcal: it.kcal_100g, protein: it.protein_100g, carbs: it.carbs_100g, fat: it.fat_100g });
    }
    // A matched label's pack size beats the model's guess at the weight, unless the user said how much.
    const pack = label && !it.weight_stated ? packGrams(label.quantity) : null;
    const grams = pack ? pack * (it.packs ?? 1) : it.grams;
    const f = grams / 100;
    return {
      name: it.name,
      portion: pack ? `${it.packs && it.packs !== 1 ? `${it.packs} packs` : '1 pack'} (${pack} g each)` : it.portion,
      grams: Math.round(grams),
      calories: Math.round(per100.kcal * f),
      protein_g: round1(per100.protein * f),
      carbs_g: round1(per100.carbs * f),
      fat_g: round1(per100.fat * f),
      saved_food_id: saved ? saved.id : null,
    };
  });
  const sourceNote = used.length
    ? ` Label values from Open Food Facts: ${used.map((l) => `${l.brand ? `${l.brand} ` : ''}${l.name}${l.quantity ? ` (${l.quantity})` : ''}`).join('; ')}.`
    : '';
  return { label: raw.label, items, notes: `${raw.notes}${sourceNote}`.trim() };
}

const labelBlock = (found: { query: string; products: LabelProduct[] }[]) =>
  found
    .map(
      ({ query, products }) =>
        `Search "${query}":\n${products
          .map((p) => `- code ${p.code}: ${p.brand} ${p.name}${p.quantity ? `, pack ${p.quantity}` : ''}${p.countries.length ? `, sold in ${p.countries.slice(0, 4).map((c) => c.replace(/^\w+:/, '')).join(', ')}` : ''}: per 100 g ${p.kcal_100g} kcal, protein ${p.protein_100g} g, carbs ${p.carbs_100g} g, fat ${p.fat_100g} g`)
          .join('\n')}`,
    )
    .join('\n\n');

/** Skip the label lookup (a second model call) when the first answer already took this long, to stay inside the phone's timeout. */
const LOOKUP_CUTOFF_MS = 35_000;

const aiInfo = ({ model, fellBack, fallbackReason, flashBackAt }: AiResult): AiInfo => ({ model, fellBack, fallbackReason, flashBackAt });

/**
 * Estimate, then look up branded items in the label database and, if any were found, ask again with the label data
 * so the model can pick the exact product. Any failure in the lookup keeps the first estimate.
 */
async function estimate(system: string, input: Part[], userText: string, savedFoods: SavedFood[], effort: 'low' | 'medium', prefer: ModelPref, country: string | null): Promise<MealResult> {
  const start = Date.now();
  // Photos: Flash and Flash-Lite race, so a slow Flash never makes you wait 20 s and then start over.
  const isPhoto = input.some((p) => p.type === 'image');
  const first = await structuredCall({ system, schema: analysisSchema, effort, prefer, hedge: isPhoto, input: [...input, { type: 'text', text: userText }] });
  const draft = ModelAnalysis.parse(first.data);
  const ai = aiInfo(first);
  const estimateOnly = (): MealResult => ({ ...finalize({ ...draft, items: draft.items.map((i) => ({ ...i, label_code: null })) }, savedFoods, []), ai });

  const queries = [...new Set(draft.items.flatMap((i) => (i.product_search?.trim() && !i.saved_food_id ? [i.product_search.trim()] : [])))].slice(0, 3);
  if (!queries.length || Date.now() - start > LOOKUP_CUTOFF_MS) return estimateOnly();

  const found = (await Promise.all(queries.map(async (query) => ({ query, products: await searchLabels(query, { country }) })))).filter((f) => f.products.length);
  if (!found.length) return estimateOnly();

  // Second pass with the label data, on whichever model answered the first (don't wait on a busy Flash twice).
  const second = await structuredCall({
    system: `${system}\n\n${LABEL_RULES}${country ? `\nThe user is in region ${country}: prefer products sold there.` : ''}`,
    schema: analysisSchema,
    effort: 'low',
    prefer: first.model,
    input: [...input, { type: 'text', text: `${userText}\n\nLabel data:\n${labelBlock(found)}` }],
  }).catch(() => null);
  const labelled = second ? ModelAnalysis.safeParse(second.data) : null;
  if (!labelled?.success) return estimateOnly();
  return { ...finalize(labelled.data, savedFoods, found.flatMap((f) => f.products)), ai };
}

export async function analyzeMealPhoto(
  imageBase64: string,
  mediaType: 'image/jpeg' | 'image/png' | 'image/webp',
  hint: string | undefined,
  savedFoods: SavedFood[],
  prefer: ModelPref = 'flash',
  country: string | null = null,
): Promise<MealResult> {
  const system = `You estimate the nutrition of meals from photos for a calorie-tracking app.

Judge portion size from visual cues: plate and bowl size (a standard dinner plate is ~26 cm), container size, utensils, hands, packaging.
Count pieces you can see (meat slices or rolls, meatballs, fish balls, dumplings, prawns, chicken pieces) and estimate the weight per
piece, rather than guessing one lump sum. List each different meat or protein as its own item (e.g. "sliced beef", "lamb rolls",
"pork belly") instead of a generic "meat".
In deep bowls (soups, hotpot, malatang, ramen, pho, laksa, curries) only the top layer shows: allow for noodles, meat and vegetables
under the surface, judged from the bowl's size (a takeaway soup bowl holds about 1-1.5 litres). List broth or soup as its own item and
assume about half of it is drunk unless the user says otherwise; oily or creamy broths (chilli oil, mala, tonkotsu, laksa) carry a
lot of fat. Restaurant and takeaway portions are usually bigger than home portions.
If a nutrition information panel is visible, read its per-100 g values exactly. If branded packaging is visible, fill "product_search".
If the user gives details, trust them over what you infer from the photo. If the photo has no food, return no items and say so in notes.

${RULES}

${SAVED_FOODS_RULES}`;
  const userText = (hint ? `Details from the user: ${hint}` : 'Estimate this meal.') + savedFoodsBlock(savedFoods);
  return estimate(system, [{ type: 'image', data: imageBase64, mime_type: mediaType }], userText, savedFoods, 'medium', prefer, country);
}

export async function estimateMealText(text: string, savedFoods: SavedFood[], prefer: ModelPref = 'flash', country: string | null = null): Promise<MealResult> {
  const system = `You estimate the nutrition of meals that users describe in words, for a calorie-tracking app.

If the user gives an amount (grams, cups, pieces, "large"), use it. Otherwise assume a typical single serving.
For brand names, fill "product_search" so the official label can be looked up; don't rely on remembering label values.

${RULES}

${SAVED_FOODS_RULES}`;
  return estimate(system, [], `What I ate: ${text}${savedFoodsBlock(savedFoods)}`, savedFoods, 'low', prefer, country);
}
