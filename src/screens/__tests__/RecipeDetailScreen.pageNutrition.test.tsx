import React from 'react';
import { StyleSheet } from 'react-native';
import { render, waitFor } from '@testing-library/react-native';

jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (callback: () => void | (() => void)) => {
    const { useEffect } = require('react');
    useEffect(callback, []);
  },
  useRoute: () => ({ params: { recipeId: 'custom-1' } }),
  useNavigation: () => ({ navigate: jest.fn() }),
}));

jest.mock('../../db/database', () => ({
  getRecipeById: jest.fn(),
  isSeededRecipe: jest.fn().mockReturnValue(false),
}));

import RecipeDetailScreen from '../RecipeDetailScreen';
import { getRecipeById, Recipe } from '../../db/database';
import { Colors } from '../../theme/tokens';

const recipe: Recipe = {
  id: 'custom-1',
  title: 'Test stew',
  category: 'Imported',
  calories: 610,
  protein: 34,
  carbs: 47,
  fat: 31,
  prepTimeMinutes: 0,
  defaultServings: 1,
  ingredients: [],
  instructions: '',
  freezerTips: '',
};

async function open(stored: Recipe) {
  jest.mocked(getRecipeById).mockResolvedValue(stored);
  const view = render(<RecipeDetailScreen />);
  await waitFor(() => expect(view.getByText('Test stew')).toBeTruthy());
  return view;
}

describe('RecipeDetailScreen macro source', () => {
  it('says the values are from the recipe page', async () => {
    const view = await open({ ...recipe, macros_source: 'page' });
    const note = view.getByText('From the recipe page');
    expect(StyleSheet.flatten(note.props.style).color).toBe(Colors.textMuted);
  });

  it.each([null, undefined])('says nothing for source %p', async (macros_source) => {
    const view = await open({ ...recipe, macros_source });
    expect(view.queryByText('From the recipe page')).toBeNull();
  });
});
