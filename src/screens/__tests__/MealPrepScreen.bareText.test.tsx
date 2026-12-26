import React from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';
import type { ReactTestRendererJSON } from 'react-test-renderer';

jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (callback: () => void | (() => void)) => {
    const { useEffect } = require('react');
    useEffect(callback, []);
  },
}));

jest.mock('../../db/database', () => ({
  ...jest.requireActual('../../db/database'),
  getMealInventory: jest.fn(),
  getWeeklyMealPlan: jest.fn(),
  getRecipes: jest.fn(),
  getRecipesIncludingArchived: jest.fn(),
  getOftenCookedRecipes: jest.fn(() => Promise.resolve([])),
  getFoodLogTotalsByDate: jest.fn(() => Promise.resolve({})),
  resetCookEmptyNotified: jest.fn(() => Promise.resolve(undefined)),
  toISODate: jest.fn(() => '2026-09-19'),
  listOpenCookedDishes: jest.fn(),
  getCookedDish: jest.fn(),
  toggleMealConsumed: jest.fn(() => Promise.resolve(undefined)),
}));

jest.mock('../../services/notifications', () => ({
  checkAndNotifyEmptyInventory: jest.fn(() => Promise.resolve(undefined)),
}));

import MealPrepScreen from '../MealPrepScreen';
import {
  getCookedDish,
  getMealInventory,
  getRecipes,
  getRecipesIncludingArchived,
  getWeeklyMealPlan,
  listOpenCookedDishes,
  toggleMealConsumed,
  type CookedDishDetail,
  type Recipe,
  type WeeklyMealPlanItem,
} from '../../db/database';

const recipe: Recipe = {
  id: 'r1',
  title: 'Test stew',
  category: '',
  calories: 0,
  protein: 0,
  carbs: 0,
  fat: 0,
  prepTimeMinutes: 0,
  defaultServings: 0,
  ingredients: [],
  instructions: '',
  freezerTips: '',
};

function planItem(id: number, meal_type: string, is_consumed: boolean): WeeklyMealPlanItem {
  return {
    id,
    date: '2026-09-19',
    meal_type,
    recipe_id: recipe.id,
    is_consumed,
    consumed_from_inventory_id: null,
  };
}

function dish(id: number, name: string, filled: boolean): CookedDishDetail {
  return {
    id,
    name,
    cooked_on: '2026-09-19',
    cooked_weight_g: filled ? 1200 : null,
    done: false,
    created_at: '2026-09-19T10:00:00.000Z',
    totals: { calories: 0, protein: 0, carbs: 0, fat: 0 },
    portionCount: 0,
    itemCount: filled ? 1 : 0,
    locked: false,
    left_g: filled ? 1200 : null,
    items: filled
      ? [
          {
            id: 1,
            dish_id: id,
            name: 'Water',
            grams: 100,
            unit: 'g',
            kcal_100g: 0,
            protein_100g: 0,
            carbs_100g: 0,
            fat_100g: 0,
            product_id: null,
          },
        ]
      : [],
  };
}

const dishes = [dish(1, 'Empty dish', false), dish(2, 'Full dish', true)];

type Node = ReactTestRendererJSON | string | number;

function bareText(node: Node | Node[] | null, parent = ''): string[] {
  if (node === null) return [];
  if (Array.isArray(node)) return node.flatMap((child) => bareText(child, parent));
  if (typeof node !== 'object') return parent === 'Text' ? [] : [String(node)];
  return bareText(node.children, node.type);
}

let consoleError: jest.SpyInstance;

beforeEach(() => {
  consoleError = jest.spyOn(console, 'error');
  jest.mocked(getWeeklyMealPlan).mockResolvedValue([planItem(1, 'Lunch', false), planItem(2, 'Dinner', true)]);
  jest.mocked(getRecipes).mockResolvedValue([recipe]);
  jest.mocked(getRecipesIncludingArchived).mockResolvedValue([recipe]);
  jest.mocked(getMealInventory).mockResolvedValue(
    [1, 2].map((id) => ({ id, recipe_id: recipe.id, portions_available: 1, date_cooked: '2026-09-19', recipe }))
  );
  jest.mocked(listOpenCookedDishes).mockResolvedValue(dishes);
  jest.mocked(getCookedDish).mockImplementation(async (id) => dishes.find((d) => d.id === id) ?? null);
});

afterEach(() => consoleError.mockRestore());

async function renderScreen() {
  const utils = render(<MealPrepScreen />);
  await act(async () => {});
  return utils;
}

it('renders planned meals without text outside a Text element', async () => {
  const utils = await renderScreen();

  expect(bareText(utils.toJSON())).toEqual([]);
  expect(utils.getByLabelText('Mark Test stew consumed').props.accessibilityState.checked).toBe(false);
  expect(utils.getByLabelText('Mark Test stew not consumed').props.accessibilityState.checked).toBe(true);
  expect(utils.getAllByText('✓', { includeHiddenElements: true })).toHaveLength(1);
  expect(consoleError).not.toHaveBeenCalled();
});

it.each([
  ['Mark Test stew consumed', 1, true],
  ['Mark Test stew not consumed', 2, false],
])('toggles the meal when %s is pressed', async (label, id, consumed) => {
  const utils = await renderScreen();

  await act(async () => {
    fireEvent.press(utils.getByLabelText(label));
  });

  expect(toggleMealConsumed).toHaveBeenLastCalledWith(id, consumed);
});

it('renders inventory, dishes and the dish sheet without text outside a Text element', async () => {
  const utils = await renderScreen();

  fireEvent.press(utils.getByLabelText('My Inventory'));
  expect(utils.getAllByText('Test stew')).toHaveLength(2);
  expect(bareText(utils.toJSON())).toEqual([]);

  fireEvent.press(utils.getByLabelText('Dishes'));
  expect(bareText(utils.toJSON())).toEqual([]);

  for (const { name } of dishes) {
    await act(async () => {
      fireEvent.press(utils.getByText(new RegExp(`^${name} · `)));
    });
    expect(utils.getByLabelText('Dish name')).toBeTruthy();
    expect(bareText(utils.toJSON())).toEqual([]);
    await act(async () => {
      fireEvent.press(utils.getByLabelText('Close'));
    });
    expect(utils.queryByLabelText('Dish name')).toBeNull();
    expect(bareText(utils.toJSON())).toEqual([]);
  }
  expect(consoleError).not.toHaveBeenCalled();
});
