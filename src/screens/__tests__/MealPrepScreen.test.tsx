import { Alert, StyleSheet, useColorScheme } from 'react-native';
import { render, fireEvent, act } from '@testing-library/react-native';

// ─── Mocks ──────────────────────────────────────────────────────────────────

jest.mock('@react-navigation/native', () => ({
  // MealPrepScreen's load-on-focus effect only needs to run once on mount
  // for these tests, so the focus effect is modeled as a plain mount effect.
  useFocusEffect: (callback: () => void | (() => void)) => {
    const { useEffect } = require('react');
    useEffect(callback, []);
  },
}));

jest.mock('../../db/database', () => ({
  getMealInventory: jest.fn().mockResolvedValue([]),
  getWeeklyMealPlan: jest.fn().mockResolvedValue([]),
  getFoodLogTotalsByDate: jest.fn(() => Promise.resolve({})),
  listOpenCookedDishes: jest.fn(() => Promise.resolve([])),
  logCookedMeal: jest.fn().mockResolvedValue(undefined),
  assignMealToPlan: jest.fn().mockResolvedValue(undefined),
  toggleMealConsumed: jest.fn().mockResolvedValue(undefined),
  removeMealFromPlan: jest.fn().mockResolvedValue(undefined),
  getRecipes: jest.fn().mockResolvedValue([]),
  getRecipesIncludingArchived: jest.fn().mockResolvedValue([]),
  getOftenCookedRecipes: jest.fn().mockResolvedValue([]),
  toISODate: jest.fn(() => '2026-09-19'),
  resetCookEmptyNotified: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../../services/notifications', () => ({
  checkAndNotifyEmptyInventory: jest.fn().mockResolvedValue(undefined),
}));

import MealPrepScreen from '../MealPrepScreen';
import {
  getRecipes,
  getRecipesIncludingArchived,
  getMealInventory,
  getWeeklyMealPlan,
  logCookedMeal,
  assignMealToPlan,
  toggleMealConsumed,
  removeMealFromPlan,
  resetCookEmptyNotified,
  Recipe,
  MealInventoryWithRecipe,
  WeeklyMealPlanItem,
} from '../../db/database';
import { checkAndNotifyEmptyInventory } from '../../services/notifications';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { DarkColors } from '../../theme/tokens';

const mockGetRecipes = jest.mocked(getRecipes);
const mockGetRecipesIncludingArchived = jest.mocked(getRecipesIncludingArchived);
const mockGetMealInventory = jest.mocked(getMealInventory);
const mockGetWeeklyMealPlan = jest.mocked(getWeeklyMealPlan);
const mockLogCookedMeal = jest.mocked(logCookedMeal);
const mockResetCookEmptyNotified = jest.mocked(resetCookEmptyNotified);
const mockAssignMealToPlan = jest.mocked(assignMealToPlan);
const mockToggleMealConsumed = jest.mocked(toggleMealConsumed);
const mockRemoveMealFromPlan = jest.mocked(removeMealFromPlan);
const mockCheckAndNotifyEmptyInventory = jest.mocked(checkAndNotifyEmptyInventory);

function makeRecipe(overrides: Partial<Recipe> = {}): Recipe {
  return {
    id: 'r1',
    title: 'Chicken Bowl',
    category: 'lunch',
    calories: 450,
    protein: 35,
    carbs: 40,
    fat: 12,
    prepTimeMinutes: 20,
    defaultServings: 2,
    ingredients: [],
    instructions: '',
    freezerTips: '',
    ...overrides,
  };
}

const mockRecipes: Recipe[] = [
  makeRecipe({ id: 'r1', title: 'Chicken Bowl' }),
  makeRecipe({ id: 'r2', title: 'Veggie Stew' }),
];

/** Flush pending microtasks (the mocked DB promises resolving on mount). */
async function flushMicrotasks() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

/** Render the screen, flush its initial load, and open the Log Meal modal. */
async function renderWithModalOpen() {
  const utils = render(<MealPrepScreen />);
  await flushMicrotasks();

  fireEvent.press(utils.getByLabelText('My Inventory'));
  fireEvent.press(utils.getByLabelText('+ Log Cooked Meal'));

  return utils;
}

describe('MealPrepScreen', () => {
  it('is a valid React Component', () => {
    expect(typeof MealPrepScreen).toBe('function');
  });
});

