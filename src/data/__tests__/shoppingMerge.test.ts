import { shoppingKey, unitsCompatible, mergedQuantity } from '../shoppingMerge';

describe('shoppingKey', () => {
  it('lowercases, keeps text before the first comma outside brackets and collapses spaces', () => {
    expect(shoppingKey('  Onion, diced ')).toBe('onion');
    expect(shoppingKey('Garlic   Cloves, minced, fine')).toBe('garlic clove');
    expect(shoppingKey('Lean ground beef (5% fat)')).toBe('lean ground beef (5% fat)');
  });

  it.each([
    ['Spelt pasta (Dinkel-Pasta, penne)', 'spelt pasta (dinkel-pasta, penne)'],
    ['Spelt pasta (Dinkel-Pasta, rigatoni)', 'spelt pasta (dinkel-pasta, rigatoni)'],
    ['Onion, diced', 'onion'],
    ['Tomatoes (tinned), chopped', 'tomato (tinned)'],
    ['Rice (a (b, c), d), rinsed', 'rice (a (b, c), d)'],
    ['Tomatoes (canned, diced', 'tomatoes (canned, diced'],
    ['Tomatoes), diced', 'tomatoes)'],
    ['1,5% Milk', '1,5% milk'],
    ['1,5% Milk, cold', '1,5% milk'],
    ['Rice, 1,5 kg pack', 'rice'],
    ['Flour 405,sifted', 'flour 405'],
    [',5% Milk', ''],
    [', diced', ''],
    ['   ', ''],
  ])('cuts "%s" at the first comma outside round brackets and numbers', (name, key) => {
    expect(shoppingKey(name)).toBe(key);
  });

  it('returns an empty key for blank or comma-leading names', () => {
    expect(shoppingKey('   ')).toBe('');
    expect(shoppingKey(', diced')).toBe('');
  });

  it.each([
    ['Onions, sliced', 'onion'],
    ['Onion, diced', 'onion'],
    ['Eggs', 'egg'],
    ['Egg', 'egg'],
    ['Eggs (large)', 'egg (large)'],
    ['Eggs (size (L)) (free range)', 'egg (size (l)) (free range)'],
    ['Peppers (red) strips', 'peppers (red) strip'],
    ['Pepper', 'pepper'],
    ['Peppers', 'peppers'],
    ['Peppers, diced', 'peppers'],
    ['Red bell peppers', 'red bell pepper'],
    ['Tomatoes', 'tomato'],
    ['Potatoes', 'potato'],
    ['Berries', 'berry'],
    ['Peaches', 'peach'],
    ['Radishes', 'radish'],
    ['Boxes', 'box'],
    ['Garlic cloves', 'garlic clove'],
    ['Garlic', 'garlic'],
    ['Asparagus', 'asparagus'],
    ['Hummus', 'hummus'],
    ['Couscous', 'couscous'],
    ['Glass', 'glass'],
    ['Reis', 'reis'],
    ['Kürbis', 'kürbis'],
    ['Zwiebeln', 'zwiebeln'],
    ['Onions (red)', 'onion (red)'],
  ])('folds the English plural of the last word: "%s" -> "%s"', (name, key) => {
    expect(shoppingKey(name)).toBe(key);
  });
});

describe('unitsCompatible', () => {
  it('accepts equal units ignoring case and spaces', () => {
    expect(unitsCompatible('whole', ' Whole ')).toBe(true);
    expect(unitsCompatible('tsp', 'tsp')).toBe(true);
  });

  it('accepts g with kg and ml with l', () => {
    expect(unitsCompatible('g', 'kg')).toBe(true);
    expect(unitsCompatible('l', 'ml')).toBe(true);
  });

  it('rejects mass with volume and unrelated units', () => {
    expect(unitsCompatible('g', 'ml')).toBe(false);
    expect(unitsCompatible('whole', 'g')).toBe(false);
    expect(unitsCompatible('tsp', 'ml')).toBe(false);
  });
});

describe('mergedQuantity', () => {
  it('converts into the unit of the line', () => {
    expect(mergedQuantity(500, 'g', 0.5, 'kg')).toBe(1000);
    expect(mergedQuantity(1, 'l', 250, 'ml')).toBe(1.25);
    expect(mergedQuantity(1, 'kg', 500, 'g')).toBe(1.5);
  });

  it('adds directly for equal non-convertible units', () => {
    expect(mergedQuantity(1, 'whole', 2, 'whole')).toBe(3);
  });

  it('rounds to three decimals', () => {
    expect(mergedQuantity(0.1, 'tsp', 0.2, 'tsp')).toBe(0.3);
    expect(mergedQuantity(1, 'kg', 1, 'g')).toBe(1.001);
  });

  it('returns null for incompatible units', () => {
    expect(mergedQuantity(200, 'g', 100, 'ml')).toBeNull();
    expect(mergedQuantity(2, 'whole', 150, 'g')).toBeNull();
  });
});

describe('inherited property names as units', () => {
  it.each(['constructor', '__proto__'])('%s merges only with itself and never yields NaN', (unit) => {
    expect(unitsCompatible(unit, unit)).toBe(true);
    expect(mergedQuantity(1, unit, 2, unit)).toBe(3);
    expect(mergedQuantity(1, unit, 2, 'g')).toBeNull();
    expect(mergedQuantity(1, 'g', 2, unit)).toBeNull();
  });
});

describe('mergedQuantity overflow', () => {
  it('returns a non-finite result as such so the caller can refuse it', () => {
    expect(Number.isFinite(mergedQuantity(1e308, 'g', 1e308, 'g') as number)).toBe(false);
  });
});
