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

const round1 = (value: number) => Math.round(value * 10) / 10;
const round2 = (value: number) => Math.round(value * 100) / 100;

export function dishTotals(items: DishItemValues[]): DishTotals {
  const totals: DishTotals = { calories: 0, protein: 0, carbs: 0, fat: 0 };
  for (const item of items) {
    const per = item.grams / 100;
    totals.calories += item.kcal_100g * per;
    totals.protein += item.protein_100g * per;
    totals.carbs += item.carbs_100g * per;
    totals.fat += item.fat_100g * per;
  }
  return totals;
}

export function dishPortionMacros(totals: DishTotals, cookedWeightG: number, grams: number): DishTotals {
  const share = grams / cookedWeightG;
  return {
    calories: Math.round(totals.calories * share),
    protein: round1(totals.protein * share),
    carbs: round1(totals.carbs * share),
    fat: round1(totals.fat * share),
  };
}

export function leftGrams(cookedWeightG: number | null, portionGrams: number): number | null {
  return cookedWeightG === null ? null : Math.max(0, round2(cookedWeightG - portionGrams));
}