describe('MealPrepScreen log meal modal', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetRecipes.mockResolvedValue(mockRecipes);
    mockGetRecipesIncludingArchived.mockResolvedValue(mockRecipes);
    mockGetMealInventory.mockResolvedValue([]);
    mockGetWeeklyMealPlan.mockResolvedValue([]);
    mockLogCookedMeal.mockResolvedValue(undefined);
    mockResetCookEmptyNotified.mockResolvedValue(undefined);
  });

  it('disables Save with no recipe selected, even with the default portions', async () => {
    const { getByLabelText } = await renderWithModalOpen();

    const saveBtn = getByLabelText('Save');
    expect(saveBtn.props.accessibilityState.disabled).toBe(true);
  });

  it('disables Save once portions is cleared after selecting a recipe', async () => {
    const { getByText, getByLabelText } = await renderWithModalOpen();

    fireEvent.press(getByText('Chicken Bowl'));
    fireEvent.changeText(getByLabelText('Portions cooked'), '');

    const saveBtn = getByLabelText('Save');
    expect(saveBtn.props.accessibilityState.disabled).toBe(true);
    // Empty text shows no inline error — it just disables Save.
    expect(() => getByText('Enter 1–50 portions')).toThrow();
  });

  it('shows "Enter 1–50 portions" and disables Save for a non-integer value ("2,5")', async () => {
    const { getByText, getByLabelText } = await renderWithModalOpen();

    fireEvent.press(getByText('Chicken Bowl'));
    fireEvent.changeText(getByLabelText('Portions cooked'), '2,5');

    expect(getByText('Enter 1–50 portions')).toBeTruthy();
    expect(getByLabelText('Save').props.accessibilityState.disabled).toBe(true);
  });

  it('shows the error and disables Save for out-of-range values (0 and 51)', async () => {
    const { getByText, getByLabelText, queryByText } = await renderWithModalOpen();

    fireEvent.press(getByText('Chicken Bowl'));

    fireEvent.changeText(getByLabelText('Portions cooked'), '0');
    expect(getByText('Enter 1–50 portions')).toBeTruthy();
    expect(getByLabelText('Save').props.accessibilityState.disabled).toBe(true);

    fireEvent.changeText(getByLabelText('Portions cooked'), '51');
    expect(getByText('Enter 1–50 portions')).toBeTruthy();
    expect(getByLabelText('Save').props.accessibilityState.disabled).toBe(true);

    // Sanity: the error only shows up while the text is actually invalid.
    fireEvent.changeText(getByLabelText('Portions cooked'), '12');
    expect(queryByText('Enter 1–50 portions')).toBeNull();
  });

  it('enables Save for a valid integer ("12") once a recipe is selected', async () => {
    const { getByText, getByLabelText, queryByText } = await renderWithModalOpen();

    fireEvent.press(getByText('Chicken Bowl'));
    fireEvent.changeText(getByLabelText('Portions cooked'), '12');

    expect(queryByText('Enter 1–50 portions')).toBeNull();
    expect(getByLabelText('Save').props.accessibilityState.disabled).toBe(false);
  });

  it('resets to portions "4" and no recipe selected on Cancel + reopen', async () => {
    const { getByText, getByLabelText, queryByLabelText, getByDisplayValue } =
      await renderWithModalOpen();

    fireEvent.press(getByText('Chicken Bowl'));
    fireEvent.changeText(getByLabelText('Portions cooked'), '6');

    fireEvent.press(getByLabelText('Cancel'));

    // Conditionally mounted — closed means it's gone from the tree.
    expect(queryByLabelText('Portions cooked')).toBeNull();

    fireEvent.press(getByLabelText('+ Log Cooked Meal'));

    expect(getByDisplayValue('4')).toBeTruthy();
    // No recipe selected on the fresh open — Save is disabled again.
    expect(getByLabelText('Save').props.accessibilityState.disabled).toBe(true);
  });

  it('saves the parsed integer, closes the modal, and the next open is clean', async () => {
    const { getByText, getByLabelText, queryByLabelText, getByDisplayValue } =
      await renderWithModalOpen();

    fireEvent.press(getByText('Chicken Bowl'));
    fireEvent.changeText(getByLabelText('Portions cooked'), '6');

    await act(async () => {
      fireEvent.press(getByLabelText('Save'));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mockLogCookedMeal).toHaveBeenCalledTimes(1);
    expect(mockLogCookedMeal).toHaveBeenCalledWith('r1', 6);

    // Modal closed itself after a successful save.
    expect(queryByLabelText('Portions cooked')).toBeNull();

    fireEvent.press(getByLabelText('+ Log Cooked Meal'));

    expect(getByDisplayValue('4')).toBeTruthy();
    expect(getByLabelText('Save').props.accessibilityState.disabled).toBe(true);
  });
});

