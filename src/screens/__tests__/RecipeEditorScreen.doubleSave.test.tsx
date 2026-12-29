import React from 'react';
import { Alert } from 'react-native';
import { render, act, fireEvent } from '@testing-library/react-native';

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ goBack: jest.fn(), replace: jest.fn(), navigate: jest.fn() }),
  useRoute: () => ({ params: {} }),
}));

jest.mock('../../db/database', () => ({
  createRecipe: jest.fn(),
  updateRecipe: jest.fn(),
  isSeededRecipe: jest.fn().mockResolvedValue(false),
  getRecipeCategories: jest.fn().mockResolvedValue([]),
  getRecipeById: jest.fn(),
}));

jest.mock('../../api/openfoodfacts', () => ({
  lookupNutrition: jest.fn().mockResolvedValue(null),
}));

import RecipeEditorScreen from '../RecipeEditorScreen';
import { createRecipe } from '../../db/database';

const mockCreateRecipe = createRecipe as jest.Mock;

async function filledEditor() {
  const utils = render(<RecipeEditorScreen />);
  await act(async () => {});
  fireEvent.changeText(utils.getByPlaceholderText('Recipe name'), 'Rice bowl');
  fireEvent.changeText(utils.getByPlaceholderText('Ingredient name'), 'rice');
  fireEvent.changeText(utils.getByPlaceholderText('Qty'), '100');
  return utils;
}

async function pressTwice(utils: ReturnType<typeof render>) {
  const button = utils.getByLabelText('Create Recipe');
  await act(async () => {
    fireEvent.press(button);
    fireEvent.press(button);
  });
}

describe('RecipeEditorScreen double tap on save', () => {
  let alertSpy: jest.SpyInstance;

  beforeEach(() => {
    mockCreateRecipe.mockReset().mockResolvedValue(undefined);
    alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  });

  afterEach(() => {
    alertSpy.mockRestore();
  });

  it('creates one recipe for two presses in the same frame', async () => {
    await pressTwice(await filledEditor());

    expect(mockCreateRecipe).toHaveBeenCalledTimes(1);
  });

  it('can be saved again after a failed save', async () => {
    mockCreateRecipe.mockRejectedValueOnce(new Error('disk full'));
    const utils = await filledEditor();
    await pressTwice(utils);
    expect(mockCreateRecipe).toHaveBeenCalledTimes(1);

    await act(async () => {
      fireEvent.press(utils.getByLabelText('Create Recipe'));
    });

    expect(mockCreateRecipe).toHaveBeenCalledTimes(2);
  });
});
