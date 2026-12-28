import React from 'react';
import { Alert, StyleSheet, useColorScheme } from 'react-native';
import { render, act, fireEvent } from '@testing-library/react-native';

let mockParams: Record<string, unknown> = {};
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ goBack: jest.fn(), replace: jest.fn(), navigate: jest.fn() }),
  useRoute: () => ({ params: mockParams }),
}));

jest.mock('../../db/database', () => ({
  createRecipe: jest.fn().mockResolvedValue(undefined),
  updateRecipe: jest.fn().mockResolvedValue(undefined),
  isSeededRecipe: jest.fn().mockReturnValue(false),
  getRecipeCategories: jest.fn().mockResolvedValue([]),
  getRecipeById: jest.fn(),
}));

jest.mock('../../api/openfoodfacts', () => ({
  lookupNutrition: jest.fn(),
}));

import RecipeEditorScreen from '../RecipeEditorScreen';
import { lookupNutrition } from '../../api/openfoodfacts';
import { createRecipe, getRecipeById, updateRecipe } from '../../db/database';
import { computeRecipeMacros } from '../../nutrition/computeMacros';
import { Colors } from '../../theme/tokens';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { DarkColors } from '../../theme/tokens';

const mockLookup = lookupNutrition as jest.Mock;
const mockCreateRecipe = createRecipe as jest.Mock;
const mockUpdateRecipe = updateRecipe as jest.Mock;
const mockGetRecipeById = getRecipeById as jest.Mock;

const PAGE = { calories: 610, protein: 34, carbs: 47, fat: 31 };

const DRAFT = {
  title: 'Hackbraten',
  servings: 6,
  prepMinutes: 75,
  ingredients: [
    { name: 'rice', quantity: 500, unit: 'g' },
    { name: 'zzz unknown one', quantity: 100, unit: 'g' },
  ],
  instructions: 'Backen.',
  nutrition: PAGE,
};

const STORED = {
  id: 'custom-1',
  title: 'Stored',
  category: 'Imported',
  ...PAGE,
  prepTimeMinutes: 20,
  defaultServings: 2,
  ingredients: [{ name: 'zzz stored', baseQuantity: 50, unit: 'g' }],
  instructions: 'Heat.',
  freezerTips: '',
  macros_source: 'page',
};

async function advance(ms: number) {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
}

async function openEditor() {
  const utils = render(<RecipeEditorScreen />);
  await advance(700);
  return utils;
}

async function press(utils: ReturnType<typeof render>, label: string) {
  await act(async () => {
    fireEvent.press(utils.getByLabelText(label));
    await jest.advanceTimersByTimeAsync(0);
  });
}

function expectPageValues(utils: ReturnType<typeof render>) {
  for (const value of ['610', '34g', '47g', '31g']) {
    expect(utils.getByText(value)).toBeTruthy();
  }
  const note = utils.getByText('From the recipe page');
  expect(StyleSheet.flatten(note.props.style).color).toBe(Colors.textMuted);
  expect(utils.getByText('MACROS PER SERVING')).toBeTruthy();
}

describe('RecipeEditorScreen with nutrition from the recipe page', () => {
  let alertSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.useFakeTimers();
    mockParams = {};
    mockLookup.mockReset();
    mockLookup.mockResolvedValue('not-looked-up');
    mockCreateRecipe.mockClear();
    mockUpdateRecipe.mockClear();
    mockGetRecipeById.mockReset();
    alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  });

  afterEach(() => {
    alertSpy.mockRestore();
    jest.useRealTimers();
  });

  it('keeps the page values through edits and saves them as page values', async () => {
    mockParams = { draft: DRAFT };
    const utils = await openEditor();
    expectPageValues(utils);

    fireEvent.changeText(utils.getAllByPlaceholderText('Qty')[0], '900');
    fireEvent.changeText(utils.getByPlaceholderText('4'), '3');
    await advance(700);
    expectPageValues(utils);

    await press(utils, 'Create Recipe');
    expect(mockLookup).not.toHaveBeenCalled();
    expect(alertSpy).not.toHaveBeenCalled();
    expect(mockCreateRecipe.mock.calls[0][0]).toMatchObject({
      ...PAGE,
      defaultServings: 3,
      macros_source: 'page',
    });
  });

  it('keeps values and source when a saved recipe is reopened and saved', async () => {
    mockParams = { recipeId: 'custom-1' };
    mockGetRecipeById.mockResolvedValue(STORED);
    const utils = await openEditor();
    expectPageValues(utils);

    await press(utils, 'Save Changes');
    expect(mockLookup).not.toHaveBeenCalled();
    expect(mockUpdateRecipe.mock.calls[0][0]).toMatchObject({ ...PAGE, macros_source: 'page' });
  });

  it('replaces the page values with the estimate on Recompute', async () => {
    mockParams = { draft: DRAFT };
    mockLookup.mockResolvedValue(null);
    const utils = await openEditor();

    await press(utils, 'Recompute macros');
    await advance(700);
    const estimate = computeRecipeMacros(
      DRAFT.ingredients.map((i) => ({ name: i.name, baseQuantity: i.quantity, unit: i.unit })),
      6,
    ).macros;
    expect(utils.queryByText('From the recipe page')).toBeNull();
    expect(utils.queryByText('610')).toBeNull();
    expect(utils.getByText(String(estimate.calories))).toBeTruthy();
    expect(utils.getByText('MACROS PER SERVING (ESTIMATED)')).toBeTruthy();

    await press(utils, 'Create Recipe');
    expect(mockCreateRecipe.mock.calls[0][0]).toMatchObject({ ...estimate, macros_source: null });
  });

  it('estimates when the draft values are not four finite numbers', async () => {
    mockParams = { draft: { ...DRAFT, nutrition: { ...PAGE, fat: NaN } } };
    const utils = await openEditor();
    expect(utils.queryByText('From the recipe page')).toBeNull();
    expect(mockLookup).toHaveBeenCalled();
  });
});

describe('dark mode', () => {
  beforeEach(() => {
    jest.mocked(useColorScheme).mockReturnValue('dark');
  });

  afterEach(() => {
    jest.mocked(useColorScheme).mockReset();
  });

  it('colours the page note from the dark palette', async () => {
    jest.useFakeTimers();
    mockParams = { draft: DRAFT };
    mockLookup.mockResolvedValue('not-looked-up');
    const utils = render(<RecipeEditorScreen />, { wrapper: ThemeProvider });
    await advance(700);

    expect(StyleSheet.flatten(utils.getByText('From the recipe page').props.style).color).toBe(DarkColors.textMuted);
    utils.unmount();
    jest.useRealTimers();
  });
});
