import { z } from 'zod';

import { structuredCall, type FallbackReason, type ModelPref } from './ai.js';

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

const RULES = `For each distinct food or drink, estimate the portion in grams and its calories, protein, carbs and fat.
Account for hidden calories that are typical for the dish: cooking oil, butter, dressings, sauces, sugar in drinks.
Give your single best estimate, not a range. Users can adjust grams afterwards, so make each item's numbers consistent with its grams.

"label" is a short name for the whole meal (e.g. "Chicken burrito bowl").
"portion" is a human description of the amount (e.g. "1 cup", "2 slices", "1 medium").
"saved_food_id" is null unless the item comes from the user's saved foods (see below).
"notes" is one or two sentences on your main assumptions or uncertainty.`;

const SAVED_FOODS_RULES = `The user keeps a list of saved foods with known nutrition. When an item matches one of them
(by name, nickname, or obvious reference like "my shake"), use that saved food's nutrition exactly, scaled to the amount
mentioned (e.g. "2 servings" doubles it), and set "saved_food_id" to its id. Only fall back to your own estimate for items
that don't match a saved food.`;

const itemSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['name', 'portion', 'grams', 'calories', 'protein_g', 'carbs_g', 'fat_g', 'saved_food_id'],
  properties: {
    name: { type: 'string' },
    portion: { type: 'string' },
    grams: { type: 'number' },
    calories: { type: 'number' },
    protein_g: { type: 'number' },
    carbs_g: { type: 'number' },
    fat_g: { type: 'number' },
    saved_food_id: { type: ['string', 'null'] },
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

export async function analyzeMealPhoto(
  imageBase64: string,
  mediaType: 'image/jpeg' | 'image/png' | 'image/webp',
  hint: string | undefined,
  savedFoods: SavedFood[],
  prefer: ModelPref = 'flash',
): Promise<MealResult> {
  const system = `You estimate the nutrition of meals from photos for a calorie-tracking app.

Judge portion size from visual cues: plate and bowl size (a standard dinner plate is ~26 cm), utensils, hands, packaging.
If the user gives details, trust them over what you infer from the photo. If the photo has no food, return no items and say so in notes.

${RULES}

${SAVED_FOODS_RULES}`;
  const out = await structuredCall({
    system,
    schema: analysisSchema,
    effort: 'medium',
    prefer,
    input: [
      { type: 'image', data: imageBase64, mime_type: mediaType },
      { type: 'text', text: (hint ? `Details from the user: ${hint}` : 'Estimate this meal.') + savedFoodsBlock(savedFoods) },
    ],
  });
  return { ...MealAnalysis.parse(out.data), ai: { model: out.model, fellBack: out.fellBack, fallbackReason: out.fallbackReason, flashBackAt: out.flashBackAt } };
}

export async function estimateMealText(text: string, savedFoods: SavedFood[], prefer: ModelPref = 'flash'): Promise<MealResult> {
  const system = `You estimate the nutrition of meals that users describe in words, for a calorie-tracking app.

If the user gives an amount (grams, cups, pieces, "large"), use it. Otherwise assume a typical single serving.
If they name a brand or restaurant item you know, use its published nutrition.

${RULES}

${SAVED_FOODS_RULES}`;
  const out = await structuredCall({
    system,
    schema: analysisSchema,
    effort: 'low',
    prefer,
    input: [{ type: 'text', text: `What I ate: ${text}${savedFoodsBlock(savedFoods)}` }],
  });
  return { ...MealAnalysis.parse(out.data), ai: { model: out.model, fellBack: out.fellBack, fallbackReason: out.fallbackReason, flashBackAt: out.flashBackAt } };
}
