import {
  FOOD_PRODUCT_KCAL_MAX,
  FOOD_PRODUCT_MACRO_MAX,
  FOOD_PRODUCT_NAME_MAX,
  FOOD_PRODUCT_PACKAGE_MAX,
  getFoodProductByBarcode,
  isValidBarcode,
  upsertFoodProduct,
  type FoodProduct,
  type FoodUnit,
  type FoodProductInput,
} from '../db/database';
import { fetchJson, FetchJsonError } from './fetchJson';
import { assertOffNotPaused, OFF_HEADERS, pauseOffAfter429 } from './openfoodfacts';

export interface ProductDraft {
  barcode: string;
  name: string;
  kcal100g: number | null;
  protein100g: number | null;
  carbs100g: number | null;
  fat100g: number | null;
  packageG: number | null;
  unit?: FoodUnit;
}

export type BarcodeLookup =
  | { kind: 'product'; product: FoodProduct; fromMemory: boolean }
  | {
      kind: 'manual';
      draft: ProductDraft;
      reason: 'not-found' | 'incomplete' | 'offline' | 'rate-limited' | 'failed';
    };

const OFF_PRODUCT_URL = 'https://world.openfoodfacts.org/api/v2/product/';
const OFF_FIELDS = 'product_name,brands,generic_name,quantity,nutriments';
const KJ_PER_KCAL = 4.184;

type Json = Record<string, unknown>;

function asObject(value: unknown): Json | null {
  return typeof value === 'object' && value !== null ? (value as Json) : null;
}

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function asNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && /^\s*-?\d+(\.\d+)?\s*$/.test(value)) return Number(value);
  return null;
}

const round1 = (value: number) => Math.round(value * 10) / 10;

/** Reads "500 g" or "330 ml" (ml counted as g); any other unit, a zero or an absurd size gives null. */
export function parsePackageG(quantity?: string): number | null {
  const match = /^\s*(\d+(?:[.,]\d+)?)\s*(?:g|ml)\s*$/i.exec(quantity ?? '');
  if (!match) return null;
  const grams = Number(match[1].replace(',', '.'));
  return grams > 0 && grams <= FOOD_PRODUCT_PACKAGE_MAX ? grams : null;
}

const PACK_FACTOR: Record<string, number> = { g: 1, kg: 1000, ml: 1, cl: 10, l: 1000 };

/** Reads "500 g", "1 kg", "50 cl" or "0,5 l" into g or ml; the unit is ml whenever the text ends in ml, cl or l, even with no usable amount. */
export function parsePackSize(quantity?: string): { amount: number | null; unit: FoodUnit } {
  const text = quantity ?? '';
  const unit: FoodUnit = /\d\s*(?:ml|cl|l)\s*$/i.test(text) ? 'ml' : 'g';
  const match = /^\s*(\d+(?:[.,]\d+)?)\s*(kg|g|ml|cl|l)\s*$/i.exec(text);
  if (!match) return { amount: null, unit };
  const amount = Math.round(Number(match[1].replace(',', '.')) * PACK_FACTOR[match[2].toLowerCase()] * 100) / 100;
  return { amount: amount > 0 && amount <= FOOD_PRODUCT_PACKAGE_MAX ? amount : null, unit };
}

/** Null when the response holds no product; otherwise whatever it had, with null for what is missing. */
export function parseOffProduct(barcode: string, json: unknown): ProductDraft | null {
  const root = asObject(json);
  const product = asObject(root?.product);
  if (!root || !product || root.status === 0) return null;

  const brand = asText(product.brands).split(',')[0].trim();
  const name = (
    asText(product.product_name) || [brand, asText(product.generic_name)].filter(Boolean).join(' ')
  ).slice(0, FOOD_PRODUCT_NAME_MAX);

  const nutriments = asObject(product.nutriments) ?? {};
  const protein = asNumber(nutriments.proteins_100g);
  const carbs = asNumber(nutriments.carbohydrates_100g);
  const fat = asNumber(nutriments.fat_100g);
  const kcal = asNumber(nutriments['energy-kcal_100g']);
  const kj = asNumber(nutriments['energy-kj_100g']);
  let energy = kcal;
  if (energy === null && kj !== null) energy = round1(kj / KJ_PER_KCAL);
  if (energy === null && protein !== null && carbs !== null && fat !== null) {
    energy = round1(4 * protein + 4 * carbs + 9 * fat);
  }

  const pack = parsePackSize(asText(product.quantity));
  return {
    barcode,
    name,
    kcal100g: energy,
    protein100g: protein,
    carbs100g: carbs,
    fat100g: fat,
    packageG: pack.amount,
    unit: pack.unit,
  };
}

function inRange(value: number | null, max: number): value is number {
  return value !== null && value >= 0 && value <= max;
}

function toInput(draft: ProductDraft): FoodProductInput | null {
  const { kcal100g, protein100g, carbs100g, fat100g } = draft;
  if (
    draft.name === '' ||
    !inRange(kcal100g, FOOD_PRODUCT_KCAL_MAX) ||
    !inRange(protein100g, FOOD_PRODUCT_MACRO_MAX) ||
    !inRange(carbs100g, FOOD_PRODUCT_MACRO_MAX) ||
    !inRange(fat100g, FOOD_PRODUCT_MACRO_MAX)
  ) {
    return null;
  }
  return {
    barcode: draft.barcode,
    name: draft.name,
    kcal100g,
    protein100g,
    carbs100g,
    fat100g,
    packageG: draft.packageG,
    ...(draft.unit === 'ml' ? { unit: draft.unit } : {}),
    source: 'off',
  };
}

function emptyDraft(barcode: string): ProductDraft {
  return {
    barcode,
    name: '',
    kcal100g: null,
    protein100g: null,
    carbs100g: null,
    fat100g: null,
    packageG: null,
  };
}

/**
 * Remembered product first, then Open Food Facts. A complete Open Food Facts
 * product is saved; anything else comes back as a draft for the form. Network
 * failures never throw; a database write error does.
 */
export async function lookupBarcode(barcode: string, signal?: AbortSignal): Promise<BarcodeLookup> {
  const manual = (reason: 'not-found' | 'incomplete' | 'offline' | 'rate-limited' | 'failed', draft = emptyDraft(barcode)): BarcodeLookup => ({
    kind: 'manual',
    reason,
    draft,
  });
  if (!isValidBarcode(barcode)) return manual('failed');

  const known = await getFoodProductByBarcode(barcode);
  if (known) return { kind: 'product', product: known, fromMemory: true };

  try {
    assertOffNotPaused();
  } catch {
    return manual('rate-limited');
  }

  let json: unknown;
  try {
    json = await fetchJson<unknown>(`${OFF_PRODUCT_URL}${barcode}.json?fields=${OFF_FIELDS}`, {
      signal,
      headers: OFF_HEADERS,
    });
  } catch (err) {
    if (err instanceof FetchJsonError) {
      if (err.status === 404) return manual('not-found');
      if (err.status === 429) {
        pauseOffAfter429(err);
        return manual('rate-limited');
      }
      if (err.status === undefined && /timed out|Network request failed/.test(err.message)) {
        return manual('offline');
      }
    }
    return manual('failed');
  }

  const draft = parseOffProduct(barcode, json);
  if (!draft) return manual('not-found');
  const input = toInput(draft);
  if (!input) return manual('incomplete', draft);
  return { kind: 'product', product: await upsertFoodProduct(input), fromMemory: false };
}
