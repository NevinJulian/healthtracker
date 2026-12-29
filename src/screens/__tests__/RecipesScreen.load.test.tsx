import { StyleSheet, useColorScheme } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

let mockFocusCallback: (() => void | (() => void)) | null = null;
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: jest.fn() }),
  useFocusEffect: (callback: () => void | (() => void)) => {
    const R = require('react');
    R.useEffect(() => {
      mockFocusCallback = callback;
      return callback();
    }, [callback]);
  },
}));

jest.mock('../../db/database', () => ({
  getRecipes: jest.fn(),
}));

import RecipesScreen from '../RecipesScreen';
import { getRecipes, type Recipe } from '../../db/database';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { DarkColors } from '../../theme/tokens';

const mockGetRecipes = jest.mocked(getRecipes);

function recipe(id: string, title: string): Recipe {
  return {
    id,
    title,
    category: 'Quick Cook',
    calories: 400,
    protein: 30,
    carbs: 40,
    fat: 10,
    prepTimeMinutes: 20,
    defaultServings: 2,
    ingredients: [],
    instructions: '',
    freezerTips: '',
  };
}

const A = recipe('a', 'Alpha stew');
const B = recipe('b', 'Beta bowl');

function defer<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  jest.resetAllMocks();
  mockFocusCallback = null;
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

async function refocus() {
  await act(async () => {
    mockFocusCallback?.();
  });
}

describe('RecipesScreen loading', () => {
  it('shows the count and the actions, and leaves the title to the navigation header', async () => {
    mockGetRecipes.mockResolvedValue([A, B]);
    render(<RecipesScreen />);

    expect(await screen.findByText('2 recipes')).toBeTruthy();
    expect(screen.getByLabelText('Import recipe from URL')).toBeTruthy();
    expect(screen.getByLabelText('Create new recipe')).toBeTruthy();
    expect(screen.queryByText('Recipe Library')).toBeNull();
  });

  it('lists a recipe added while the screen was away', async () => {
    mockGetRecipes.mockResolvedValue([A]);
    render(<RecipesScreen />);
    await screen.findByText('Alpha stew');

    mockGetRecipes.mockResolvedValue([A, B]);
    await refocus();

    expect(screen.getByText('Beta bowl')).toBeTruthy();
  });

  it('drops a recipe deleted while the screen was away', async () => {
    mockGetRecipes.mockResolvedValue([A, B]);
    render(<RecipesScreen />);
    await screen.findByText('Beta bowl');

    mockGetRecipes.mockResolvedValue([A]);
    await refocus();

    expect(screen.queryByText('Beta bowl')).toBeNull();
    expect(screen.getByText('Alpha stew')).toBeTruthy();
  });

  it('loads the chosen category', async () => {
    mockGetRecipes.mockImplementation(async (c) => (c === 'Quick Cook' ? [B] : [A]));
    render(<RecipesScreen />);
    await screen.findByText('Alpha stew');

    await act(async () => {
      fireEvent.press(screen.getByLabelText('Filter by Quick Cook'));
    });

    expect(mockGetRecipes).toHaveBeenCalledWith('Quick Cook');
    expect(screen.getByText('Beta bowl')).toBeTruthy();
    expect(screen.queryByText('Alpha stew')).toBeNull();
  });

  it('shows an error screen when the first load fails and recovers on Retry', async () => {
    mockGetRecipes.mockRejectedValue(new Error('boom'));
    render(<RecipesScreen />);
    await screen.findByText("Couldn't load your recipes");
    expect(screen.queryByText('No recipes found.')).toBeNull();

    mockGetRecipes.mockResolvedValue([A]);
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Retry'));
    });

    expect(screen.getByText('Alpha stew')).toBeTruthy();
    expect(screen.queryByText("Couldn't load your recipes")).toBeNull();
  });

  it('keeps the old list under a banner when a refresh fails, and Retry clears it', async () => {
    mockGetRecipes.mockResolvedValue([A]);
    render(<RecipesScreen />);
    await screen.findByText('Alpha stew');

    mockGetRecipes.mockRejectedValue(new Error('boom'));
    await refocus();

    expect(screen.getByText("Couldn't refresh. Showing the last loaded data.")).toBeTruthy();
    expect(screen.getByText('Alpha stew')).toBeTruthy();

    mockGetRecipes.mockResolvedValue([A, B]);
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Retry'));
    });

    expect(screen.queryByText("Couldn't refresh. Showing the last loaded data.")).toBeNull();
    expect(screen.getByText('Beta bowl')).toBeTruthy();
  });

  it('shows the error screen, not the old list, when a newly chosen category fails', async () => {
    mockGetRecipes.mockResolvedValue([A]);
    render(<RecipesScreen />);
    await screen.findByText('Alpha stew');

    mockGetRecipes.mockRejectedValue(new Error('boom'));
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Filter by Quick Cook'));
    });

    expect(screen.getByText("Couldn't load your recipes")).toBeTruthy();
    expect(screen.queryByText('Alpha stew')).toBeNull();
    expect(screen.getByText('0 recipes')).toBeTruthy();

    const retry = defer<Recipe[]>();
    mockGetRecipes.mockReturnValue(retry.promise);
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Retry'));
    });
    expect(screen.queryByText('Alpha stew')).toBeNull();
    await act(async () => {
      retry.resolve([B]);
    });

    expect(mockGetRecipes).toHaveBeenLastCalledWith('Quick Cook');
    expect(screen.getByText('Beta bowl')).toBeTruthy();
    expect(screen.queryByText("Couldn't load your recipes")).toBeNull();
  });

  it('ignores a slow response for a category the user already left', async () => {
    const slow = defer<Recipe[]>();
    mockGetRecipes.mockImplementation((c) => (c === 'All' ? slow.promise : Promise.resolve([B])));
    render(<RecipesScreen />);

    await act(async () => {
      fireEvent.press(screen.getByLabelText('Filter by Quick Cook'));
    });
    expect(screen.getByText('Beta bowl')).toBeTruthy();

    await act(async () => {
      slow.resolve([A]);
    });

    expect(screen.getByText('Beta bowl')).toBeTruthy();
    expect(screen.queryByText('Alpha stew')).toBeNull();
  });
});

describe('dark mode', () => {
  beforeEach(() => {
    jest.mocked(useColorScheme).mockReturnValue('dark');
  });

  afterEach(() => {
    jest.mocked(useColorScheme).mockReset();
  });

  it('colours the empty text from the dark palette', async () => {
    mockGetRecipes.mockResolvedValue([]);
    render(<RecipesScreen />, { wrapper: ThemeProvider });

    expect(StyleSheet.flatten((await screen.findByText('No recipes found.')).props.style).color).toBe(DarkColors.textMuted);
  });
});
