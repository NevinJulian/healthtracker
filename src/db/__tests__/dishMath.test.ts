import { dishPortionMacros, dishTotals, leftGrams } from '../dishMath';

const item = (grams: number, kcal: number, p: number, c: number, f: number) => ({
  grams,
  kcal_100g: kcal,
  protein_100g: p,
  carbs_100g: c,
  fat_100g: f,
});

describe('dishTotals', () => {
  it('sums the items from their per-100 g values without rounding', () => {
    const totals = dishTotals([
      item(200, 100, 10, 20, 5),
      item(50, 884, 0, 0, 100),
      item(150, 50, 3.3, 7.7, 0.1),
    ]);
    expect(totals.calories).toBeCloseTo(717, 9);
    expect(totals.protein).toBeCloseTo(24.95, 9);
    expect(totals.carbs).toBeCloseTo(51.55, 9);
    expect(totals.fat).toBeCloseTo(60.15, 9);
  });

  it('is all zero for no items', () => {
    expect(dishTotals([])).toEqual({ calories: 0, protein: 0, carbs: 0, fat: 0 });
  });
});

describe('dishPortionMacros', () => {
  it('gives 400 g of a 1200 g dish a third of the total, kcal whole and macros to 0.1 g', () => {
    const totals = { calories: 1000, protein: 100, carbs: 51.55, fat: 20 };
    expect(dishPortionMacros(totals, 1200, 400)).toEqual({ calories: 333, protein: 33.3, carbs: 17.2, fat: 6.7 });
  });

  it('rounds each third from the unrounded total, so the parts need not add up', () => {
    const totals = { calories: 100, protein: 10, carbs: 10, fat: 10 };
    expect(dishPortionMacros(totals, 300, 100)).toEqual({ calories: 33, protein: 3.3, carbs: 3.3, fat: 3.3 });
  });
});

describe('leftGrams', () => {
  it('is the cooked weight minus the portions', () => {
    expect(leftGrams(1200, 700)).toBe(500);
  });

  it('clamps at 0 when the portions exceed the cooked weight', () => {
    expect(leftGrams(1000, 1200)).toBe(0);
  });

  it('is null without a cooked weight', () => {
    expect(leftGrams(null, 100)).toBeNull();
  });

  it('does not leave float dust', () => {
    expect(leftGrams(1000, 333.33 * 3)).toBe(0.01);
  });
});
