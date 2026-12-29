import { Alert } from 'react-native';
import { render, fireEvent, act } from '@testing-library/react-native';

// ─── Mocks ──────────────────────────────────────────────────────────────────
//
// Drives several focus/blur cycles through the load-on-focus effect (spinner
// gating, parallel queries, overlapping loads). The latest `useFocusEffect`
// callback and its cleanup are captured in module variables so tests can
// re-invoke them. babel-plugin-jest-hoist hoists the jest.mock factory above the
// imports, so variables it references must be prefixed "mock".
let mockFocusCallback: (() => void | (() => void)) | null = null;
let mockFocusCleanup: (() => void) | null = null;

jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (callback: () => void | (() => void)) => {
    mockFocusCallback = callback;
  },
}));

jest.mock('../../db/database', () => ({
  getMealInventory: jest.fn(() => Promise.resolve([])),
  getWeeklyMealPlan: jest.fn(() => Promise.resolve([])),
  getFoodLogTotalsByDate: jest.fn(() => Promise.resolve({})),
  listOpenCookedDishes: jest.fn(() => Promise.resolve([])),
  logCookedMeal: jest.fn(() => Promise.resolve(undefined)),
  assignMealToPlan: jest.fn(() => Promise.resolve(undefined)),
  toggleMealConsumed: jest.fn(() => Promise.resolve(undefined)),
  getRecipes: jest.fn(() => Promise.resolve([])),
  getRecipesIncludingArchived: jest.fn(() => Promise.resolve([])),
  getOftenCookedRecipes: jest.fn(() => Promise.resolve([])),
  toISODate: jest.fn(() => '2026-09-19'),
  resetCookEmptyNotified: jest.fn(() => Promise.resolve(undefined)),
}));

jest.mock('../../services/notifications', () => ({
  checkAndNotifyEmptyInventory: jest.fn(() => Promise.resolve(undefined)),
}));

import MealPrepScreen from '../MealPrepScreen';
import {
  getMealInventory,
  getWeeklyMealPlan,
  getRecipes,
  MealInventoryWithRecipe,
  WeeklyMealPlanItem,
  Recipe,
} from '../../db/database';

const mockGetMealInventory = jest.mocked(getMealInventory);
const mockGetWeeklyMealPlan = jest.mocked(getWeeklyMealPlan);
const mockGetRecipes = jest.mocked(getRecipes);

/** A promise plus its externally-callable resolve, for controlling exactly
 *  when a mocked DB call settles (needed to build overlapping loads). */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function makeInventoryItem(overrides: Partial<{ id: number; title: string }> = {}): MealInventoryWithRecipe {
  const id = overrides.id ?? 1;
  const title = overrides.title ?? `Item ${id}`;
  return {
    id,
    recipe_id: `r${id}`,
    portions_available: 2,
    date_cooked: '2026-09-18',
    recipe: {
      id: `r${id}`,
      title,
      category: 'lunch',
      calories: 400,
      protein: 30,
      carbs: 40,
      fat: 10,
      prepTimeMinutes: 15,
      defaultServings: 2,
      ingredients: [],
      instructions: '',
      freezerTips: '',
    } as Recipe,
  };
}

/** Flush pending microtasks (the mocked DB promises resolving). */
async function flushMicrotasks() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

/** Simulates react-navigation focusing the screen: invokes the latest
 *  captured `useFocusEffect` callback and captures whatever cleanup it
 *  returns, for a later `triggerBlur()`. Does NOT run any outgoing
 *  cleanup first — that is `triggerBlur()`'s job, kept separate so tests
 *  can trigger two overlapping loads (no blur in between) as well as a
 *  genuine blur-then-refocus cycle. */
async function triggerFocus() {
  await act(async () => {
    const cleanup = mockFocusCallback?.();
    mockFocusCleanup = typeof cleanup === 'function' ? cleanup : null;
  });
  await flushMicrotasks();
}

/** Simulates blur: runs the focus effect's cleanup, which bumps runIdRef. */
async function triggerBlur() {
  await act(async () => {
    mockFocusCleanup?.();
  });
}