/** Press a control inside act and let the resulting promise chain settle. */
async function pressAndFlush(element: Parameters<typeof fireEvent.press>[0]) {
  await act(async () => {
    fireEvent.press(element);
    for (let i = 0; i < 6; i++) await Promise.resolve();
  });
}

describe('MealPrepScreen write failure feedback', () => {
  let alertSpy: jest.SpyInstance;
  let errorSpy: jest.SpyInstance;
  let warnSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    mockGetRecipes.mockResolvedValue(mockRecipes);
    mockGetRecipesIncludingArchived.mockResolvedValue(mockRecipes);
    mockGetMealInventory.mockResolvedValue([]);
    mockGetWeeklyMealPlan.mockResolvedValue([]);
    mockLogCookedMeal.mockResolvedValue(undefined);
    mockAssignMealToPlan.mockResolvedValue(undefined);
    mockToggleMealConsumed.mockResolvedValue(undefined);
    mockResetCookEmptyNotified.mockResolvedValue(undefined);
    mockCheckAndNotifyEmptyInventory.mockResolvedValue(undefined);
  });

  afterEach(() => {
    alertSpy.mockRestore();
    errorSpy.mockRestore();
    warnSpy.mockRestore();
  });

  it('alerts once and keeps the modal and its inputs when logCookedMeal rejects', async () => {
    mockLogCookedMeal.mockRejectedValue(new Error('x'));
    const { getByText, getByLabelText, getByDisplayValue } = await renderWithModalOpen();

    fireEvent.press(getByText('Chicken Bowl'));
    fireEvent.changeText(getByLabelText('Portions cooked'), '6');
    await pressAndFlush(getByLabelText('Save'));

    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(alertSpy.mock.calls[0][0]).toBe('Error');
    expect(getByText('Log Cooked Meal')).toBeTruthy();
    expect(getByDisplayValue('6')).toBeTruthy();
    expect(getByLabelText('Save').props.accessibilityState.disabled).toBe(false);

    await pressAndFlush(getByLabelText('Save'));

    expect(mockLogCookedMeal).toHaveBeenCalledTimes(2);
    expect(mockLogCookedMeal).toHaveBeenLastCalledWith('r1', 6);
  });

  const inventoryItem: MealInventoryWithRecipe = {
    id: 1,
    recipe_id: 'r1',
    portions_available: 3,
    date_cooked: '2026-09-18',
    recipe: mockRecipes[0],
  };

  const todaysLunch: WeeklyMealPlanItem = {
    id: 7,
    date: '2026-09-19',
    meal_type: 'Lunch',
    recipe_id: 'r1',
    is_consumed: false,
    consumed_from_inventory_id: null,
  };

  it('alerts and keeps the assign modal open when assignMealToPlan rejects', async () => {
    mockGetMealInventory.mockResolvedValue([inventoryItem]);
    mockAssignMealToPlan.mockRejectedValue(new Error('x'));
    const utils = render(<MealPrepScreen />);
    await flushMicrotasks();

    fireEvent.press(utils.getAllByLabelText('Assign recipe to Lunch')[0]);
    await pressAndFlush(utils.getByText('Chicken Bowl'));

    expect(mockAssignMealToPlan).toHaveBeenCalledTimes(1);
    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(alertSpy.mock.calls[0][0]).toBe('Error');
    expect(utils.getByText('Assign from Inventory')).toBeTruthy();
  });

  it('alerts when toggleMealConsumed rejects', async () => {
    mockGetWeeklyMealPlan.mockResolvedValue([todaysLunch]);
    mockToggleMealConsumed.mockRejectedValue(new Error('x'));
    const utils = render(<MealPrepScreen />);
    await flushMicrotasks();
    mockGetWeeklyMealPlan.mockClear();

    await pressAndFlush(utils.getByLabelText('Mark Chicken Bowl consumed'));

    expect(mockToggleMealConsumed).toHaveBeenCalledWith(7, true);
    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(alertSpy.mock.calls[0][0]).toBe('Error');
    expect(mockCheckAndNotifyEmptyInventory).toHaveBeenCalledTimes(1);
    expect(mockGetWeeklyMealPlan).not.toHaveBeenCalled();
  });

  it('closes the log modal without alerting when resetCookEmptyNotified rejects after a saved log', async () => {
    mockResetCookEmptyNotified.mockRejectedValue(new Error('x'));
    const { getByText, getByLabelText, queryByLabelText } = await renderWithModalOpen();

    fireEvent.press(getByText('Chicken Bowl'));
    await pressAndFlush(getByLabelText('Save'));

    expect(mockLogCookedMeal).toHaveBeenCalledTimes(1);
    expect(alertSpy).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalled();
    expect(queryByLabelText('Portions cooked')).toBeNull();
  });

  it('still reloads without alerting when checkAndNotifyEmptyInventory rejects after a saved toggle', async () => {
    mockGetWeeklyMealPlan.mockResolvedValue([todaysLunch]);
    const utils = render(<MealPrepScreen />);
    await flushMicrotasks();
    mockCheckAndNotifyEmptyInventory.mockRejectedValue(new Error('x'));
    mockGetWeeklyMealPlan.mockClear();

    await pressAndFlush(utils.getByLabelText('Mark Chicken Bowl consumed'));

    expect(mockToggleMealConsumed).toHaveBeenCalledWith(7, true);
    expect(alertSpy).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalled();
    expect(mockGetWeeklyMealPlan).toHaveBeenCalledTimes(1);
  });
});

