import type { FoodProductInput } from '../db/database';

export interface ProductFormFields {
  name: string;
  kcal: string;
  protein: string;
  carbs: string;
  fat: string;
  packageG: string;
}

export type ProductFormField = keyof ProductFormFields;

export type ProductFormResult =
  | { valid: true; input: FoodProductInput }
  | { valid: false; errors: Partial<Record<ProductFormField, string>> };

export function validateProductForm(_fields: ProductFormFields): ProductFormResult {
  return { valid: false, errors: {} };
}
