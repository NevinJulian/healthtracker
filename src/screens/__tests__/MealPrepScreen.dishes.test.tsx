import React from 'react';
import { Alert } from 'react-native';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';

jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (callback: () => void | (() => void)) => {
    const { useEffect } = require('react');
    useEffect(callback, []);
  },
}));

jest.mock('../../db/database', () => ({
  ...jest.requireActual('../../db/database'),
  getMealInventory: jest.fn(() => Promise.resolve([])),
  getWeeklyMealPlan: jest.fn(() => Promise.resolve([])),
  getRecipes: jest.fn(() => Promise.resolve([])),
  getRecipesIncludingArchived: jest.fn(() => Promise.resolve([])),
  getOftenCookedRecipes: jest.fn(() => Promise.resolve([])),
  getFoodLogTotalsByDate: jest.fn(() => Promise.resolve({})),
  resetCookEmptyNotified: jest.fn(() => Promise.resolve(undefined)),
  toISODate: jest.fn(() => '2026-09-19'),
  listOpenCookedDishes: jest.fn(),
  getCookedDish: jest.fn(),
  createCookedDish: jest.fn(),
  addCookedDishItem: jest.fn(),
  setCookedDishWeight: jest.fn(),
  updateCookedDish: jest.fn(),
  addDishPortion: jest.fn(),
  markCookedDishDone: jest.fn(),
}));

jest.mock('../../services/notifications', () => ({
  checkAndNotifyEmptyInventory: jest.fn(() => Promise.resolve(undefined)),
}));

jest.mock('../../components/AddIngredientSheet', () => {
  const { Text } = require('react-native');
  return {
    __esModule: true,
    default: ({ visible, onAdd }: { visible: boolean; onAdd: (item: unknown) => Promise<void> }) =>
      visible ? (
        <Text
          onPress={() =>
            void onAdd({ name: 'Rice', grams: 100, kcal100g: 130, protein100g: 3, carbs100g: 28, fat100g: 0.3, productId: null })
          }
        >
          Pick test ingredient
        </Text>
      ) : null,
  };
});

import MealPrepScreen from '../MealPrepScreen';
import {
  addDishPortion,
  createCookedDish,
  DISH_LOCKED_MESSAGE,
  getCookedDish,
  listOpenCookedDishes,
  markCookedDishDone,
  setCookedDishWeight,
  updateCookedDish,
  type CookedDishDetail,
  type CookedDishSummary,
} from '../../db/database';

const mockList = jest.mocked(listOpenCookedDishes);
const mockGet = jest.mocked(getCookedDish);
const mockCreate = jest.mocked(createCookedDish);
const mockPortion = jest.mocked(addDishPortion);
const mockSetWeight = jest.mocked(setCookedDishWeight);
const mockUpdate = jest.mocked(updateCookedDish);
const mockDone = jest.mocked(markCookedDishDone);

const PILL = { includeHiddenElements: true };

function makeDish(overrides: Partial<CookedDishDetail> = {}): CookedDishDetail {
  return {
    id: 5,
    name: 'Test pasta',
    cooked_on: '2026-09-19',
    cooked_weight_g: 1200,
    done: false,
    created_at: '2026-09-19T10:00:00.000Z',
    totals: { calories: 1200, protein: 60, carbs: 150, fat: 30 },
    portionCount: 0,
    itemCount: 1,
    locked: false,
    left_g: 1200,
    items: [],
    ...overrides,
  };
}

async function openDishesTab(utils: ReturnType<typeof render>) {
  await act(async () => {});
  fireEvent.press(utils.getByLabelText('Dishes'));
}

beforeEach(() => {
  jest.clearAllMocks();
  mockList.mockResolvedValue([]);
  mockGet.mockResolvedValue(null);
  mockCreate.mockResolvedValue(5);
  mockPortion.mockResolvedValue(1);
  mockDone.mockResolvedValue(undefined);
});

describe('Dishes tab', () => {
  it('is the third tab and shows the empty state', async () => {
    const utils = render(<MealPrepScreen />);
    await openDishesTab(utils);
    expect(utils.getByLabelText('Weekly Plan')).toBeTruthy();
    expect(utils.getByLabelText('My Inventory')).toBeTruthy();
    expect(utils.getByText('No open dishes. Tap + New dish.')).toBeTruthy();
    expect(utils.getByLabelText('+ New dish')).toBeTruthy();
  });

  it('lists an open dish with its date, kcal and what is left', async () => {
    const dish: CookedDishSummary = makeDish({ left_g: 800 });
    mockList.mockResolvedValue([dish]);
    const utils = render(<MealPrepScreen />);
    await openDishesTab(utils);
    expect(utils.getByText('Test pasta · 19 Sep · 1200 kcal · 800 g left')).toBeTruthy();
  });

  it('asks for a cooked weight on a dish that has none', async () => {
    mockList.mockResolvedValue([makeDish({ cooked_weight_g: null, left_g: null })]);
    const utils = render(<MealPrepScreen />);
    await openDishesTab(utils);
    expect(utils.getByText('Test pasta · 19 Sep · 1200 kcal · set cooked weight')).toBeTruthy();
  });
});

