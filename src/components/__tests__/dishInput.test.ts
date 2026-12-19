import { NUTRITION_TABLE } from '../../nutrition/nutritionTable';
import { parseGrams, searchBasics, wholePackLabel } from '../dishInput';

describe('searchBasics', () => {
  it('gives olive oil 900 kcal from 4/4/9 and ignores the table kcal', () => {
    const match = searchBasics('olive oil').find((m) => m.name === 'olive oil');
    expect(match).toEqual({ name: 'olive oil', kcal100g: 900, protein100g: 0, carbs100g: 0, fat100g: 100 });
  });

  it('matches on a substring, case-insensitively', () => {
    expect(searchBasics('OLIVE').map((m) => m.name)).toContain('olive oil');
    expect(searchBasics('zzzz-no-such')).toEqual([]);
  });

  it('offers every table entry within the product limits', () => {
    const all = searchBasics('');
    expect(all).toHaveLength(Object.keys(NUTRITION_TABLE).length);
    for (const m of all) {
      expect(m.kcal100g).toBeGreaterThanOrEqual(0);
      expect(m.kcal100g).toBeLessThanOrEqual(900);
      for (const v of [m.protein100g, m.carbs100g, m.fat100g]) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(100);
      }
    }
  });
});

describe('parseGrams', () => {
  it('reads a point or comma decimal', () => {
    expect(parseGrams('250')).toBe(250);
    expect(parseGrams('12,5')).toBe(12.5);
  });

  it('rejects empty, zero, text and values over the maximum', () => {
    expect(parseGrams('')).toBeNull();
    expect(parseGrams('0')).toBeNull();
    expect(parseGrams('abc')).toBeNull();
    expect(parseGrams('10001')).toBeNull();
    expect(parseGrams('10000')).toBe(10000);
    expect(parseGrams('6000', 5000)).toBeNull();
  });
});

describe('wholePackLabel', () => {
  it('names the pack size to 0.1 g', () => {
    expect(wholePackLabel(500)).toBe('Whole pack (500 g)');
    expect(wholePackLabel(212.54)).toBe('Whole pack (212.5 g)');
  });
});
