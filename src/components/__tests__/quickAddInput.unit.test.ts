import type { FoodProduct } from '../../db/database';
import { formatEntrySummary, validatePortion } from '../quickAddInput';

const BEER: FoodProduct = {
  id: 7,
  barcode: '5000159407236',
  name: 'Lager',
  kcal_100g: 43,
  protein_100g: 0.4,
  carbs_100g: 3,
  fat_100g: 0,
  package_g: 500,
  unit: 'ml',
  source: 'off',
  updated_at: '2026-12-18T10:00:00.000Z',
};

describe('formatEntrySummary with a unit', () => {
  it('prints ml for a drink', () => {
    expect(formatEntrySummary({ calories: 215, protein: 2, grams: 500, unit: 'ml' })).toBe('500 ml · 215 kcal · 2 g protein');
  });

  it.each([null, undefined, 'g' as const])('prints g for the unit %p', (unit) => {
    expect(formatEntrySummary({ calories: 150, protein: 5, grams: 150, unit })).toBe('150 g · 150 kcal · 5 g protein');
  });

  it('prints no amount without grams', () => {
    expect(formatEntrySummary({ calories: 150, protein: 5, unit: 'ml' })).toBe('150 kcal · 5 g protein');
  });
});

describe('validatePortion with a drink', () => {
  it('carries the product unit and scales per 100 ml', () => {
    expect(validatePortion(BEER, '500')).toEqual({
      valid: true,
      entry: { label: 'Lager', calories: 215, protein: 2, carbs: 15, fat: 0, grams: 500, unit: 'ml', productId: 7 },
    });
  });

  it('leaves the entry without a unit when g is passed over an ml product', () => {
    const result = validatePortion(BEER, '500', 'g');
    expect(result.valid && result.entry.unit).toBeUndefined();
  });

  it('keeps a gram product without a unit', () => {
    const result = validatePortion({ ...BEER, unit: 'g' }, '100');
    expect(result.valid && result.entry.unit).toBeUndefined();
  });

  it('words the amount error with Amount for ml and Grams for g', () => {
    const ml = validatePortion(BEER, '0');
    const g = validatePortion({ ...BEER, unit: 'g' }, '0');
    expect(!ml.valid && ml.errors.grams).toBe('Amount must be above 0 and at most 5000');
    expect(!g.valid && g.errors.grams).toBe('Grams must be above 0 and at most 5000');
  });
});
