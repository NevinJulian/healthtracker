import {
  FOOD_LOG_CALORIES_MAX,
  FOOD_LOG_GRAMS_MAX,
  FOOD_LOG_LABEL_MAX,
  FOOD_LOG_MACRO_MAX,
  type FoodProduct,
  type FoodUnit,
} from '../db/database';
import { normaliseNumberCommas } from '../nutrition/parseMeasure';

export interface QuickAddFields {
  label: string;
  calories: string;
  protein: string;
  carbs: string;
  fat: string;
}

export type QuickAddField = keyof QuickAddFields;

export interface QuickAddEntry {
  label: string | null;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  grams?: number;
  unit?: FoodUnit;
  productId?: number;
}

export type QuickAddResult =
  | { valid: true; entry: QuickAddEntry }
  | { valid: false; errors: Partial<Record<QuickAddField | 'grams', string>> };

const DECIMAL = /^(\d+[.,]?\d*|[.,]\d+)$/;

/** Reads a non-negative decimal with a point or a comma; null when empty or malformed. */
export function parseQuickAddNumber(text: string): number | null {
  const trimmed = text.trim();
  if (!DECIMAL.test(trimmed)) return null;
  return Number(normaliseNumberCommas(trimmed).replace(',', '.'));
}

function parseMacro(text: string, name: string): { value: number } | { error: string } {
  if (text.trim() === '') return { value: 0 };
  const value = parseQuickAddNumber(text);
  if (value === null || value > FOOD_LOG_MACRO_MAX) {
    return { error: `${name} must be between 0 and ${FOOD_LOG_MACRO_MAX}` };
  }
  return { value };
}

function caloriesError(): string {
  return `Calories must be above 0 and at most ${FOOD_LOG_CALORIES_MAX}`;
}

export function validateQuickAdd(fields: QuickAddFields): QuickAddResult {
  const errors: Partial<Record<QuickAddField, string>> = {};

  const label = fields.label.trim();
  if (label.length > FOOD_LOG_LABEL_MAX) {
    errors.label = `Label can be at most ${FOOD_LOG_LABEL_MAX} characters`;
  }

  const calories = parseQuickAddNumber(fields.calories);
  if (calories === null || calories <= 0 || calories > FOOD_LOG_CALORIES_MAX) {
    errors.calories = caloriesError();
  }

  const protein = parseMacro(fields.protein, 'Protein');
  const carbs = parseMacro(fields.carbs, 'Carbs');
  const fat = parseMacro(fields.fat, 'Fat');
  if ('error' in protein) errors.protein = protein.error;
  if ('error' in carbs) errors.carbs = carbs.error;
  if ('error' in fat) errors.fat = fat.error;

  if (
    Object.keys(errors).length > 0 ||
    calories === null ||
    'error' in protein ||
    'error' in carbs ||
    'error' in fat
  ) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    entry: {
      label: label === '' ? null : label,
      calories,
      protein: protein.value,
      carbs: carbs.value,
      fat: fat.value,
    },
  };
}

export type PortionMacros = Pick<QuickAddEntry, 'calories' | 'protein' | 'carbs' | 'fat'>;

const round1 = (value: number) => Math.round(value * 10) / 10;

export function portionMacros(
  p: Pick<FoodProduct, 'kcal_100g' | 'protein_100g' | 'carbs_100g' | 'fat_100g'>,
  grams: number
): PortionMacros {
  const per = grams / 100;
  return {
    calories: Math.round(p.kcal_100g * per),
    protein: round1(p.protein_100g * per),
    carbs: round1(p.carbs_100g * per),
    fat: round1(p.fat_100g * per),
  };
}

export function amountLabel(unit: FoodUnit): string {
  return unit === 'ml' ? 'How much did you drink? (ml)' : 'How much did you eat? (g)';
}

export function validatePortion(p: FoodProduct, gramsText: string, unit: FoodUnit = p.unit): QuickAddResult {
  const grams = parseQuickAddNumber(gramsText);
  if (grams === null || grams <= 0 || grams > FOOD_LOG_GRAMS_MAX) {
    const noun = unit === 'ml' ? 'Amount' : 'Grams';
    return { valid: false, errors: { grams: `${noun} must be above 0 and at most ${FOOD_LOG_GRAMS_MAX}` } };
  }

  const macros = portionMacros(p, grams);
  const errors: Partial<Record<QuickAddField, string>> = {};
  if (macros.calories > FOOD_LOG_CALORIES_MAX) errors.calories = `Calories must be between 0 and ${FOOD_LOG_CALORIES_MAX}`;
  for (const [field, name] of [['protein', 'Protein'], ['carbs', 'Carbs'], ['fat', 'Fat']] as const) {
    if (macros[field] > FOOD_LOG_MACRO_MAX) errors[field] = `${name} must be between 0 and ${FOOD_LOG_MACRO_MAX}`;
  }
  if (Object.keys(errors).length > 0) return { valid: false, errors };

  return {
    valid: true,
    entry: {
      label: p.name.trim().slice(0, FOOD_LOG_LABEL_MAX),
      ...macros,
      grams,
      ...(unit === 'ml' ? { unit } : {}),
      productId: p.id,
    },
  };
}

export function formatEntrySummary(entry: {
  calories: number;
  protein: number;
  grams?: number | null;
  unit?: FoodUnit | null;
}): string {
  const summary = `${Math.round(entry.calories)} kcal · ${Math.round(entry.protein)} g protein`;
  return entry.grams == null ? summary : `${round1(entry.grams)} ${entry.unit ?? 'g'} · ${summary}`;
}
