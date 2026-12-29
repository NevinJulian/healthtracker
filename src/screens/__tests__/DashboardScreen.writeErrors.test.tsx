import React from 'react';
import { Alert, TextInput } from 'react-native';
import { render, fireEvent, act } from '@testing-library/react-native';

jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (callback: () => void | (() => void)) => {
    const { useEffect } = require('react');
    useEffect(callback, []);
  },
}));

const mockToday = '2026-09-19';

const mockEntry = {
  date: mockToday,
  walking_task: 'Walk 30 min',
  hammer_task: 'Upper body',
  walk_completed: false,
  hammer_completed: false,
  fasting_completed: false,
  is_rest_day: false,
  is_meal_prep_day: false,
  exercises: [
    { id: 'ex1', name: 'Squat', sets: '3', reps: '10', videoUrl: '', completed: false },
  ],
  body_weight: null,
  additional_workouts: [],
};

jest.mock('../../components/BioForceModal', () => {
  const { TouchableOpacity, Text } = require('react-native');
  return {
    __esModule: true,
    default: ({ onAddWorkout }: { onAddWorkout: (w: unknown) => void }) => (
      <TouchableOpacity
        accessibilityLabel="Stub add workout"
        onPress={() =>
          onAddWorkout({ id: 'a', name: 'Curls', muscle_group: 'Arms', sets: '3', reps: '10', completed: false })
        }
      >
        <Text>add</Text>
      </TouchableOpacity>
    ),
  };
});