describe('a new dish', () => {
  it('writes nothing when the sheet is closed before the first ingredient or weight', async () => {
    const utils = render(<MealPrepScreen />);
    await openDishesTab(utils);
    fireEvent.press(utils.getByLabelText('+ New dish'));
    expect(utils.getByLabelText('Add ingredient')).toBeTruthy();
    fireEvent.press(utils.getByLabelText('Close'));
    expect(mockCreate).not.toHaveBeenCalled();
    expect(mockSetWeight).not.toHaveBeenCalled();
  });

  it('creates exactly one dish with the first ingredient, using the name and date shown', async () => {
    const utils = render(<MealPrepScreen />);
    await openDishesTab(utils);
    fireEvent.press(utils.getByLabelText('+ New dish'));
    fireEvent.press(utils.getByLabelText('Add ingredient'));
    await act(async () => {
      fireEvent.press(utils.getByText('Pick test ingredient'));
    });
    expect(mockCreate).toHaveBeenCalledTimes(1);
    expect(mockCreate).toHaveBeenCalledWith({
      name: 'Dish',
      cookedOn: '2026-09-19',
      item: { name: 'Rice', grams: 100, kcal100g: 130, protein100g: 3, carbs100g: 28, fat100g: 0.3, productId: null },
    });
  });

  it('creates the dish when the cooked weight is saved first', async () => {
    const utils = render(<MealPrepScreen />);
    await openDishesTab(utils);
    fireEvent.press(utils.getByLabelText('+ New dish'));
    fireEvent.changeText(utils.getByLabelText('Cooked weight (g)'), '1200');
    await act(async () => {
      fireEvent.press(utils.getByLabelText('Save weight'));
    });
    expect(mockCreate).toHaveBeenCalledTimes(1);
    expect(mockCreate).toHaveBeenCalledWith({ name: 'Dish', cookedOn: '2026-09-19', cookedWeightG: 1200 });
  });
});

