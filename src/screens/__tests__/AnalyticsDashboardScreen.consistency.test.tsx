import { StyleSheet, useColorScheme } from 'react-native';
import { render, screen } from '@testing-library/react-native';

jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (callback: () => void | (() => void)) => {
    const { useEffect } = require('react');
    useEffect(callback, []);
  },
}));

jest.mock('../../db/database', () => ({
  getGymTrackingMode: jest.fn().mockResolvedValue('attendance'),
  toISODate: jest.fn(() => '2026-12-29'),
  getDailyLogsBetween: jest.fn(),
  getWeightHistory: jest.fn().mockResolvedValue([]),
  getStartDate: jest.fn().mockResolvedValue('2026-01-01'),
  getConsumedMacrosByDay: jest.fn().mockResolvedValue([]),
  getMealAdherence: jest.fn().mockResolvedValue({ planned: 0, consumed: 0, adherenceRatio: 0 }),
  getMostEatenRecipes: jest.fn().mockResolvedValue([]),
  getAverageConsumedMacros: jest
    .fn()
    .mockResolvedValue({ calories: 0, protein: 0, carbs: 0, fat: 0, sampleSize: 0 }),
  getMostCookedRecipes: jest.fn().mockResolvedValue([]),
  getNutritionGoals: jest.fn().mockResolvedValue({ calories: 1800, protein: 150 }),
  getWaterHistory: jest.fn().mockResolvedValue([]),
  getBodyMeasurements: jest.fn().mockResolvedValue([]),
  getHydrationGoal: jest.fn().mockResolvedValue(2000),
  getInventorySnapshot: jest.fn().mockResolvedValue({ recipesInStock: 0, totalPortions: 0, items: [] }),
  getLoggedExercises: jest.fn().mockResolvedValue([]),
  getUserProfile: jest.fn().mockResolvedValue({
    heightCm: null,
    age: null,
    sex: null,
    activityLevel: null,
    goalType: null,
  }),
  getAdaptiveTdeeAppliedOn: jest.fn().mockResolvedValue(null),
}));

import AnalyticsDashboardScreen from '../AnalyticsDashboardScreen';
import { getDailyLogsBetween, type DailyLogEntry } from '../../db/database';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { DarkColors, LightColors } from '../../theme/tokens';

function log(date: string, hammer_completed: boolean, walk_completed: boolean): DailyLogEntry {
  return { date, hammer_completed, walk_completed, fasting_completed: false } as DailyLogEntry;
}

const fills = (state: string) =>
  screen.queryAllByTestId(`consistency-dot-${state}`).map((dot) => StyleSheet.flatten(dot.props.style).backgroundColor);

beforeEach(() => {
  jest.mocked(getDailyLogsBetween).mockResolvedValue([
    log('2026-12-01', true, false),
    log('2026-12-10', true, false),
    log('2026-12-11', false, true),
    log('2026-12-12', true, true),
    log('2026-12-13', false, false),
  ]);
});

afterEach(() => {
  jest.mocked(useColorScheme).mockReset();
});

it.each([
  ['light', LightColors],
  ['dark', DarkColors],
] as const)('fills a visible dot for each of the last 30 days in %s', async (scheme, colors) => {
  jest.mocked(useColorScheme).mockReturnValue(scheme);
  render(<AnalyticsDashboardScreen />, { wrapper: ThemeProvider });
  await screen.findByText('Consistency');

  expect(fills('partial')).toEqual(Array(3).fill(colors.gold));
  expect(fills('complete')).toEqual([colors.sage]);
  expect(fills('missed')).toEqual(Array(26).fill(colors.badgeNone));
  expect(new Set([colors.surface, colors.gold, colors.sage, colors.badgeNone]).size).toBe(4);
});

it.each(['Current', 'Best'])('keeps the %s streak header on one line without a fixed width', async (label) => {
  render(<AnalyticsDashboardScreen />);

  const { props } = await screen.findByText(label);
  expect(props.numberOfLines).toBe(1);
  expect(StyleSheet.flatten(props.style).width).toBeUndefined();
});