jest.mock('../../db/database', () => ({
  CorruptJsonError: jest.requireActual('../../db/database').CorruptJsonError,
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
import {
  getLogByDate,
  getLatestMeasurements,
  logBodyMeasurement,
  logWorkoutSet,
  getWorkoutSetsForDay,
  deleteWorkoutSet,
  upsertLogField,
  upsertExerciseCompleted,
  addAdditionalWorkout,
  toggleAdditionalWorkout,
  getTodaysMealsWithRecipe,
  toggleMealConsumed,
  addWater,
  CorruptJsonError,
} from '../../db/database';

const mockGetLogByDate = jest.mocked(getLogByDate);
const mockGetLatestMeasurements = jest.mocked(getLatestMeasurements);
const mockLogBodyMeasurement = jest.mocked(logBodyMeasurement);
const mockLogWorkoutSet = jest.mocked(logWorkoutSet);

async function flushMicrotasks() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

const MEASUREMENTS_ALERT: [string, string] = [
  'Error',
  'Failed to save your measurements. Please try again.',
];

describe('DashboardScreen write failures', () => {
  let alertSpy: jest.SpyInstance;
  let errorSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    mockGetLogByDate.mockResolvedValue({ ...mockEntry });
    mockLogBodyMeasurement.mockResolvedValue(undefined);
    mockGetLatestMeasurements.mockResolvedValue(null);
    mockLogWorkoutSet.mockResolvedValue(undefined);
    alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    alertSpy.mockRestore();
    errorSpy.mockRestore();
  });

  describe('other writes', () => {
    const SAVE_ALERT: [string, string] = ['Error', 'Failed to save your change. Please try again.'];
    const meal = { id: 7, meal_type: 'lunch', is_consumed: false, recipe: { title: 'Soup', calories: 300, protein: 20 } };
    const extra = { id: 'b', name: 'Run', muscle_group: 'Legs', sets: '1', reps: '1', completed: false };
    const set = { id: 1, date: mockToday, exercise: 'Squat', set_index: 0, reps: 5, weight_kg: 60, set_type: null, created_at: '' };

    beforeEach(() => {
      mockGetLogByDate.mockResolvedValue({ ...mockEntry, additional_workouts: [extra] });
      jest.mocked(getTodaysMealsWithRecipe).mockResolvedValue([meal as never]);
      jest.mocked(getWorkoutSetsForDay).mockResolvedValue([set]);
    });

    type Utils = ReturnType<typeof render>;
    const checked = (utils: Utils, label: string) =>
      utils.getByLabelText(label).props.accessibilityState.checked;

    async function press(utils: Utils, label: string) {
      await act(async () => {
        fireEvent.press(utils.getByLabelText(label));
      });
      await flushMicrotasks();
    }

    it.each([
      ['walk', upsertLogField, ['Walk completed'], (u: Utils) => expect(checked(u, 'Walk completed')).toBe(false)],
      ['exercise', upsertExerciseCompleted, ['Mark Squat complete'], (u: Utils) => expect(checked(u, 'Mark Squat complete')).toBe(false)],
      ['added extra workout', addAdditionalWorkout, ['Stub add workout'], (u: Utils) => expect(u.queryByText('Curls')).toBeNull()],
      ['extra workout check', toggleAdditionalWorkout, ['Mark Run complete'], (u: Utils) => expect(checked(u, 'Mark Run complete')).toBe(false)],
      ['meal', toggleMealConsumed, ['Mark Soup consumed'], (u: Utils) => expect(checked(u, 'Mark Soup consumed')).toBe(false)],
      ['water', addWater, ['Add 250 ml'], (u: Utils) => expect(u.getByText('0 / 2000 ml today')).toBeTruthy()],
      ['set delete', deleteWorkoutSet, ['Log sets for Squat', 'Remove set 1'], (u: Utils) => expect(u.getByText('5 reps @ 60 kg')).toBeTruthy()],
    ] as const)('alerts once and shows the stored state when the %s write fails', async (_name, writer, labels, stored) => {
      jest.mocked(writer as typeof addWater).mockRejectedValueOnce(new Error('disk full'));
      const utils = render(<DashboardScreen />);
      await flushMicrotasks();

      for (const label of labels) await press(utils, label);

      expect(alertSpy.mock.calls).toEqual([SAVE_ALERT]);
      stored(utils);
    });

    it('says only the reset offer when the day is unreadable', async () => {
      jest.mocked(upsertExerciseCompleted).mockRejectedValueOnce(new CorruptJsonError('upsertExerciseCompleted', 'exercises', mockToday));
      const utils = render(<DashboardScreen />);
      await flushMicrotasks();

      await press(utils, 'Mark Squat complete');

      expect(alertSpy).toHaveBeenCalledTimes(1);
      expect(alertSpy.mock.calls[0][0]).toBe('Cannot save: unreadable data');
    });
  });

  describe('a failed reload after a good write', () => {
    const BANNER = "Couldn't refresh. Showing the last loaded data.";
    const set = { id: 1, date: mockToday, exercise: 'Squat', set_index: 0, reps: 5, weight_kg: 60, set_type: null, created_at: '' };

    async function renderDay() {
      jest.mocked(getWorkoutSetsForDay).mockResolvedValue([set]);
      const utils = render(<DashboardScreen />);
      await flushMicrotasks();
      return utils;
    }

    async function press(utils: ReturnType<typeof render>, label: string) {
      await act(async () => {
        fireEvent.press(utils.getByLabelText(label));
      });
      await flushMicrotasks();
    }

    function expectStaleBanner(utils: ReturnType<typeof render>) {
      expect(utils.getByText(BANNER)).toBeTruthy();
      expect(alertSpy).not.toHaveBeenCalled();
    }

    it('shows the banner after saved measurements', async () => {
      const utils = await renderDay();
      await press(utils, 'Log measurements');
      fireEvent.changeText(utils.getByTestId('measurement-waist-input'), '81');
      mockGetLatestMeasurements.mockRejectedValueOnce(new Error('read failed'));

      await press(utils, 'Save');

      expectStaleBanner(utils);
    });

    it.each([
      ['a logged set', 'Add set'],
      ['a deleted set', 'Remove set 1'],
    ])('shows the banner after %s', async (_name, label) => {
      const utils = await renderDay();
      await press(utils, 'Log sets for Squat');
      const [reps, weight] = utils.UNSAFE_getAllByType(TextInput).slice(-2);
      fireEvent.changeText(reps, '10');
      fireEvent.changeText(weight, '60');
      jest.mocked(getWorkoutSetsForDay).mockRejectedValueOnce(new Error('read failed'));

      await press(utils, label);

      expectStaleBanner(utils);
    });
  });

  describe('measurements modal', () => {
    async function openModal() {
      const utils = render(<DashboardScreen />);
      await flushMicrotasks();
      fireEvent.press(utils.getByLabelText('Log measurements'));
      return utils;
    }

    async function pressSave(utils: ReturnType<typeof render>) {
      await act(async () => {
        fireEvent.press(utils.getByLabelText('Save'));
      });
    }

    it('alerts, logs and keeps the modal open with the typed text when the write rejects', async () => {
      mockLogBodyMeasurement.mockRejectedValue(new Error('disk full'));
      const utils = await openModal();
      fireEvent.changeText(utils.getByTestId('measurement-waist-input'), '81');

      await pressSave(utils);

      expect(alertSpy).toHaveBeenCalledTimes(1);
      expect(alertSpy).toHaveBeenCalledWith(...MEASUREMENTS_ALERT);
      expect(errorSpy).toHaveBeenCalled();
      expect(utils.getByLabelText('Save')).toBeTruthy();
      expect(utils.getByTestId('measurement-waist-input').props.value).toBe('81');
    });

    it('keeps all five typed values when the write rejects', async () => {
      mockLogBodyMeasurement.mockRejectedValue(new Error('disk full'));
      const utils = await openModal();
      const typed = {
        'measurement-waist-input': '81',
        'measurement-chest-input': '95',
        'measurement-hips-input': '99',
        'measurement-thigh-input': '58',
        'measurement-arm-input': '32',
      };
      for (const [id, text] of Object.entries(typed)) {
        fireEvent.changeText(utils.getByTestId(id), text);
      }

      await pressSave(utils);

      for (const [id, text] of Object.entries(typed)) {
        expect(utils.getByTestId(id).props.value).toBe(text);
      }
    });

    it('closes without an alert when the write succeeds but the refresh rejects', async () => {
      mockGetLatestMeasurements.mockResolvedValueOnce(null);
      const utils = await openModal();
      fireEvent.changeText(utils.getByTestId('measurement-waist-input'), '81');
      mockGetLatestMeasurements.mockRejectedValueOnce(new Error('read failed'));

      await pressSave(utils);

      expect(mockLogBodyMeasurement).toHaveBeenCalledTimes(1);
      expect(alertSpy).not.toHaveBeenCalled();
      expect(utils.queryByLabelText('Save')).toBeNull();
    });

    it('ignores a second Save press while the first save is pending', async () => {
      let resolveWrite: () => void = () => {};
      mockLogBodyMeasurement.mockImplementation(
        () => new Promise<void>((resolve) => { resolveWrite = resolve; })
      );
      const utils = await openModal();
      fireEvent.changeText(utils.getByTestId('measurement-waist-input'), '81');

      await pressSave(utils);
      await pressSave(utils);
      expect(mockLogBodyMeasurement).toHaveBeenCalledTimes(1);

      await act(async () => { resolveWrite(); });
      expect(utils.queryByLabelText('Save')).toBeNull();
    });

    it('retries with the same values after a failure and closes when the retry succeeds', async () => {
      mockLogBodyMeasurement.mockRejectedValueOnce(new Error('disk full'));
      const utils = await openModal();
      fireEvent.changeText(utils.getByTestId('measurement-waist-input'), '81');

      await pressSave(utils);
      expect(utils.getByLabelText('Save')).toBeTruthy();

      await pressSave(utils);

      expect(mockLogBodyMeasurement).toHaveBeenCalledTimes(2);
      expect(mockLogBodyMeasurement.mock.calls[1]).toEqual(mockLogBodyMeasurement.mock.calls[0]);
      expect(alertSpy).toHaveBeenCalledTimes(1);
      expect(utils.queryByLabelText('Save')).toBeNull();
    });

    it('accepts a second Save in the same open modal after a write whose refresh rejected', async () => {
      const utils = await openModal();
      fireEvent.changeText(utils.getByTestId('measurement-waist-input'), '81');
      fireEvent.changeText(utils.getByTestId('measurement-chest-input'), '5');
      mockGetLatestMeasurements.mockRejectedValueOnce(new Error('read failed'));

      await pressSave(utils);

      expect(mockLogBodyMeasurement).toHaveBeenCalledTimes(1);
      expect(alertSpy).not.toHaveBeenCalled();
      expect(utils.getByLabelText('Save')).toBeTruthy();

      fireEvent.changeText(utils.getByTestId('measurement-chest-input'), '95');
      await pressSave(utils);

      expect(mockLogBodyMeasurement).toHaveBeenCalledTimes(2);
      expect(utils.queryByLabelText('Save')).toBeNull();
    });
  });

  describe('set logger', () => {
    async function openLogger() {
      const utils = render(<DashboardScreen />);
      await flushMicrotasks();
      fireEvent.press(utils.getByLabelText('Log sets for Squat'));
      const [reps, weight] = utils.UNSAFE_getAllByType(TextInput).slice(-2);
      fireEvent.changeText(reps, '10');
      fireEvent.changeText(weight, '60');
      await act(async () => {
        fireEvent.press(utils.getByLabelText('Add set'));
      });
      return utils;
    }

    function inputs(utils: ReturnType<typeof render>) {
      return utils.UNSAFE_getAllByType(TextInput).slice(-2);
    }

    it('alerts and keeps the typed reps and weight when the write rejects', async () => {
      mockLogWorkoutSet.mockRejectedValue(new Error('disk full'));

      const utils = await openLogger();

      expect(alertSpy).toHaveBeenCalledTimes(1);
      expect(alertSpy).toHaveBeenCalledWith('Error', 'Failed to save your set. Please try again.');
      const [reps, weight] = inputs(utils);
      expect(reps.props.value).toBe('10');
      expect(weight.props.value).toBe('60');
    });

    it('clears reps without an alert when the write succeeds', async () => {
      const utils = await openLogger();

      expect(alertSpy).not.toHaveBeenCalled();
      const [reps, weight] = inputs(utils);
      expect(reps.props.value).toBe('');
      expect(weight.props.value).toBe('60');
    });
  });
});
