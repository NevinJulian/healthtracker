import { normaliseIngredientName } from './units';

const GRAMS_PER_US_CUP: Record<string, number> = {
  flour: 125,
  sugar: 200,
  'brown sugar': 210,
  'powdered sugar': 120,
  'icing sugar': 120,
  rice: 185,
  oats: 90,
  'cocoa powder': 85,
  cocoa: 85,
  'unsweetened cocoa': 85,
  cacao: 85,
  'cacao powder': 85,
  breadcrumbs: 110,
  mehl: 125,
  zucker: 200,
  'brauner zucker': 210,
  puderzucker: 120,
  reis: 185,
  haferflocken: 90,
  kakao: 85,
  kakaopulver: 85,
  paniermehl: 110,
  semmelbrösel: 110,
};

const COOKED_RICE_GRAMS_PER_CUP = 160;

export const ML_PER_FLUID_OUNCE = 29.57;

const CUPS_PER_UNIT: Record<string, number> = {
  cup: 1,
  tbsp: 1 / 16,
  tsp: 1 / 48,
  ml: 1 / 240,
  dl: 100 / 240,
  l: 1000 / 240,
  floz: ML_PER_FLUID_OUNCE / 240,
};

const KEYWORDS = Object.keys(GRAMS_PER_US_CUP).sort((a, b) => b.length - a.length);

/** Grams per US cup of a dry ingredient, or undefined when it has no entry. */
export function gramsPerCup(name: string): number | undefined {
  const normalised = normaliseIngredientName(name).split(',')[0].replace(/\s+/g, ' ').trim();
  const keyword = KEYWORDS.find((k) => normalised.endsWith(k));
  // normaliseIngredientName strips a leading "cooked", so read it from the raw name
  const raw = name.toLowerCase().replace(/\([^)]*\)/g, '').split(',')[0];
  if (keyword === 'rice' && /(^|\s|pre-)cooked\s/.test(raw)) return COOKED_RICE_GRAMS_PER_CUP;
  return keyword === undefined ? undefined : GRAMS_PER_US_CUP[keyword];
}

export function dryGoodGrams(name: string, quantity: number, unit: string): number | undefined {
  const key = unit.toLowerCase().trim();
  if (!Object.prototype.hasOwnProperty.call(CUPS_PER_UNIT, key)) return undefined;
  const perCup = gramsPerCup(name);
  return perCup === undefined ? undefined : quantity * CUPS_PER_UNIT[key] * perCup;
}