describe('an open dish', () => {
  async function openDish(dish: CookedDishDetail) {
    mockList.mockResolvedValue([dish]);
    mockGet.mockResolvedValue(dish);
    const utils = render(<MealPrepScreen />);
    await openDishesTab(utils);
    await act(async () => {
      fireEvent.press(utils.getByText(/^Test pasta · /));
    });
    return utils;
  }

  it('says it is locked and hides the editing controls once it has portions', async () => {
    const utils = await openDish(makeDish({ locked: true, portionCount: 2, left_g: 400 }));
    expect(utils.getByText(DISH_LOCKED_MESSAGE)).toBeTruthy();
    expect(utils.queryByLabelText('Add ingredient')).toBeNull();
    expect(utils.queryByLabelText('Save weight')).toBeNull();
  });

  it('needs a cooked weight before a portion can be logged', async () => {
    const utils = await openDish(makeDish({ cooked_weight_g: null, left_g: null }));
    expect(utils.getByText('Without the pot')).toBeTruthy();
    await act(async () => {
      fireEvent.press(utils.getByLabelText('Log a portion'));
    });
    expect(utils.queryByLabelText('Portion size (g)')).toBeNull();
    expect(mockPortion).not.toHaveBeenCalled();
  });

  it('closes the portion prompt when the cooked weight is cleared', async () => {
    const utils = await openDish(makeDish());
    await act(async () => {
      fireEvent.press(utils.getByLabelText('Log a portion'));
    });
    expect(utils.getByLabelText('Portion size (g)')).toBeTruthy();

    mockGet.mockResolvedValue(makeDish({ cooked_weight_g: null, left_g: null }));
    fireEvent.changeText(utils.getByLabelText('Cooked weight (g)'), '');
    await act(async () => {
      fireEvent.press(utils.getByLabelText('Save weight'));
    });

    expect(mockSetWeight).toHaveBeenCalledWith(5, null);
    expect(utils.queryByLabelText('Portion size (g)')).toBeNull();
    expect(utils.getByLabelText('Log a portion').props.accessibilityState?.disabled).toBe(true);
  });

  it('asks for an ingredient first when the dish has none', async () => {
    const utils = await openDish(makeDish({ itemCount: 0, totals: { calories: 0, protein: 0, carbs: 0, fat: 0 } }));
    await act(async () => {
      fireEvent.press(utils.getByLabelText('Log a portion'));
    });
    expect(utils.getByText('Add an ingredient first.')).toBeTruthy();
    expect(utils.queryByLabelText('Portion size (g)')).toBeNull();
    expect(mockPortion).not.toHaveBeenCalled();
  });

  it('confirms before logging more than is left, then logs it', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const utils = await openDish(makeDish({ locked: true, portionCount: 2, left_g: 400 }));
    fireEvent.press(utils.getByLabelText('Log a portion'));
    fireEvent.changeText(utils.getByLabelText('Portion size (g)'), '500');
    await act(async () => {
      fireEvent.press(utils.getByLabelText('Log'));
    });
    expect(mockPortion).not.toHaveBeenCalled();
    expect(alert).toHaveBeenCalledWith('Only 400 g left. Log anyway?', undefined, expect.any(Array));

    const buttons = alert.mock.calls[0][2] as { text: string; onPress?: () => void }[];
    await act(async () => {
      buttons.find((b) => b.text === 'Log anyway')!.onPress!();
    });
    expect(mockPortion).toHaveBeenCalledWith({ dishId: 5, date: '2026-09-19', grams: 500 });
    alert.mockRestore();
  });

  it('logs a portion that fits without asking', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const utils = await openDish(makeDish());
    fireEvent.press(utils.getByLabelText('Log a portion'));
    fireEvent.changeText(utils.getByLabelText('Portion size (g)'), '400');
    await act(async () => {
      fireEvent.press(utils.getByLabelText('Log'));
    });
    expect(alert).not.toHaveBeenCalled();
    expect(mockPortion).toHaveBeenCalledWith({ dishId: 5, date: '2026-09-19', grams: 400 });
    alert.mockRestore();
  });

  it('asks before marking a dish as done, and only marks it on confirm', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const utils = await openDish(makeDish());
    await act(async () => {
      fireEvent.press(utils.getByLabelText('Mark as done'));
    });
    expect(mockDone).not.toHaveBeenCalled();
    expect(alert).toHaveBeenCalledWith(
      'Mark as done?',
      'The dish leaves the Dishes tab and quick add. Its portions stay in the log.',
      [expect.objectContaining({ text: 'Cancel', style: 'cancel' }), expect.objectContaining({ text: 'Mark as done' })]
    );

    const buttons = alert.mock.calls[0][2] as { text: string; onPress?: () => void }[];
    await act(async () => {
      buttons.find((b) => b.text === 'Mark as done')!.onPress!();
    });
    expect(mockDone).toHaveBeenCalledTimes(1);
    expect(mockDone).toHaveBeenCalledWith(5);
    alert.mockRestore();
  });

  it('saves a changed name when the sheet is closed', async () => {
    const utils = await openDish(makeDish());
    fireEvent.changeText(utils.getByLabelText('Dish name'), 'Chili con carne');
    await act(async () => {
      fireEvent.press(utils.getByLabelText('Close'));
    });
    expect(mockUpdate).toHaveBeenCalledWith(5, { name: 'Chili con carne', cookedOn: '2026-09-19' });
    expect(utils.queryByLabelText('Dish name')).toBeNull();
  });

  it('closes without writing when the name is unchanged', async () => {
    const utils = await openDish(makeDish());
    await act(async () => {
      fireEvent.press(utils.getByLabelText('Close'));
    });
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(utils.queryByLabelText('Dish name')).toBeNull();
  });

  it('saves a changed name before marking the dish as done', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const utils = await openDish(makeDish());
    fireEvent.changeText(utils.getByLabelText('Dish name'), 'Chili con carne');
    await act(async () => {
      fireEvent.press(utils.getByLabelText('Mark as done'));
    });
    const buttons = alert.mock.calls[0][2] as { text: string; onPress?: () => void }[];
    await act(async () => {
      buttons.find((b) => b.text === 'Mark as done')!.onPress!();
    });
    expect(mockUpdate).toHaveBeenCalledWith(5, { name: 'Chili con carne', cookedOn: '2026-09-19' });
    expect(mockUpdate.mock.invocationCallOrder[0]).toBeLessThan(mockDone.mock.invocationCallOrder[0]);
    alert.mockRestore();
  });
});

describe('loading an open dish', () => {
  async function pressDish(utils: ReturnType<typeof render>) {
    await openDishesTab(utils);
    await act(async () => {
      fireEvent.press(utils.getByText(/^Test pasta · /));
    });
  }

  it('shows the edit fields only once the dish has loaded', async () => {
    let resolve: (dish: CookedDishDetail) => void = () => {};
    mockList.mockResolvedValue([makeDish()]);
    mockGet.mockReturnValue(new Promise((r) => (resolve = r)));
    const utils = render(<MealPrepScreen />);
    await pressDish(utils);
    expect(utils.getByLabelText('Close')).toBeTruthy();
    expect(utils.queryByLabelText('Dish name')).toBeNull();
    expect(utils.queryByLabelText('Save weight')).toBeNull();

    await act(async () => resolve(makeDish()));
    expect(utils.getByLabelText('Dish name').props.value).toBe('Test pasta');
  });

  it.each([
    ['fails', () => mockGet.mockRejectedValue(new Error('db'))],
    ['finds no dish', () => mockGet.mockResolvedValue(null)],
  ])('shows the alert and closes the sheet when the load %s', async (_name, arrange) => {
    const quiet = jest.spyOn(console, 'error').mockImplementation(() => {});
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    mockList.mockResolvedValue([makeDish()]);
    arrange();
    const utils = render(<MealPrepScreen />);
    await pressDish(utils);
    expect(alert).toHaveBeenCalledWith('Could not load the dish', 'The dish could not be read.');
    expect(utils.queryByLabelText('Close')).toBeNull();
    expect(utils.queryByLabelText('Dish name')).toBeNull();
    alert.mockRestore();
    quiet.mockRestore();
  });
});