describe('MealPrepScreen planned meal of an archived recipe', () => {
  const archivedRecipe = makeRecipe({
    id: 'r-archived',
    title: 'Archived Curry',
    calories: 777,
    protein: 55,
  });
  const archivedLunch: WeeklyMealPlanItem = {
    id: 9,
    date: '2026-09-19',
    meal_type: 'Lunch',
    recipe_id: 'r-archived',
    is_consumed: true,
    consumed_from_inventory_id: null,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockGetRecipes.mockResolvedValue([]);
    mockGetRecipesIncludingArchived.mockResolvedValue([archivedRecipe]);
    mockGetMealInventory.mockResolvedValue([]);
    mockGetWeeklyMealPlan.mockResolvedValue([archivedLunch]);
  });

  it('shows the real title and counts its macros in the consumed total', async () => {
    const { getByText, getAllByText, queryByText } = render(<MealPrepScreen />);
    await flushMicrotasks();

    expect(getByText('Archived Curry')).toBeTruthy();
    expect(queryByText('Unknown Recipe')).toBeNull();
    expect(getByText('CONSUMED TODAY')).toBeTruthy();
    expect(getAllByText('777 kcal · 55g protein')).toHaveLength(2);
  });

  it('keeps the archived recipe out of the Log Cooked Meal list', async () => {
    mockGetRecipes.mockResolvedValue([mockRecipes[0]]);
    const { getByText, queryByText } = await renderWithModalOpen();

    expect(getByText('Chicken Bowl')).toBeTruthy();
    expect(queryByText('Archived Curry')).toBeNull();
  });
});

describe('MealPrepScreen first-load failure', () => {
  let alertSpy: jest.SpyInstance;
  let errorSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    mockGetRecipes.mockResolvedValue([]);
    mockGetRecipesIncludingArchived.mockResolvedValue([]);
    mockGetMealInventory.mockResolvedValue([]);
    mockGetWeeklyMealPlan.mockResolvedValue([]);
  });

  afterEach(() => {
    alertSpy.mockRestore();
    errorSpy.mockRestore();
  });

  it('shows an error view with Retry and keeps the tab switcher when the first load rejects', async () => {
    mockGetMealInventory.mockRejectedValue(new Error('db down'));
    const { getByText, getByLabelText, queryByText } = render(<MealPrepScreen />);
    await flushMicrotasks();

    expect(getByText("Couldn't load your meals")).toBeTruthy();
    expect(getByText('Your data is safe. Try again.')).toBeTruthy();
    expect(getByLabelText('Retry')).toBeTruthy();
    expect(getByLabelText('Weekly Plan')).toBeTruthy();
    expect(getByLabelText('My Inventory')).toBeTruthy();
    expect(queryByText('Your inventory is empty')).toBeNull();
    expect(alertSpy).not.toHaveBeenCalled();
  });

  it.each([
    ['getWeeklyMealPlan', mockGetWeeklyMealPlan],
    ['getRecipes', mockGetRecipes],
    ['getRecipesIncludingArchived', mockGetRecipesIncludingArchived],
  ])('shows the error view when %s rejects', async (_name, mock) => {
    mock.mockRejectedValue(new Error('db down'));
    const { getByText } = render(<MealPrepScreen />);
    await flushMicrotasks();

    expect(getByText("Couldn't load your meals")).toBeTruthy();
  });

  it('Retry reloads and replaces the error view with the data', async () => {
    mockGetMealInventory.mockRejectedValueOnce(new Error('db down'));
    mockGetRecipesIncludingArchived.mockResolvedValue(mockRecipes);
    mockGetWeeklyMealPlan.mockResolvedValue([
      {
        id: 3,
        date: '2026-09-19',
        meal_type: 'Lunch',
        recipe_id: 'r1',
        is_consumed: false,
        consumed_from_inventory_id: null,
      },
    ]);
    const { getByText, getByLabelText, queryByText } = render(<MealPrepScreen />);
    await flushMicrotasks();
    expect(getByText("Couldn't load your meals")).toBeTruthy();

    await act(async () => {
      fireEvent.press(getByLabelText('Retry'));
    });
    await flushMicrotasks();

    expect(queryByText("Couldn't load your meals")).toBeNull();
    expect(getByText('Chicken Bowl')).toBeTruthy();
  });
});

