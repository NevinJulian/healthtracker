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

async function openDishes() {
  const utils = await renderSheet();
  fireEvent.press(utils.getByLabelText('From a dish'));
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
    expect(utils.getByLabelText('From a dish')).toBeTruthy();
    fireEvent.press(utils.getByLabelText('From a dish'));
    expect(utils.getByText('Chili · 19 Sep · 400 g left')).toBeTruthy();

    fireEvent.press(utils.getByText('Test pasta · 19 Sep · 400 g left'));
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
    const utils = await openDishes();
    expect(utils.queryByText(/g left/)).toBeNull();
    expect(utils.getByLabelText('Back')).toBeTruthy();
    quiet.mockRestore();
  });

  it('leaves out dishes without ingredients', async () => {
    mockList.mockResolvedValue([makeDish({ itemCount: 0 })]);
    const utils = await openDishes();
    expect(utils.queryByText(/Test pasta/)).toBeNull();
  });

  it('asks for the cooked weight first when the dish has none, and writes nothing', async () => {
    mockList.mockResolvedValue([makeDish({ cooked_weight_g: null, left_g: null })]);
    const utils = await openDishes();
    fireEvent.press(utils.getByText('Test pasta · 19 Sep · set cooked weight'));
    expect(utils.getByText('Enter the cooked weight in Meal Prep first.')).toBeTruthy();
    expect(utils.queryByLabelText('Portion size (g)')).toBeNull();
    expect(mockAddPortion).not.toHaveBeenCalled();
  });
});

describe('the dish rows and Change dish', () => {
  const PASTA = 'Test pasta · 19 Sep · 400 g left';
  const CHILI = 'Chili · 18 Dec · 250.5 g left';
  const twoDishes = () => [
    makeDish(),
    makeDish({ id: 6, name: 'Chili', cooked_on: '2025-12-18', left_g: 250.46, locked: true, portionCount: 1 }),
  ];

  it('shows a single dish as a full row and picks nothing', async () => {
    mockList.mockResolvedValue([makeDish()]);
    const utils = await openDishes();
    expect(utils.getByText(PASTA)).toBeTruthy();
    expect(utils.queryByLabelText('Portion size (g)')).toBeNull();
  });

  it('shows name, date and what is left on every row', async () => {
    mockList.mockResolvedValue(twoDishes());
    const utils = await openDishes();
    expect(utils.getByText(PASTA)).toBeTruthy();
    expect(utils.getByText(CHILI)).toBeTruthy();
  });

  it('names the picked dish and offers Change dish instead of Cancel', async () => {
    mockList.mockResolvedValue(twoDishes());
    const utils = await openDishes();
    fireEvent.press(utils.getByText(PASTA));
    expect(utils.getByText('Test pasta')).toBeTruthy();
    expect(utils.getByLabelText('Change dish')).toBeTruthy();
    expect(utils.queryByText('Cancel')).toBeNull();
  });

  it('offers Change dish on a dish without cooked weight', async () => {
    mockList.mockResolvedValue([makeDish({ cooked_weight_g: null, left_g: null })]);
    const utils = await openDishes();
    fireEvent.press(utils.getByText('Test pasta · 19 Sep · set cooked weight'));
    expect(utils.getByText('Enter the cooked weight in Meal Prep first.')).toBeTruthy();
    expect(utils.getByText('Test pasta')).toBeTruthy();
    expect(utils.getByLabelText('Change dish')).toBeTruthy();
    expect(utils.queryByText('Cancel')).toBeNull();
  });

  it('goes back to the rows on Change dish, and the next dish starts empty and saves as itself', async () => {
    mockList.mockResolvedValue(twoDishes());
    const utils = await openDishes();
    fireEvent.press(utils.getByText(PASTA));
    fireEvent.changeText(utils.getByLabelText('Portion size (g)'), '300');
    fireEvent.press(utils.getByLabelText('Change dish'));
    expect(utils.getByText(PASTA)).toBeTruthy();
    expect(utils.getByText(CHILI)).toBeTruthy();
    expect(mockAddPortion).not.toHaveBeenCalled();

    fireEvent.press(utils.getByText(CHILI));
    expect(utils.getByText('Chili')).toBeTruthy();
    expect(utils.getByLabelText('Portion size (g)').props.value).toBe('');
    fireEvent.changeText(utils.getByLabelText('Portion size (g)'), '100');
    await act(async () => {
      fireEvent.press(utils.getByLabelText('Save'));
    });
    expect(mockAddPortion).toHaveBeenCalledWith({ dishId: 6, date: TODAY, grams: 100 });
  });

  it('ignores Change dish while the portion is being saved', async () => {
    let finish: (id: number) => void = () => {};
    mockAddPortion.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    mockList.mockResolvedValue(twoDishes());
    const utils = await openDishes();
    fireEvent.press(utils.getByText(PASTA));
    fireEvent.changeText(utils.getByLabelText('Portion size (g)'), '300');
    fireEvent.press(utils.getByLabelText('Save'));
    fireEvent.press(utils.getByLabelText('Change dish'));
    expect(utils.getByLabelText('Portion size (g)')).toBeTruthy();
    expect(utils.queryByText(CHILI)).toBeNull();

    await act(async () => finish(1));
    expect(utils.getByLabelText('From a dish')).toBeTruthy();
    expect(utils.getByLabelText('Enter totals')).toBeTruthy();
    expect(utils.queryByLabelText('Portion size (g)')).toBeNull();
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
    expect(utils.queryByLabelText('Change dish')).toBeNull();
    expect(utils.queryByLabelText('Calories (kcal)')).toBeNull();
    expect(utils.getByLabelText('Back')).toBeTruthy();
    await act(async () => {
      fireEvent.press(utils.getByLabelText('Update'));
    });
    expect(mockUpdatePortion).toHaveBeenCalledWith(3, 150);
    expect(mockUpdateEntry).not.toHaveBeenCalled();
  });
});
