export interface DishTotals {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
}

export interface DishItemValues {
  grams: number;
  kcal_100g: number;
  protein_100g: number;
  carbs_100g: number;
  fat_100g: number;
}

export function dishTotals(_items: DishItemValues[]): DishTotals {
  return { calories: 0, protein: 0, carbs: 0, fat: 0 };
}

export function dishPortionMacros(_totals: DishTotals, _cookedWeightG: number, _grams: number): DishTotals {
  return { calories: 0, protein: 0, carbs: 0, fat: 0 };
}

export function leftGrams(_cookedWeightG: number | null, _portionGrams: number): number | null {
  return null;
}