describe('MealPrepScreen in-flight write guard', () => {
  let alertSpy: jest.SpyInstance;
  let errorSpy: jest.SpyInstance;

  const inventoryItem: MealInventoryWithRecipe = {
    id: 1,
    recipe_id: 'r1',
    portions_available: 3,
    date_cooked: '2026-09-18',
    recipe: mockRecipes[0],
  };

  function deferred() {
    let resolve!: () => void;
    let reject!: (e: Error) => void;
    const promise = new Promise<void>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  }

  async function renderWithAssignOpen() {
    const utils = render(<MealPrepScreen />);
    await flushMicrotasks();
    fireEvent.press(utils.getAllByLabelText('Assign recipe to Lunch')[0]);
    return utils;
  }

  beforeEach(() => {
    jest.clearAllMocks();
    alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    mockGetRecipes.mockResolvedValue(mockRecipes);
    mockGetRecipesIncludingArchived.mockResolvedValue(mockRecipes);
    mockGetMealInventory.mockResolvedValue([inventoryItem]);
    mockGetWeeklyMealPlan.mockResolvedValue([]);
    mockLogCookedMeal.mockResolvedValue(undefined);
    mockAssignMealToPlan.mockResolvedValue(undefined);
    mockResetCookEmptyNotified.mockResolvedValue(undefined);
  });

  afterEach(() => {
    alertSpy.mockRestore();
    errorSpy.mockRestore();
  });

  it('calls logCookedMeal once for two Save presses in the same tick and disables Save while pending', async () => {
    const d = deferred();
    mockLogCookedMeal.mockReturnValue(d.promise);
    mockGetMealInventory.mockResolvedValue([]);
    const { getByText, getByLabelText } = await renderWithModalOpen();
    fireEvent.press(getByText('Chicken Bowl'));

    await act(async () => {
      fireEvent.press(getByLabelText('Save'));
      fireEvent.press(getByLabelText('Save'));
    });

    expect(mockLogCookedMeal).toHaveBeenCalledTimes(1);
    expect(getByLabelText('Save').props.accessibilityState.disabled).toBe(true);

    await act(async () => {
      d.resolve();
    });
  });

  it('clears the log guard after a rejected write so a retry calls again', async () => {
    mockLogCookedMeal.mockRejectedValue(new Error('x'));
    mockGetMealInventory.mockResolvedValue([]);
    const { getByText, getByLabelText } = await renderWithModalOpen();
    fireEvent.press(getByText('Chicken Bowl'));

    await pressAndFlush(getByLabelText('Save'));
    expect(getByLabelText('Save').props.accessibilityState.disabled).toBe(false);
    await pressAndFlush(getByLabelText('Save'));

    expect(mockLogCookedMeal).toHaveBeenCalledTimes(2);
  });

  it('lists two batches of one recipe once with the summed portions and assigns by recipe id', async () => {
    mockGetMealInventory.mockResolvedValue([
      inventoryItem,
      { ...inventoryItem, id: 2, portions_available: 2, date_cooked: '2026-09-17' },
    ]);
    const utils = await renderWithAssignOpen();

    expect(utils.getAllByText('Chicken Bowl')).toHaveLength(1);
    expect(utils.getByText('5x', { includeHiddenElements: true })).toBeTruthy();

    await pressAndFlush(utils.getByText('Chicken Bowl'));

    expect(mockAssignMealToPlan).toHaveBeenCalledTimes(1);
    expect(mockAssignMealToPlan).toHaveBeenCalledWith(expect.any(String), expect.any(String), 'r1');
  });

  it('calls assignMealToPlan once for two row presses in the same tick', async () => {
    const d = deferred();
    mockAssignMealToPlan.mockReturnValue(d.promise);
    const utils = await renderWithAssignOpen();
    const row = utils.getByText('Chicken Bowl');

    await act(async () => {
      fireEvent.press(row);
      fireEvent.press(row);
    });

    expect(mockAssignMealToPlan).toHaveBeenCalledTimes(1);

    await act(async () => {
      d.resolve();
    });
  });

  it('clears the assign guard after a rejected write so a retry calls again', async () => {
    mockAssignMealToPlan.mockRejectedValue(new Error('x'));
    const utils = await renderWithAssignOpen();

    await pressAndFlush(utils.getByText('Chicken Bowl'));
    await pressAndFlush(utils.getByText('Chicken Bowl'));

    expect(mockAssignMealToPlan).toHaveBeenCalledTimes(2);
    expect(alertSpy).toHaveBeenCalledTimes(2);
  });
});

