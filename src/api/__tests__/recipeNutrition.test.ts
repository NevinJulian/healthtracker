import { parseRecipeHtml, RecipeDraft } from '../recipeHtml';

function page(...data: unknown[]): string {
  return data
    .map((d) => `<script type="application/ld+json">${JSON.stringify(d)}</script>`)
    .join('\n');
}

function draftOf(html: string): RecipeDraft {
  const result = parseRecipeHtml(html);
  if (!result.ok) throw new Error('expected a draft');
  return result.draft;
}

const NUTRITION = {
  '@type': 'NutritionInformation',
  calories: '610 kcal',
  proteinContent: '34 g',
  carbohydrateContent: '47 g',
  fatContent: '31 g',
};

const PARSED = { calories: 610, protein: 34, carbs: 47, fat: 31 };

const RECIPE = { '@type': 'Recipe', name: 'Hackbraten', nutrition: NUTRITION };

function nutritionOf(overrides: Record<string, unknown>) {
  return draftOf(page({ ...RECIPE, nutrition: { ...NUTRITION, ...overrides } })).nutrition;
}

describe('recipe page nutrition', () => {
  it('reads all four values', () => {
    expect(draftOf(page(RECIPE)).nutrition).toEqual(PARSED);
  });

  it.each<[unknown, number]>([
    ['610 kcal', 610],
    ['610', 610],
    ['610kcal', 610],
    ['610 Kalorien', 610],
    ['1 Kalorie', 1],
    ['1 calorie', 1],
    ['270 Calories', 270],
    [610, 610],
    ['2552 kJ', 610],
    ['20920 kj', 5000],
    ['610\u00a0kcal', 610],
    ['610\u202fkcal', 610],
    ['610&nbsp;kcal', 610],
    ['609,5 kcal', 610],
    ['610 cal', 610],
    ['610 KCAL', 610],
    ['2552 kilojoule', 610],
    ['2552 Kilojoules', 610],
    ['ca. 500 kcal', 500],
    ['ca 500 kcal', 500],
    ['approx. 500 kcal', 500],
    ['~500 kcal', 500],
    ['\u2248 500 kcal', 500],
    ['610 kcal (2552 kJ)', 610],
    ['2552 kJ / 610 kcal', 610],
    ['610 kcal.', 610],
    ['1,234 kcal', 1234],
    ['1.234 kcal', 1234],
    ['1 234 kcal', 1234],
    ['1,234.5 kcal', 1235],
    ['2.552 kJ', 610],
    ['2 552 kJ', 610],
    ['2\u2009552 kJ', 610],
    ['500-600', 500],
    ['2552 - 2600 kJ', 610],
    [`610 kcal ${'per serving '.repeat(5)}`, 610],
    [1, 1],
    [5000, 5000],
    ['2552 (kJ)', 610],
    ['2552(KJ)', 610],
    ['2552 ( kJ )', 610],
    ['ca. 2552 (kJ)', 610],
    ['2.552 (kJ) pro Portion', 610],
    ['2552 kJ (610 kcal)', 610],
    ['2552 (in kJ)', 610],
    ['2552 [kJ]', 610],
    ['2552 [in kJ]', 610],
    ['2552 (in kJ) pro Portion', 610],
    ['2552 - 2600 [kJ]', 610],
    ['610 [kcal]', 610],
  ])('accepts calories %p', (calories, expected) => {
    expect(nutritionOf({ calories })).toEqual({ ...PARSED, calories: expected });
  });

  it.each<[unknown, number]>([
    ['33,5 g', 34],
    ['33.5g', 34],
    ['33.5', 34],
    ['33.25 gram', 33],
    ['33.1234 grams', 33],
    ['33 Gramm', 33],
    ['33 gr', 33],
    ['9 grams fat', 9],
    ['34 g (12 %)', 34],
    ['ca. 9 g', 9],
    ['1.5 g', 2],
    ['0.125 g', 0],
    ['33.125 g', 33],
    ['33,125 g', 33],
    ['1.000 g', 1],
    ['1,000 g', 1],
    ['1.000', 1],
    [33.5, 34],
    [0, 0],
    ['500 g', 500],
    ['33 (g)', 33],
    ['33 (g) protein', 33],
    ['33 [g]', 33],
    ['33 (in g)', 33],
    ['33', 33],
  ])('accepts a macro of %p', (value, expected) => {
    expect(
      nutritionOf({ proteinContent: value, carbohydrateContent: value, fatContent: value }),
    ).toEqual({ calories: 610, protein: expected, carbs: expected, fat: expected });
  });

  it.each<unknown>([
    "1'234 kcal",
    '12,345 kcal',
    'about 500',
    '-5',
    -5,
    '610 mg',
    '610 g',
    '610 valueOf',
    `610${' '.repeat(200)}kcal`,
    '0',
    0.5,
    5000.4,
    '20922 kJ',
    '',
    true,
    null,
    [610],
    { value: 610 },
    '34 (g)',
    '610 (mg)',
    '2552 (kJ/100g)',
    '2552 [kJ/100g]',
    '500-600 (kJ/100g)',
    '2552 (per 100 g)',
    '2552 (kJ]',
    '2552 [kJ)',
    '2552 (kJ',
    '2552 ()',
  ])('rejects calories %p', (calories) => {
    expect(nutritionOf({ calories })).toBeUndefined();
  });

  it.each<unknown>(['9 mg', '9 \u00b5g', '9 %', '34 kcal', '34 kj', '500.4', 501, -1, [34], '9 (mg)', '9 (%)', '9 (mcg)', '9 (\u00b5g)', '9 (\u03bcg)', '9 (KG)', '34 (kcal)', '33 (approx.)', '33 (netto)'])(
    'rejects a macro of %p',
    (value) => {
      for (const key of ['proteinContent', 'carbohydrateContent', 'fatContent']) {
        expect(nutritionOf({ [key]: value })).toBeUndefined();
      }
    },
  );

  it.each(['100 g', '100g', 'per 100 g', 'pro 100 Gramm', 'je 100 g', '100 ml', '100ml', 'per 100 ml', '100\u00a0g', '100 (g)', '(100 g)', '100(g)', '100 [g]', '[100 ml]', 'per 100 (g)', 'pro (100 g)'])(
    'omits nutrition given per %p',
    (servingSize) => {
      expect(nutritionOf({ servingSize })).toBeUndefined();
    },
  );

  it.each<unknown>(['350 g', '1 St\u00fcck (100 g)', '1100 g', '100 g Portion', '100 (g]', '(100 g]', '250 (g)', '250 ml', '1', undefined, 100])(
    'keeps nutrition for a servingSize of %p',
    (servingSize) => {
      expect(nutritionOf({ servingSize })).toEqual(PARSED);
    },
  );

  it.each(['calories', 'proteinContent', 'carbohydrateContent', 'fatContent'])(
    'omits nutrition when %s is missing',
    (key) => {
      expect(draftOf(page({ ...RECIPE, nutrition: { ...NUTRITION, [key]: undefined } }))).not.toHaveProperty(
        'nutrition',
      );
    },
  );

  it.each<unknown>([[NUTRITION], '610 kcal', null, { '@id': '#n' }])(
    'omits nutrition when the node is %p',
    (nutrition) => {
      expect(draftOf(page({ ...RECIPE, nutrition }))).not.toHaveProperty('nutrition');
    },
  );

  it('does not make a recipe out of nutrition alone', () => {
    expect(parseRecipeHtml(page({ '@type': 'Recipe', nutrition: NUTRITION }))).toEqual({
      ok: false,
      reason: 'no-recipe',
    });
  });

  it('takes the values of the Recipe that produced the draft', () => {
    const empty = { '@type': 'Recipe', nutrition: { ...NUTRITION, calories: 100 } };
    expect(draftOf(page(empty, RECIPE)).nutrition).toEqual(PARSED);
  });

  it('never takes values from another Recipe, a sibling node or a reference', () => {
    const graph = {
      '@graph': [
        { '@type': 'Recipe', name: 'First', nutrition: { '@id': '#n' } },
        { ...NUTRITION, '@id': '#n' },
        RECIPE,
      ],
    };
    const draft = draftOf(page(graph, RECIPE));
    expect(draft.title).toBe('First');
    expect(draft).not.toHaveProperty('nutrition');
  });
});
