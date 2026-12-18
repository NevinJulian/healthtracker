import {
  FOOD_LOG_CALORIES_MAX,
  FOOD_LOG_LABEL_MAX,
  FOOD_LOG_MACRO_MAX,
  type FoodProduct,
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

export function validateQuickAdd(fields: QuickAddFields): QuickAddResult {
  const errors: Partial<Record<QuickAddField, string>> = {};

  const label = fields.label.trim();
  if (label.length > FOOD_LOG_LABEL_MAX) {
    errors.label = `Label can be at most ${FOOD_LOG_LABEL_MAX} characters`;
  }

  const calories = parseQuickAddNumber(fields.calories);
  if (calories === null || calories <= 0 || calories > FOOD_LOG_CALORIES_MAX) {
    errors.calories = `Calories must be above 0 and at most ${FOOD_LOG_CALORIES_MAX}`;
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

export function portionMacros(
  _p: Pick<FoodProduct, 'kcal_100g' | 'protein_100g' | 'carbs_100g' | 'fat_100g'>,
  _grams: number
): PortionMacros {
  return { calories: 0, protein: 0, carbs: 0, fat: 0 };
}

export function validatePortion(_p: FoodProduct, _gramsText: string): QuickAddResult {
  return { valid: false, errors: {} };
}

export function formatEntrySummary(entry: { calories: number; protein: number; grams?: number | null }): string {
  return `${Math.round(entry.calories)} kcal · ${Math.round(entry.protein)} g protein`;
}