describe('MealPrepScreen remove planned meal', () => {
  let alertSpy: jest.SpyInstance;
  let errorSpy: jest.SpyInstance;

  const eatenLunch: WeeklyMealPlanItem = {
    id: 7,
    date: '2026-09-19',
    meal_type: 'Lunch',
    recipe_id: 'r1',
    is_consumed: true,
    consumed_from_inventory_id: 1,
  };
  const pendingLunch: WeeklyMealPlanItem = { ...eatenLunch, is_consumed: false };

  const eatenMessage =
    'This portion will go back to your inventory and the meal will be removed from your nutrition history.';
  const pendingMessage = 'Remove this meal from your plan?';

  /** The destructive "Remove" button of the most recent confirm. */
  function confirmButton(name: string) {
    const buttons = alertSpy.mock.calls[alertSpy.mock.calls.length - 1][2] as {
      text: string;
      style?: string;
      onPress?: () => void;
    }[];
    const button = buttons.find((b) => b.text === name);
    if (!button) throw new Error(`no ${name} button`);
    return button;
  }

  beforeEach(() => {
    jest.clearAllMocks();
    alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    mockGetRecipes.mockResolvedValue(mockRecipes);
    mockGetRecipesIncludingArchived.mockResolvedValue(mockRecipes);
    mockGetMealInventory.mockResolvedValue([]);
    mockGetWeeklyMealPlan.mockResolvedValue([eatenLunch]);
    mockRemoveMealFromPlan.mockResolvedValue(undefined);
  });

  afterEach(() => {
    alertSpy.mockRestore();
    errorSpy.mockRestore();
  });

  it('offers Remove on an eaten plan and only opens the confirm when pressed', async () => {
    const utils = render(<MealPrepScreen />);
    await flushMicrotasks();

    fireEvent.press(utils.getByLabelText('Remove Chicken Bowl from plan'));

    expect(mockRemoveMealFromPlan).not.toHaveBeenCalled();
    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(alertSpy.mock.calls[0][1]).toBe(eatenMessage);
    expect(confirmButton('Remove').style).toBe('destructive');
  });

  it('shows the simple confirm for a plan that was not eaten', async () => {
    mockGetWeeklyMealPlan.mockResolvedValue([pendingLunch]);
    const utils = render(<MealPrepScreen />);
    await flushMicrotasks();

    fireEvent.press(utils.getByLabelText('Remove Chicken Bowl from plan'));

    expect(alertSpy.mock.calls[0][1]).toBe(pendingMessage);
  });

  it('omits the inventory sentence for an eaten plan that debited nothing', async () => {
    mockGetWeeklyMealPlan.mockResolvedValue([{ ...eatenLunch, consumed_from_inventory_id: null }]);
    const utils = render(<MealPrepScreen />);
    await flushMicrotasks();

    fireEvent.press(utils.getByLabelText('Remove Chicken Bowl from plan'));

    expect(alertSpy.mock.calls[0][1]).toBe(
      'This meal will be removed from your nutrition history.'
    );
    expect(alertSpy.mock.calls[0][1]).not.toContain('inventory');
    expect(confirmButton('Remove').style).toBe('destructive');
  });

  it('shows the simple confirm for a plan that was not eaten and has no pointer', async () => {
    mockGetWeeklyMealPlan.mockResolvedValue([{ ...pendingLunch, consumed_from_inventory_id: null }]);
    const utils = render(<MealPrepScreen />);
    await flushMicrotasks();

    fireEvent.press(utils.getByLabelText('Remove Chicken Bowl from plan'));

    expect(alertSpy.mock.calls[0][1]).toBe(pendingMessage);
  });

  it('removes the plan once on confirm, reloads, and the slot shows Assign again', async () => {
    const utils = render(<MealPrepScreen />);
    await flushMicrotasks();
    const assignBefore = utils.getAllByLabelText('Assign recipe to Lunch').length;
    mockGetWeeklyMealPlan.mockClear();
    mockGetWeeklyMealPlan.mockResolvedValue([]);

    fireEvent.press(utils.getByLabelText('Remove Chicken Bowl from plan'));
    await act(async () => {
      confirmButton('Remove').onPress?.();
      for (let i = 0; i < 6; i++) await Promise.resolve();
    });

    expect(mockRemoveMealFromPlan).toHaveBeenCalledTimes(1);
    expect(mockRemoveMealFromPlan).toHaveBeenCalledWith(7);
    expect(mockGetWeeklyMealPlan).toHaveBeenCalledTimes(1);
    expect(utils.queryByLabelText('Remove Chicken Bowl from plan')).toBeNull();
    expect(utils.getAllByLabelText('Assign recipe to Lunch')).toHaveLength(assignBefore + 1);
  });

  it('makes no db call when the confirm is cancelled', async () => {
    const utils = render(<MealPrepScreen />);
    await flushMicrotasks();
    mockGetWeeklyMealPlan.mockClear();

    fireEvent.press(utils.getByLabelText('Remove Chicken Bowl from plan'));
    expect(confirmButton('Cancel').style).toBe('cancel');
    await act(async () => {
      confirmButton('Cancel').onPress?.();
    });

    expect(mockRemoveMealFromPlan).not.toHaveBeenCalled();
    expect(mockGetWeeklyMealPlan).not.toHaveBeenCalled();
  });

  it('alerts and does not reload when removeMealFromPlan rejects', async () => {
    mockRemoveMealFromPlan.mockRejectedValue(new Error('x'));
    const utils = render(<MealPrepScreen />);
    await flushMicrotasks();
    mockGetWeeklyMealPlan.mockClear();

    fireEvent.press(utils.getByLabelText('Remove Chicken Bowl from plan'));
    await act(async () => {
      confirmButton('Remove').onPress?.();
      for (let i = 0; i < 6; i++) await Promise.resolve();
    });

    expect(alertSpy).toHaveBeenLastCalledWith(
      'Error',
      'Failed to remove the meal. Please try again.'
    );
    expect(mockGetWeeklyMealPlan).not.toHaveBeenCalled();
    expect(utils.getByLabelText('Remove Chicken Bowl from plan')).toBeTruthy();
  });

  it('removes a plan whose recipe is archived', async () => {
    const archived = makeRecipe({ id: 'r-archived', title: 'Archived Curry' });
    mockGetRecipes.mockResolvedValue([]);
    mockGetRecipesIncludingArchived.mockResolvedValue([archived]);
    mockGetWeeklyMealPlan.mockResolvedValue([{ ...eatenLunch, id: 9, recipe_id: 'r-archived' }]);
    const utils = render(<MealPrepScreen />);
    await flushMicrotasks();

    fireEvent.press(utils.getByLabelText('Remove Archived Curry from plan'));
    await act(async () => {
      confirmButton('Remove').onPress?.();
      for (let i = 0; i < 6; i++) await Promise.resolve();
    });

    expect(mockRemoveMealFromPlan).toHaveBeenCalledWith(9);
  });

  it('offers Remove when the recipe is missing entirely', async () => {
    mockGetRecipesIncludingArchived.mockResolvedValue([]);
    mockGetWeeklyMealPlan.mockResolvedValue([{ ...eatenLunch, id: 11, recipe_id: 'gone' }]);
    const utils = render(<MealPrepScreen />);
    await flushMicrotasks();

    fireEvent.press(utils.getByLabelText('Remove Lunch from plan'));
    await act(async () => {
      confirmButton('Remove').onPress?.();
      for (let i = 0; i < 6; i++) await Promise.resolve();
    });

    expect(mockRemoveMealFromPlan).toHaveBeenCalledWith(11);
  });

  it('calls removeMealFromPlan once when the confirm is accepted twice in one tick', async () => {
    let resolve!: () => void;
    mockRemoveMealFromPlan.mockReturnValue(
      new Promise<void>((res) => {
        resolve = res;
      })
    );
    const utils = render(<MealPrepScreen />);
    await flushMicrotasks();

    fireEvent.press(utils.getByLabelText('Remove Chicken Bowl from plan'));
    const confirm = confirmButton('Remove');
    await act(async () => {
      confirm.onPress?.();
      confirm.onPress?.();
    });

    expect(mockRemoveMealFromPlan).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolve();
    });
  });
});

