import { isSeededRecipe } from '../database';

// ─── isSeededRecipe ───────────────────────────────────────────────────────────

describe('isSeededRecipe', () => {
  it('returns true for r001 through r100 (seeded ids)', () => {
    expect(isSeededRecipe('r001')).toBe(true);
    expect(isSeededRecipe('r050')).toBe(true);
    expect(isSeededRecipe('r100')).toBe(true);
  });

  it('returns false for custom-* ids', () => {
    expect(isSeededRecipe('custom-1717000000000')).toBe(false);
    expect(isSeededRecipe('custom-0')).toBe(false);
  });

  it('returns false for mealdb-* ids', () => {
    expect(isSeededRecipe('mealdb-52772')).toBe(false);
    expect(isSeededRecipe('mealdb-12345')).toBe(false);
  });

  it('returns false for ids that look similar but do not match the pattern', () => {
    // Too many digits
    expect(isSeededRecipe('r1000')).toBe(false);
    // Too few digits
    expect(isSeededRecipe('r01')).toBe(false);
    // Wrong prefix
    expect(isSeededRecipe('R001')).toBe(false);
    // Empty string
    expect(isSeededRecipe('')).toBe(false);
  });
});
