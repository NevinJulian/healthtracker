import React from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';

jest.mock('../../db/database', () => ({
  ...jest.requireActual('../../db/database'),
  getFoodLogForDate: jest.fn(),
  addFoodLogEntry: jest.fn(),
  updateFoodLogEntry: jest.fn(),
  deleteFoodLogEntry: jest.fn(),
  getFoodProduct: jest.fn(),
  listOpenCookedDishes: jest.fn(),
  getCookedDish: jest.fn(),
  addDishPortion: jest.fn(),
  updateDishPortion: jest.fn(),
}));

jest.mock('../../api/barcodeLookup', () => ({ lookupBarcode: jest.fn() }));
jest.mock('../BarcodeScanner', () => ({ __esModule: true, default: () => null }));

import QuickAddSheet from '../QuickAddSheet';
import {
  addDishPortion,
  addFoodLogEntry,
  getCookedDish,
  getFoodLogForDate,
  listOpenCookedDishes,
  updateDishPortion,
  updateFoodLogEntry,
  type CookedDishDetail,
  type FoodLogEntry,
} from '../../db/database';

const mockList = jest.mocked(listOpenCookedDishes);
const mockGetDish = jest.mocked(getCookedDish);
const mockAddPortion = jest.mocked(addDishPortion);
const mockUpdatePortion = jest.mocked(updateDishPortion);
const mockAddEntry = jest.mocked(addFoodLogEntry);
const mockUpdateEntry = jest.mocked(updateFoodLogEntry);
const mockGetLog = jest.mocked(getFoodLogForDate);

const TODAY = '2026-09-19';

function makeDish(overrides: Partial<CookedDishDetail> = {}): CookedDishDetail {
  return {
    id: 5,
    name: 'Test pasta',
    cooked_on: TODAY,
    cooked_weight_g: 400,
    done: false,
    created_at: '2026-09-19T10:00:00.000Z',
    totals: { calories: 400, protein: 40, carbs: 30, fat: 20 },
    portionCount: 0,
    itemCount: 1,
    locked: false,
    left_g: 400,
    items: [],
    ...overrides,
  };
}

function portionEntry(): FoodLogEntry {
  return {
    id: 3,
    date: TODAY,
    label: 'Test pasta',
    calories: 100,
    protein: 10,
    carbs: 7.5,
    fat: 5,
    created_at: '2026-09-19T10:00:00.000Z',
    grams: 100,
    product_id: null,
    cooked_dish_id: 5,
  };
}

async function renderSheet(entry: FoodLogEntry | null = null) {
  const utils = render(
    <QuickAddSheet visible today={TODAY} entry={entry} onClose={jest.fn()} onChanged={jest.fn()} />
  );
  await act(async () => {});
  return utils;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockGetLog.mockResolvedValue([]);
  mockList.mockResolvedValue([]);
  mockGetDish.mockResolvedValue(null);
  mockAddPortion.mockResolvedValue(1);
  mockUpdatePortion.mockResolvedValue(undefined);
});

describe('From a dish', () => {
  it('lists the open dishes and saves a portion for the chosen day', async () => {
    mockList.mockResolvedValue([makeDish(), makeDish({ id: 6, name: 'Chili' })]);
    const utils = await renderSheet();
    expect(utils.getByText('From a dish')).toBeTruthy();
    expect(utils.getByText('Chili')).toBeTruthy();

    fireEvent.press(utils.getByText('Test pasta'));
    fireEvent.changeText(utils.getByLabelText('Portion size (g)'), '300');
    await act(async () => {
      fireEvent.press(utils.getByLabelText('Save'));
    });
    expect(mockAddPortion).toHaveBeenCalledWith({ dishId: 5, date: TODAY, grams: 300 });
    expect(mockAddEntry).not.toHaveBeenCalled();
  });

  it('shows nothing when no dish is open or the list cannot be read', async () => {
    const quiet = jest.spyOn(console, 'error').mockImplementation(() => {});
    mockList.mockRejectedValue(new Error('db'));
    const utils = await renderSheet();
    expect(utils.queryByText('From a dish')).toBeNull();
    expect(utils.getByLabelText('Calories (kcal)')).toBeTruthy();
    quiet.mockRestore();
  });

  it('leaves out dishes without ingredients', async () => {
    mockList.mockResolvedValue([makeDish({ itemCount: 0 })]);
    const utils = await renderSheet();
    expect(utils.queryByText('From a dish')).toBeNull();
    expect(utils.queryByText('Test pasta')).toBeNull();
  });

  it('asks for the cooked weight first when the dish has none, and writes nothing', async () => {
    mockList.mockResolvedValue([makeDish({ cooked_weight_g: null, left_g: null })]);
    const utils = await renderSheet();
    fireEvent.press(utils.getByText('Test pasta'));
    expect(utils.getByText('Enter the cooked weight in Meal Prep first.')).toBeTruthy();
    expect(utils.queryByLabelText('Portion size (g)')).toBeNull();
    expect(mockAddPortion).not.toHaveBeenCalled();
  });
});

describe('a dish portion entry', () => {
  it('shows its grams and macros, and Update recomputes it from the dish', async () => {
    mockGetDish.mockResolvedValue(makeDish({ locked: true, portionCount: 1, left_g: 300 }));
    const utils = await renderSheet(portionEntry());
    expect(utils.getByText('Test pasta')).toBeTruthy();
    expect(utils.getByLabelText('Portion size (g)').props.value).toBe('100');

    fireEvent.changeText(utils.getByLabelText('Portion size (g)'), '150');
    expect(utils.getByText(/150 kcal/)).toBeTruthy();
    expect(utils.getByLabelText('Delete')).toBeTruthy();
    await act(async () => {
      fireEvent.press(utils.getByLabelText('Update'));
    });
    expect(mockUpdatePortion).toHaveBeenCalledWith(3, 150);
    expect(mockUpdateEntry).not.toHaveBeenCalled();
  });
});
