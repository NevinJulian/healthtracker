import {
  FOOD_PRODUCT_KCAL_MAX,
  FOOD_PRODUCT_MACRO_MAX,
  FOOD_PRODUCT_NAME_MAX,
  FOOD_PRODUCT_PACKAGE_MAX,
  type FoodProductInput,
  type FoodUnit,
} from '../db/database';
import { parseQuickAddNumber } from './quickAddInput';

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

/** The input comes back without a barcode or id; the caller sets those. */
export function validateProductForm(fields: ProductFormFields, unit: FoodUnit = 'g'): ProductFormResult {
  const errors: Partial<Record<ProductFormField, string>> = {};

  const name = fields.name.trim();
  if (name === '' || name.length > FOOD_PRODUCT_NAME_MAX) {
    errors.name = `Name must be 1 to ${FOOD_PRODUCT_NAME_MAX} characters`;
  }

  const kcal = parseQuickAddNumber(fields.kcal);
  if (kcal === null || kcal > FOOD_PRODUCT_KCAL_MAX) {
    errors.kcal = `Calories must be between 0 and ${FOOD_PRODUCT_KCAL_MAX}`;
  }

  const macro = (field: 'protein' | 'carbs' | 'fat', label: string): number | null => {
    const value = parseQuickAddNumber(fields[field]);
    if (value === null || value > FOOD_PRODUCT_MACRO_MAX) {
      errors[field] = `${label} must be between 0 and ${FOOD_PRODUCT_MACRO_MAX}`;
      return null;
    }
    return value;
  };
  const protein = macro('protein', 'Protein');
  const carbs = macro('carbs', 'Carbs');
  const fat = macro('fat', 'Fat');

  let packageG: number | null = null;
  if (fields.packageG.trim() !== '') {
    packageG = parseQuickAddNumber(fields.packageG);
    if (packageG === null || packageG <= 0 || packageG > FOOD_PRODUCT_PACKAGE_MAX) {
      errors.packageG = `Package size must be above 0 and at most ${FOOD_PRODUCT_PACKAGE_MAX}`;
    }
  }

  if (Object.keys(errors).length > 0 || kcal === null || protein === null || carbs === null || fat === null) {
    return { valid: false, errors };
  }
  return {
    valid: true,
    input: {
      barcode: null,
      name,
      kcal100g: kcal,
      protein100g: protein,
      carbs100g: carbs,
      fat100g: fat,
      packageG,
      ...(unit === 'ml' ? { unit } : {}),
      source: 'manual',
    },
  };
}