describe('MealPrepScreen focus/load behaviour (#329)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockFocusCallback = null;
    mockFocusCleanup = null;
    mockGetMealInventory.mockResolvedValue([]);
    mockGetWeeklyMealPlan.mockResolvedValue([]);
    mockGetRecipes.mockResolvedValue([]);
  });

  // The very first load still shows the spinner.
  it('shows the loading state on the very first load', async () => {
    const invD = deferred<MealInventoryWithRecipe[]>();
    mockGetMealInventory.mockReturnValue(invD.promise);

    const { getByText, queryByText } = render(<MealPrepScreen />);
    await act(async () => {
      mockFocusCallback?.();
    });

    expect(getByText('Loading meals…')).toBeTruthy();

    await act(async () => {
      invD.resolve([]);
    });
    await flushMicrotasks();

    expect(queryByText('Loading meals…')).toBeNull();
  });

  // A focus-triggered reload must not blank content back to "Loading meals…".
  it('does not show the loading state again on a re-focus while content is already displayed', async () => {
    const { queryByText } = render(<MealPrepScreen />);
    await triggerFocus();

    // Leave a second, focus-triggered load in flight.
    const invD = deferred<MealInventoryWithRecipe[]>();
    mockGetMealInventory.mockReturnValue(invD.promise);

    await act(async () => {
      mockFocusCallback?.();
    });

    expect(queryByText('Loading meals…')).toBeNull();

    // Clean up the still-pending promise so it doesn't leak into another test.
    await act(async () => {
      invD.resolve([]);
    });
    await flushMicrotasks();
  });

  // Sequential awaits would have issued only the first call by now.
  it('issues all three meal-prep queries before any of them resolves', async () => {
    const invD = deferred<MealInventoryWithRecipe[]>();
    const planD = deferred<WeeklyMealPlanItem[]>();
    const recipesD = deferred<Recipe[]>();
    mockGetMealInventory.mockReturnValue(invD.promise);
    mockGetWeeklyMealPlan.mockReturnValue(planD.promise);
    mockGetRecipes.mockReturnValue(recipesD.promise);

    render(<MealPrepScreen />);
    await act(async () => {
      mockFocusCallback?.();
    });

    expect(mockGetMealInventory).toHaveBeenCalledTimes(1);
    expect(mockGetWeeklyMealPlan).toHaveBeenCalledTimes(1);
    expect(mockGetRecipes).toHaveBeenCalledTimes(1);

    // Clean up the still-pending promises.
    await act(async () => {
      invD.resolve([]);
      planD.resolve([]);
      recipesD.resolve([]);
    });
    await flushMicrotasks();
  });

  // Without a run-currency guard the stale load, resolving last, would win.
  it('applies only the later-issued load\'s data when the earlier one resolves last', async () => {
    const utils = render(<MealPrepScreen />);

    const olderD = deferred<MealInventoryWithRecipe[]>();
    const newerD = deferred<MealInventoryWithRecipe[]>();
    mockGetMealInventory
      .mockReturnValueOnce(olderD.promise)
      .mockReturnValueOnce(newerD.promise);

    // First (older) load starts and is left in flight...
    await act(async () => {
      mockFocusCallback?.();
    });
    // ...then a second (later-issued) load starts before the first resolves.
    await act(async () => {
      mockFocusCallback?.();
    });

    // The later-issued load resolves first...
    await act(async () => {
      newerD.resolve([makeInventoryItem({ id: 2, title: 'Newer Item' })]);
    });
    await flushMicrotasks();
    // ...and the older, earlier-issued one resolves after it.
    await act(async () => {
      olderD.resolve([makeInventoryItem({ id: 1, title: 'Older Item' })]);
    });
    await flushMicrotasks();

    fireEvent.press(utils.getByLabelText('My Inventory'));

    expect(utils.queryByText('Newer Item')).toBeTruthy();
    expect(utils.queryByText('Older Item')).toBeNull();
  });

  // Cleanup runs on blur, so its guard must not drop the load of the next focus.
  it('applies the new load\'s results after a blur and re-focus', async () => {
    mockGetMealInventory.mockResolvedValue([makeInventoryItem({ id: 1, title: 'First Item' })]);
    const utils = render(<MealPrepScreen />);
    await triggerFocus();

    await triggerBlur();

    mockGetMealInventory.mockResolvedValue([makeInventoryItem({ id: 2, title: 'Second Item' })]);
    await triggerFocus();

    fireEvent.press(utils.getByLabelText('My Inventory'));

    expect(utils.queryByText('Second Item')).toBeTruthy();
    expect(utils.queryByText('First Item')).toBeNull();
  });
});

describe('MealPrepScreen refresh failure banner', () => {
  let errorSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    mockFocusCallback = null;
    mockFocusCleanup = null;
    mockGetMealInventory.mockResolvedValue([makeInventoryItem({ id: 1, title: 'Kept Item' })]);
    mockGetWeeklyMealPlan.mockResolvedValue([]);
    mockGetRecipes.mockResolvedValue([]);
  });

  afterEach(() => {
    errorSpy.mockRestore();
  });

  it('keeps the loaded rows and shows a banner when a later load rejects, then clears it on success', async () => {
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const utils = render(<MealPrepScreen />);
    await triggerFocus();
    fireEvent.press(utils.getByLabelText('My Inventory'));
    expect(utils.queryByText('Kept Item')).toBeTruthy();
    expect(utils.queryByText("Couldn't refresh. Showing the last loaded data.")).toBeNull();

    mockGetMealInventory.mockRejectedValue(new Error('db down'));
    await triggerFocus();

    expect(utils.queryByText('Kept Item')).toBeTruthy();
    expect(utils.getByText("Couldn't refresh. Showing the last loaded data.")).toBeTruthy();
    expect(utils.queryByText("Couldn't load your meals")).toBeNull();
    expect(alertSpy).not.toHaveBeenCalled();

    mockGetMealInventory.mockResolvedValue([makeInventoryItem({ id: 1, title: 'Kept Item' })]);
    await act(async () => {
      fireEvent.press(utils.getByLabelText('Retry'));
    });
    await flushMicrotasks();

    expect(utils.queryByText("Couldn't refresh. Showing the last loaded data.")).toBeNull();
    alertSpy.mockRestore();
  });

  it('sets no error when a blurred load rejects', async () => {
    const utils = render(<MealPrepScreen />);
    await triggerFocus();

    let rejectLoad!: (err: Error) => void;
    mockGetMealInventory.mockReturnValue(
      new Promise<MealInventoryWithRecipe[]>((_, reject) => {
        rejectLoad = reject;
      })
    );
    await act(async () => {
      const cleanup = mockFocusCallback?.();
      mockFocusCleanup = typeof cleanup === 'function' ? cleanup : null;
    });
    await triggerBlur();
    await act(async () => {
      rejectLoad(new Error('late'));
    });
    await flushMicrotasks();

    expect(utils.queryByText("Couldn't refresh. Showing the last loaded data.")).toBeNull();
    expect(utils.queryByText("Couldn't load your meals")).toBeNull();
  });
});
