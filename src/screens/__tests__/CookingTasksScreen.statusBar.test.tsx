import React from 'react';
import { Modal, StatusBar } from 'react-native';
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

const task = {
  id: 1,
  servings_to_cook: 2,
  recipe: {
    title: 'Lentil soup',
    instructions: 'Boil the lentils',
    ingredients: [],
    prepTimeMinutes: 20,
    calories: 400,
    protein: 20,
    carbs: 50,
    fat: 10,
  },
} as unknown as CookingTaskWithRecipe;

it('uses light status bar icons only while the instructions are open', async () => {
  jest.mocked(getCookingTasks).mockResolvedValue([task]);
  render(<CookingTasksScreen />);
  const title = await screen.findByText('Lentil soup');
  expect(screen.UNSAFE_queryByType(StatusBar)).toBeNull();

  fireEvent.press(title);
  expect(screen.UNSAFE_getByType(StatusBar).props.barStyle).toBe('light-content');

  fireEvent.press(screen.getByLabelText('Go back'));
  expect(screen.UNSAFE_queryByType(StatusBar)).toBeNull();
});

it('draws the instructions window behind the status bar', async () => {
  jest.mocked(getCookingTasks).mockResolvedValue([task]);
  render(<CookingTasksScreen />);

  fireEvent.press(await screen.findByText('Lentil soup'));
  expect(screen.UNSAFE_getByType(Modal).props.statusBarTranslucent).toBe(true);
});
