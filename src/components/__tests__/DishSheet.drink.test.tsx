import React from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';

const mockItem = {
  id: 11,
  dish_id: 5,
  name: 'Milk',
  grams: 200,
  unit: 'ml' as const,
  kcal_100g: 50,
  protein_100g: 3,
  carbs_100g: 5,
  fat_100g: 2,
  product_id: null,
};
jest.mock('../../db/database', () => ({
  ...jest.requireActual('../../db/database'),
  getCookedDish: jest.fn(async () => ({
    id: 5,
    name: 'Dish',
    cooked_on: '2026-09-19',
    cooked_weight_g: 500,
    done: false,
    created_at: 'x',
    items: [mockItem],
    totals: { calories: 100, protein: 6, carbs: 10, fat: 4 },
    portionCount: 0,
    itemCount: 1,
    locked: false,
    left_g: 500,
  })),
  updateCookedDishItem: jest.fn(async () => {}),
}));
jest.mock('../AddIngredientSheet', () => ({ __esModule: true, default: () => null }));

import DishSheet from '../DishSheet';
import { updateCookedDishItem } from '../../db/database';

it('shows an ml ingredient in ml and saves an edit in ml', async () => {
  const { getByText, getByLabelText } = render(
    <DishSheet visible dishId={5} today="2026-09-19" onClose={jest.fn()} onChanged={jest.fn()} />
  );
  await act(async () => {});

  await act(async () => {
    fireEvent.press(getByText('Milk · 200 ml · 100 kcal'));
  });
  expect(getByText('Milk (ml)')).toBeTruthy();
  fireEvent.changeText(getByLabelText('Ingredient grams'), '250');
  await act(async () => {
    fireEvent.press(getByLabelText('Save amount'));
  });

  expect(updateCookedDishItem).toHaveBeenCalledWith(11, expect.objectContaining({ grams: 250, unit: 'ml' }));
});

it('keeps Cancel and offers no Change dish in the portion prompt', async () => {
  const { getByLabelText, queryByLabelText, queryAllByText } = render(
    <DishSheet visible dishId={5} today="2026-09-19" onClose={jest.fn()} onChanged={jest.fn()} />
  );
  await act(async () => {});

  const named = queryAllByText('Dish').length;
  fireEvent.press(getByLabelText('Log a portion'));
  expect(getByLabelText('Cancel')).toBeTruthy();
  expect(queryByLabelText('Change dish')).toBeNull();
  expect(queryAllByText('Dish')).toHaveLength(named);
});
