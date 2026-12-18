import type { FoodProduct } from '../../db/database';
import { formatEntrySummary, portionMacros, validatePortion } from '../quickAddInput';

function product(overrides: Partial<FoodProduct> = {}): FoodProduct {
  return {
    id: 7,
    barcode: '5000159407236',
    name: 'Greek yoghurt',
    kcal_100g: 100,
    protein_100g: 3.33,
    carbs_100g: 4,
    fat_100g: 5,
    package_g: 500,
    source: 'manual',
    updated_at: '2026-12-18T10:00:00.000Z',
    ...overrides,
  };
}

describe('portionMacros', () => {
  it('scales per-100 g values to the portion', () => {
    expect(portionMacros(product(), 150)).toEqual({ calories: 150, protein: 5, carbs: 6, fat: 7.5 });
  });

  it('rounds kcal to a whole number and macros to 0.1 g', () => {
    const p = product({ kcal_100g: 52, protein_100g: 0.3, carbs_100g: 14, fat_100g: 0.2 });
    expect(portionMacros(p, 33)).toEqual({ calories: 17, protein: 0.1, carbs: 4.6, fat: 0.1 });
  });
});

describe('validatePortion', () => {
  it('builds an entry with the label, grams, product id and computed macros', () => {
    const result = validatePortion(product(), '150');
    expect(result).toEqual({
      valid: true,
      entry: { label: 'Greek yoghurt', calories: 150, protein: 5, carbs: 6, fat: 7.5, grams: 150, productId: 7 },
    });
  });

  it('reads a decimal comma', () => {
    const result = validatePortion(product(), '12,5');
    expect(result.valid && result.entry.grams).toBe(12.5);
  });

  it('cuts a 70 character name to 60', () => {
    const result = validatePortion(product({ name: ` ${'a'.repeat(70)}` }), '100');
    expect(result.valid && result.entry.label).toBe('a'.repeat(60));
  });

  it.each(['', '  ', '0', 'abc', '-5', '5001', '1e3'])('rejects the grams %p', (text) => {
    const result = validatePortion(product(), text);
    expect(result.valid).toBe(false);
    expect(!result.valid && result.errors.grams).toEqual(expect.any(String));
  });

  it('accepts 5000 grams when the macros stay within the limits', () => {
    const result = validatePortion(product({ kcal_100g: 100, protein_100g: 5, carbs_100g: 5, fat_100g: 5 }), '5000');
    expect(result.valid).toBe(true);
  });

  it('rejects calories above 5000', () => {
    const result = validatePortion(product({ kcal_100g: 900 }), '600');
    expect(!result.valid && result.errors.calories).toBe('Calories must be above 0 and at most 5000');
  });

  it('rejects a macro above 500', () => {
    const result = validatePortion(product({ kcal_100g: 100, protein_100g: 100 }), '501');
    expect(!result.valid && result.errors.protein).toEqual(expect.any(String));
  });

  it('rejects a portion whose calories round to 0', () => {
    const tiny = validatePortion(product({ kcal_100g: 100 }), '0.4');
    const free = validatePortion(product({ kcal_100g: 0 }), '100');
    expect(!tiny.valid && tiny.errors.calories).toBe('Calories must be above 0 and at most 5000');
    expect(!free.valid && free.errors.calories).toBe('Calories must be above 0 and at most 5000');
  });
});

describe('formatEntrySummary', () => {
  it('is unchanged without grams', () => {
    expect(formatEntrySummary({ calories: 225.4, protein: 5.6 })).toBe('225 kcal · 6 g protein');
    expect(formatEntrySummary({ calories: 225.4, protein: 5.6, grams: null })).toBe('225 kcal · 6 g protein');
  });

  it('leads with the grams when there are some', () => {
    expect(formatEntrySummary({ calories: 225, protein: 5.6, grams: 150 })).toBe('150 g · 225 kcal · 6 g protein');
    expect(formatEntrySummary({ calories: 8, protein: 0, grams: 12.5 })).toBe('12.5 g · 8 kcal · 0 g protein');
  });
});
