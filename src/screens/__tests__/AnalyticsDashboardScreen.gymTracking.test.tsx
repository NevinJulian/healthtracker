import React from 'react';
import { act, render } from '@testing-library/react-native';

let latestFocusEffect: (() => void | (() => void)) | null = null;

jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (cb: () => void | (() => void)) => {
    latestFocusEffect = cb;
  },
}));

jest.mock('../../db/database', () => ({
  getGymTrackingMode: jest.fn(),
  toISODate: jest.fn(() => '2024-06-15'),
  getRollingWindow: jest.fn().mockResolvedValue([]),
  getDailyLogsBetween: jest.fn().mockResolvedValue([]),
  getWeightHistory: jest.fn().mockResolvedValue([]),
  getStartDate: jest.fn().mockResolvedValue('2020-01-01'),
  getConsumedMacrosByDay: jest.fn().mockResolvedValue([]),
  getMealAdherence: jest
    .fn()
    .mockResolvedValue({ planned: 0, consumed: 0, adherenceRatio: 0 }),
  getMostEatenRecipes: jest.fn().mockResolvedValue([]),
  getAverageConsumedMacros: jest
    .fn()
    .mockResolvedValue({ calories: 0, protein: 0, carbs: 0, fat: 0, sampleSize: 0 }),
  getMostCookedRecipes: jest.fn().mockResolvedValue([]),
  getNutritionGoals: jest.fn().mockResolvedValue({ calories: 1800, protein: 150 }),
  getWaterHistory: jest.fn().mockResolvedValue([]),
  getBodyMeasurements: jest.fn().mockResolvedValue([]),
  getHydrationGoal: jest.fn().mockResolvedValue(2000),
  getWorkoutHistory: jest.fn().mockResolvedValue([]),
  getInventorySnapshot: jest
    .fn()
    .mockResolvedValue({ recipesInStock: 0, totalPortions: 0, items: [] }),
  getLoggedExercises: jest.fn().mockResolvedValue(['bench']),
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
import { getGymTrackingMode, getNutritionGoals } from '../../db/database';

const flush = () =>
  act(async () => {
    await new Promise((resolve) => setImmediate(resolve));
  });

async function triggerFocus() {
  await act(async () => {
    latestFocusEffect!();
  });
  await flush();
}

function setMode(mode: 'full' | 'attendance') {
  jest.mocked(getGymTrackingMode).mockResolvedValue(mode);
}

const LIFT_TITLES = ['Strength progression', 'Strength / Lifts'];
const KEPT_TITLES = ['Streaks', '7-Day Rolling Stats', '30-Day Rolling Stats'];

describe('AnalyticsDashboardScreen gym tracking mode', () => {
  beforeEach(() => {
    latestFocusEffect = null;
    setMode('full');
  });

  it('shows the lifting cards in full mode', async () => {
    const view = render(<AnalyticsDashboardScreen />);
    await triggerFocus();
    for (const title of [...LIFT_TITLES, ...KEPT_TITLES]) expect(view.getByText(title)).toBeTruthy();
  });

  it('hides the lifting cards but keeps the rest in attendance mode', async () => {
    setMode('attendance');
    const view = render(<AnalyticsDashboardScreen />);
    await triggerFocus();
    for (const title of LIFT_TITLES) expect(view.queryByText(title)).toBeNull();
    for (const title of KEPT_TITLES) expect(view.getByText(title)).toBeTruthy();
  });

  it('applies a mode change on the next focus without remounting', async () => {
    const view = render(<AnalyticsDashboardScreen />);
    await triggerFocus();
    expect(view.getByText('Strength / Lifts')).toBeTruthy();

    setMode('attendance');
    await triggerFocus();
    expect(view.queryByText('Strength / Lifts')).toBeNull();
    expect(view.queryByText('Strength progression')).toBeNull();

    setMode('full');
    await triggerFocus();
    expect(view.getByText('Strength / Lifts')).toBeTruthy();
    expect(view.getByText('Strength progression')).toBeTruthy();
  });

  it.each(['attendance', 'full'] as const)(
    'with %s mode, shows the lifting cards only when the mode is full, even while the load is pending',
    async (mode) => {
      setMode(mode);
      let release!: () => void;
      jest.mocked(getNutritionGoals).mockReturnValueOnce(
        new Promise((resolve) => {
          release = () => resolve({ calories: 1800, protein: 150 } as never);
        })
      );
      const view = render(<AnalyticsDashboardScreen />);
      await triggerFocus();
      const expected = mode === 'full';
      const present = () => LIFT_TITLES.map((t) => view.queryByText(t) !== null);
      if (!expected) expect(present()).toEqual([false, false]);

      await act(async () => {
        release();
      });
      await flush();
      expect(present()).toEqual([expected, expected]);
    }
  );
});
