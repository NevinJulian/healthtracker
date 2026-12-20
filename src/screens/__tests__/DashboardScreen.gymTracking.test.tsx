import React from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';

const mockFocus: { callback: (() => void | (() => void)) | null } = { callback: null };

jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (callback: () => void | (() => void)) => {
    const { useEffect } = require('react');
    mockFocus.callback = callback;
    useEffect(callback, []);
  },
}));

const HIDDEN = { includeHiddenElements: true };

const mockToday = '2026-09-19';

const mockEntry = {
  date: mockToday,
  walking_task: 'Walk 30 min',
  hammer_task: 'Upper body @ Baseline + 2kg',
  walk_completed: false,
  hammer_completed: false,
  fasting_completed: false,
  is_rest_day: true,
  is_meal_prep_day: false,
  exercises: [
    { id: 'e1', name: 'Bench Press', sets: '3', reps: '8', videoUrl: '', completed: false },
  ],
  body_weight: null,
  additional_workouts: [],
};

jest.mock('../../db/database', () => ({
  getGymTrackingMode: jest.fn(),
  getLogByDate: jest.fn(),
  upsertLogField: jest.fn().mockResolvedValue(undefined),
  upsertExerciseCompleted: jest.fn().mockResolvedValue(undefined),
  upsertBodyWeight: jest.fn().mockResolvedValue(undefined),
  addAdditionalWorkout: jest.fn().mockResolvedValue(undefined),
  toggleAdditionalWorkout: jest.fn().mockResolvedValue(undefined),
  syncRollingSchedule: jest.fn().mockResolvedValue(undefined),
  toISODate: jest.fn(() => '2026-09-19'),
  getTodaysMealsWithRecipe: jest.fn().mockResolvedValue([]),
  getFoodLogForDate: jest.fn(() => Promise.resolve([])),
  addFoodLogEntry: jest.fn(() => Promise.resolve(1)),
  updateFoodLogEntry: jest.fn(() => Promise.resolve(undefined)),
  deleteFoodLogEntry: jest.fn(() => Promise.resolve(undefined)),
  toggleMealConsumed: jest.fn().mockResolvedValue(undefined),
  getWaterForDay: jest.fn().mockResolvedValue(0),
  addWater: jest.fn().mockResolvedValue(undefined),
  getHydrationGoal: jest.fn().mockResolvedValue(2000),
  logBodyMeasurement: jest.fn().mockResolvedValue(undefined),
  getLatestMeasurements: jest.fn().mockResolvedValue(null),
  logWorkoutSet: jest.fn().mockResolvedValue(undefined),
  getWorkoutSetsForDay: jest.fn(),
  getLastSetForExercise: jest.fn(() => Promise.resolve(null)),
  deleteWorkoutSet: jest.fn().mockResolvedValue(undefined),
}));

import DashboardScreen from '../DashboardScreen';
import {
  getGymTrackingMode,
  getLogByDate,
  getWorkoutSetsForDay,
  upsertLogField,
} from '../../db/database';

async function flush() {
  await act(async () => {
    await new Promise((resolve) => setImmediate(resolve));
  });
}

function setMode(mode: 'full' | 'attendance') {
  jest.mocked(getGymTrackingMode).mockResolvedValue(mode);
}

beforeEach(() => {
  jest.clearAllMocks();
  setMode('full');
  jest.mocked(getLogByDate).mockResolvedValue({ ...mockEntry });
  jest.mocked(getWorkoutSetsForDay).mockResolvedValue([
    {
      id: 1,
      date: mockToday,
      exercise: 'Bench Press',
      set_index: 0,
      reps: 8,
      weight_kg: 60,
      set_type: null,
      created_at: '',
    },
  ]);
});

