import React from 'react';
import { act, render } from '@testing-library/react-native';

let mockFocusCallback: (() => void | (() => void)) | null = null;

jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (callback: () => void | (() => void)) => {
    mockFocusCallback = callback;
  },
}));

jest.mock('../../services/notifications', () => ({
  requestWeeklyReviewPermissionIfNeeded: jest.fn(() => Promise.resolve()),
}));

jest.mock('../../db/database', () => ({
  getGymTrackingMode: jest.fn().mockResolvedValue('full'),
  getLogByDate: jest.fn(() => Promise.resolve(null)),
  upsertLogField: jest.fn(() => Promise.resolve(undefined)),
  upsertExerciseCompleted: jest.fn(() => Promise.resolve(undefined)),
  upsertBodyWeight: jest.fn(() => Promise.resolve(undefined)),
  addAdditionalWorkout: jest.fn(() => Promise.resolve(undefined)),
  toggleAdditionalWorkout: jest.fn(() => Promise.resolve(undefined)),
  syncRollingSchedule: jest.fn(() => Promise.resolve(undefined)),
  toISODate: jest.fn(() => '2026-09-19'),
  getTodaysMealsWithRecipe: jest.fn(() => Promise.resolve([])),
  getFoodLogForDate: jest.fn(() => Promise.resolve([])),
  addFoodLogEntry: jest.fn(() => Promise.resolve(1)),
  updateFoodLogEntry: jest.fn(() => Promise.resolve(undefined)),
  deleteFoodLogEntry: jest.fn(() => Promise.resolve(undefined)),
  toggleMealConsumed: jest.fn(() => Promise.resolve(undefined)),
  getWaterForDay: jest.fn(() => Promise.resolve(0)),
  addWater: jest.fn(() => Promise.resolve(undefined)),
  getHydrationGoal: jest.fn(() => Promise.resolve(2000)),
  logBodyMeasurement: jest.fn(() => Promise.resolve(undefined)),
  getLatestMeasurements: jest.fn(() => Promise.resolve(null)),
  logWorkoutSet: jest.fn(() => Promise.resolve(undefined)),
  getWorkoutSetsForDay: jest.fn(() => Promise.resolve([])),
  getLastSetForExercise: jest.fn(() => Promise.resolve(null)),
  deleteWorkoutSet: jest.fn(() => Promise.resolve(undefined)),
}));

import DashboardScreen from '../DashboardScreen';
import { getLogByDate } from '../../db/database';
import { requestWeeklyReviewPermissionIfNeeded } from '../../services/notifications';

const mockRequest = jest.mocked(requestWeeklyReviewPermissionIfNeeded);
const mockGetLogByDate = jest.mocked(getLogByDate);

async function focus() {
  await act(async () => {
    mockFocusCallback?.();
  });
  await act(async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  });
}

describe('DashboardScreen weekly review permission', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockFocusCallback = null;
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('asks once Today has loaded, and not again on the next focus', async () => {
    render(<DashboardScreen />);
    expect(mockRequest).not.toHaveBeenCalled();

    await focus();
    expect(mockRequest).toHaveBeenCalledTimes(1);

    await focus();
    expect(mockRequest).toHaveBeenCalledTimes(1);
  });

  it('does not ask while Today has failed to load', async () => {
    mockGetLogByDate.mockRejectedValueOnce(new Error('boom'));
    render(<DashboardScreen />);

    await focus();

    expect(mockRequest).not.toHaveBeenCalled();
  });
});
