import { DISH_ITEM_GRAMS_MAX, type FoodUnit } from '../db/database';
import { NUTRITION_TABLE } from '../nutrition/nutritionTable';
import { parseQuickAddNumber } from './quickAddInput';

export interface BasicsMatch {
  name: string;
  kcal100g: number;
  protein100g: number;
  carbs100g: number;
  fat100g: number;
}

const round1 = (value: number) => Math.round(value * 10) / 10;

/** Substring match on the built-in table; kcal comes from 4/4/9, not from the table's own figure. */
export function searchBasics(query: string): BasicsMatch[] {
  const needle = query.trim().toLowerCase();
  return Object.entries(NUTRITION_TABLE)
    .filter(([name]) => name.includes(needle))
    .map(([name, n]) => ({
      name,
      kcal100g: round1(4 * n.protein + 4 * n.carbs + 9 * n.fat),
      protein100g: n.protein,
      carbs100g: n.carbs,
      fat100g: n.fat,
    }))
    .sort((a, b) => Number(b.name.startsWith(needle)) - Number(a.name.startsWith(needle)) || a.name.localeCompare(b.name));
}

export function parseGrams(text: string, max: number = DISH_ITEM_GRAMS_MAX): number | null {
  const grams = parseQuickAddNumber(text);
  return grams === null || grams <= 0 || grams > max ? null : grams;
}

export function wholePackLabel(packageG: number, unit: FoodUnit = 'g'): string {
  return `Whole pack (${round1(packageG)} ${unit})`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function dateLabel(key: string): string {
  const [, m, d] = key.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]}`;
}

export function leftLabel(leftG: number | null): string {
  return leftG === null ? 'set cooked weight' : `${round1(leftG)} g left`;
}
