import { computeRecipeMacros } from '../computeMacros';

type Overrides = Parameters<typeof computeRecipeMacros>[2];

function macros(name: string, baseQuantity: number, unit: string, overrides?: Overrides) {
  return computeRecipeMacros([{ name, baseQuantity, unit }], 1, overrides).macros;
}

describe('computeRecipeMacros with a volume of a dry good', () => {
  it.each([
    ['cup', 1],
    ['tbsp', 16],
    ['tsp', 48],
    ['ml', 240],
  ])('weighs rolled oats in %s at 90 g per cup', (unit, amountPerCup) => {
    expect(macros('rolled oats', amountPerCup, unit)).toEqual(macros('rolled oats', 90, 'g'));
  });

  it('weighs a cup of oat flour at 125 g and a cup of jasmine rice at 185 g', () => {
    expect(macros('oat flour', 1, 'cup')).toEqual(macros('oat flour', 125, 'g'));
    expect(macros('jasmine rice', 2, 'cup')).toEqual(macros('jasmine rice', 370, 'g'));
  });

  it('uses the density for an ingredient priced from an override', () => {
    const overrides = { mehl: { kcal: 364, protein: 10, carbs: 76, fat: 1 } };
    expect(macros('Mehl', 1, 'cup', overrides)).toEqual(macros('Mehl', 125, 'g', overrides));
  });

  it('keeps 240 g per cup for an ingredient without a density', () => {
    expect(macros('skim milk', 1, 'cup')).toEqual(macros('skim milk', 240, 'g'));
  });
});
