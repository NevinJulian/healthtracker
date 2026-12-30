import { fireEvent, render, screen } from '@testing-library/react-native';

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: jest.fn() }),
  useFocusEffect: (callback: () => void | (() => void)) => {
    const R = require('react');
    R.useEffect(() => callback(), [callback]);
  },
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 24, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('../../db/database', () => ({
  getCookingTasks: jest.fn(),
  finishCooking: jest.fn(),
  deleteCookingTask: jest.fn(),
  resetCookEmptyNotified: jest.fn(),
}));

import CookingTasksScreen from '../CookingTasksScreen';
import { getCookingTasks, type CookingTaskWithRecipe } from '../../db/database';

function makeTask(servings: number, recipe: Record<string, unknown>): CookingTaskWithRecipe {
  return {
    id: 1,
    servings_to_cook: servings,
    recipe: { title: 'Lentil soup', category: 'dinner', instructions: 'Boil', ...recipe },
  } as unknown as CookingTaskWithRecipe;
}

const plural = makeTask(2, {
  prepTimeMinutes: 20,
  calories: 400,
  protein: 30,
  carbs: 50,
  fat: 10,
  ingredients: [{}, {}],
});

const ones = makeTask(1, {
  prepTimeMinutes: 1,
  calories: 1,
  protein: 1,
  carbs: 1,
  fat: 1,
  ingredients: [{}],
});

it('shows the queue counts and leaves the title to the navigation header', async () => {
  jest.mocked(getCookingTasks).mockResolvedValue([plural]);
  render(<CookingTasksScreen />);

  expect(await screen.findByText('1 meal · 2 servings queued')).toBeTruthy();
  expect(screen.queryByText('Cooking Queue')).toBeNull();
});

it.each([
  {
    task: plural,
    servings: '2 servings to cook',
    shared: [
      '20 minutes preparation',
      '400 kcal per serving',
      '30 grams protein per serving',
      '50 grams carbs per serving',
      '10 grams fat per serving',
    ],
    ingredients: '2 ingredients',
  },
  {
    task: ones,
    servings: '1 serving to cook',
    shared: [
      '1 minute preparation',
      '1 kcal per serving',
      '1 gram protein per serving',
      '1 gram carbs per serving',
      '1 gram fat per serving',
    ],
    ingredients: '1 ingredient',
  },
])('labels the card and instructions pills ($servings)', async ({ task, servings, shared, ingredients }) => {
  jest.mocked(getCookingTasks).mockResolvedValue([task]);
  render(<CookingTasksScreen />);
  const title = await screen.findByText('Lentil soup');

  for (const label of ['Category dinner', servings, ...shared]) {
    expect(screen.getByLabelText(label)).toBeTruthy();
  }

  fireEvent.press(title);
  // The card stays mounted behind the modal and carries the same labels.
  for (const label of shared) {
    expect(screen.getAllByLabelText(label)).toHaveLength(2);
  }
  expect(screen.getByLabelText(ingredients)).toBeTruthy();
});
