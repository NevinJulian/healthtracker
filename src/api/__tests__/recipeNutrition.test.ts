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
    [1, 1],
    [5000, 5000],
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
    [33.5, 34],
    [0, 0],
    ['500 g', 500],
  ])('accepts a macro of %p', (value, expected) => {
    expect(
      nutritionOf({ proteinContent: value, carbohydrateContent: value, fatContent: value }),
    ).toEqual({ calories: 610, protein: expected, carbs: expected, fat: expected });
  });

  it.each<unknown>([
    '1,234 kcal',
    '1.234 kcal',
    '2 552 kJ',
    '610 kcal (2552 kJ)',
    'ca. 500 kcal',
    'about 500',
    '500-600',
    '-5',
    -5,
    '610 mg',
    '610 cal',
    '610 g',
    '610 valueOf',
    '610 kcal.',
    `610${' '.repeat(40)}kcal`,
    '0',
    0.5,
    5000.4,
    '20922 kJ',
    '',
    true,
    null,
    [610],
    { value: 610 },
  ])('rejects calories %p', (calories) => {
    expect(nutritionOf({ calories })).toBeUndefined();
  });

  it.each<unknown>(['34 mg', '34 kcal', '34 kj', '500.4', 501, -1, [34], '34 grams protein'])(
    'rejects a macro of %p',
    (value) => {
      for (const key of ['proteinContent', 'carbohydrateContent', 'fatContent']) {
        expect(nutritionOf({ [key]: value })).toBeUndefined();
      }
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