describe('DashboardScreen gym tracking mode', () => {
  it('shows every gym element in full mode', async () => {
    const view = render(<DashboardScreen />);
    await flush();
    expect(view.getByText('HAMMER MULTI-GYM')).toBeTruthy();
    expect(view.getByText('Upper body @ Baseline + 2kg')).toBeTruthy();
    expect(view.getByText('0/1', HIDDEN)).toBeTruthy();
    expect(view.getByText('1 logged', HIDDEN)).toBeTruthy();
    expect(view.getByText('Bench Press')).toBeTruthy();
    expect(view.getByLabelText('Mark Bench Press complete')).toBeTruthy();
    expect(view.getByLabelText('Log sets for Bench Press')).toBeTruthy();
    expect(view.getByText('Rest / Recovery Day — lighter weights, focus on form')).toBeTruthy();
    expect(view.getByLabelText('Mark full gym session complete')).toBeTruthy();
    expect(view.queryByLabelText('Went to the gym')).toBeNull();
  });

  it('shows only the attendance tick in attendance mode', async () => {
    setMode('attendance');
    const view = render(<DashboardScreen />);
    await flush();
    expect(view.getByText('HAMMER MULTI-GYM')).toBeTruthy();
    expect(view.getByLabelText('Went to the gym')).toBeTruthy();
    expect(view.getByText('0 / 3 tasks complete')).toBeTruthy();
    expect(view.getByText('+ Add Extra Workout', HIDDEN)).toBeTruthy();
    expect(view.queryByText('Upper body @ Baseline + 2kg')).toBeNull();
    expect(view.queryByText('0/1', HIDDEN)).toBeNull();
    expect(view.queryByText('1 logged', HIDDEN)).toBeNull();
    expect(view.queryByText('Bench Press')).toBeNull();
    expect(view.queryByLabelText('Mark Bench Press complete')).toBeNull();
    expect(view.queryByLabelText('Log sets for Bench Press')).toBeNull();
    expect(view.queryByText('Rest / Recovery Day — lighter weights, focus on form')).toBeNull();
    expect(view.queryByLabelText('Mark full gym session complete')).toBeNull();
  });

  it('hides the unreadable exercises notice in attendance mode', async () => {
    jest.mocked(getLogByDate).mockResolvedValue({ ...mockEntry, exercises: [], unreadable: ['exercises'] });
    setMode('attendance');
    const view = render(<DashboardScreen />);
    await flush();
    expect(view.queryByText("This day's data can't be read")).toBeNull();
    expect(view.queryByLabelText("Reset this day's exercises")).toBeNull();
  });

  it('writes hammer_completed on tick and untick in attendance mode', async () => {
    setMode('attendance');
    const view = render(<DashboardScreen />);
    await flush();
    await act(async () => {
      fireEvent.press(view.getByLabelText('Went to the gym'));
    });
    expect(upsertLogField).toHaveBeenLastCalledWith(mockToday, 'hammer_completed', true);
    expect(view.getByText('1 / 3 tasks complete')).toBeTruthy();
    await act(async () => {
      fireEvent.press(view.getByLabelText('Went to the gym'));
    });
    expect(upsertLogField).toHaveBeenLastCalledWith(mockToday, 'hammer_completed', false);
  });

  it('applies a mode change on the next focus without remounting', async () => {
    const view = render(<DashboardScreen />);
    await flush();
    expect(view.getByLabelText('Log sets for Bench Press')).toBeTruthy();
    const loadsBefore = jest.mocked(getLogByDate).mock.calls.length;

    setMode('attendance');
    await act(async () => {
      mockFocus.callback?.();
    });
    await flush();
    expect(jest.mocked(getLogByDate).mock.calls.length).toBeGreaterThan(loadsBefore);
    expect(view.queryByLabelText('Log sets for Bench Press')).toBeNull();
    expect(view.getByLabelText('Went to the gym')).toBeTruthy();

    setMode('full');
    await act(async () => {
      mockFocus.callback?.();
    });
    await flush();
    expect(view.getByLabelText('Log sets for Bench Press')).toBeTruthy();
    expect(view.queryByLabelText('Went to the gym')).toBeNull();
  });

  it('hides the no individual exercises hint in attendance mode only', async () => {
    jest.mocked(getLogByDate).mockResolvedValue({ ...mockEntry, exercises: [] });
    const hint = /No individual exercises/;
    const full = render(<DashboardScreen />);
    await flush();
    expect(full.getByText(hint)).toBeTruthy();
    full.unmount();

    setMode('attendance');
    const attendance = render(<DashboardScreen />);
    await flush();
    expect(attendance.queryByText(hint)).toBeNull();
  });
});
