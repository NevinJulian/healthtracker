import type { FoodProduct } from '../db/database';

export interface ProductDraft {
  barcode: string;
  name: string;
  kcal100g: number | null;
  protein100g: number | null;
  carbs100g: number | null;
  fat100g: number | null;
  packageG: number | null;
}

export type BarcodeLookup =
  | { kind: 'product'; product: FoodProduct; fromMemory: boolean }
  | {
      kind: 'manual';
      draft: ProductDraft;
      reason: 'not-found' | 'incomplete' | 'offline' | 'rate-limited' | 'failed';
    };

export function parsePackageG(_quantity?: string): number | null {
  return null;
}

export function parseOffProduct(_barcode: string, _json: unknown): ProductDraft | null {
  return null;
}

export async function lookupBarcode(barcode: string, _signal?: AbortSignal): Promise<BarcodeLookup> {
  return {
    kind: 'manual',
    reason: 'not-found',
    draft: {
      barcode,
      name: '',
      kcal100g: null,
      protein100g: null,
      carbs100g: null,
      fat100g: null,
      packageG: null,
    },
  };
}