describe('dark mode', () => {
  beforeEach(() => {
    jest.mocked(useColorScheme).mockReturnValue('dark');
  });

  afterEach(() => {
    jest.mocked(useColorScheme).mockReset();
  });

  it('colours the inactive tab from the dark palette', async () => {
    const utils = render(<MealPrepScreen />, { wrapper: ThemeProvider });
    await flushMicrotasks();

    expect(StyleSheet.flatten(utils.getByText('My Inventory').props.style).color).toBe(DarkColors.textSecondary);
  });
});

it('leaves the title to the navigation header', async () => {
  const utils = render(<MealPrepScreen />);
  await flushMicrotasks();

  expect(utils.queryByText('Meal Plan')).toBeNull();
  expect(utils.queryByText('Plan, track & inventory your meals')).toBeNull();
  expect(utils.getByText('My Inventory')).toBeTruthy();
});

it.each(['Lunch', 'Dinner'])('keeps the %s label on one line without a fixed width', async (label) => {
  const utils = render(<MealPrepScreen />);
  await flushMicrotasks();

  const { props } = utils.getAllByText(label)[0];
  expect(props.numberOfLines).toBe(1);
  expect(StyleSheet.flatten(props.style).width).toBeUndefined();
});

describe('MealPrepScreen pill labels', () => {
  const batch = (id: number, recipe: Recipe, portions: number): MealInventoryWithRecipe => ({
    id,
    recipe_id: recipe.id,
    portions_available: portions,
    date_cooked: '2026-09-18',
    recipe,
  });

  beforeEach(() => {
    jest.clearAllMocks();
    mockGetRecipes.mockResolvedValue(mockRecipes);
    mockGetRecipesIncludingArchived.mockResolvedValue(mockRecipes);
    mockGetMealInventory.mockResolvedValue([]);
    mockGetWeeklyMealPlan.mockResolvedValue([]);
  });

  it('reads the portions left on each batch card', async () => {
    mockGetMealInventory.mockResolvedValue([batch(1, mockRecipes[0], 3), batch(2, mockRecipes[1], 1)]);
    const utils = render(<MealPrepScreen />);
    await flushMicrotasks();
    fireEvent.press(utils.getByLabelText('My Inventory'));

    expect(utils.getByLabelText('3 portions left')).toBeTruthy();
    expect(utils.getByLabelText('1 portion left')).toBeTruthy();
  });

  it('reads the summed portions available in the assign picker', async () => {
    mockGetMealInventory.mockResolvedValue([
      batch(1, mockRecipes[0], 3),
      batch(2, mockRecipes[0], 2),
      batch(3, mockRecipes[1], 1),
    ]);
    const utils = render(<MealPrepScreen />);
    await flushMicrotasks();
    fireEvent.press(utils.getAllByLabelText('Assign recipe to Lunch')[0]);

    expect(utils.getByLabelText('5 portions available')).toBeTruthy();
    expect(utils.getByLabelText('1 portion available')).toBeTruthy();
  });

  it('reads the day total as consumed kcal, leaving out unticked meals', async () => {
    mockGetRecipesIncludingArchived.mockResolvedValue([
      makeRecipe({ calories: 1850 }),
      makeRecipe({ id: 'r2', title: 'Veggie Stew', calories: 500 }),
    ]);
    const meal = { date: '2026-09-19', consumed_from_inventory_id: null };
    mockGetWeeklyMealPlan.mockResolvedValue([
      { ...meal, id: 1, meal_type: 'Lunch', recipe_id: 'r1', is_consumed: true },
      { ...meal, id: 2, meal_type: 'Dinner', recipe_id: 'r2', is_consumed: false },
    ]);
    const utils = render(<MealPrepScreen />);
    await flushMicrotasks();

    expect(utils.getByLabelText('1850 kcal consumed')).toBeTruthy();
  });
});
