import React from 'react';
import { Alert } from 'react-native';
import { render, fireEvent, act } from '@testing-library/react-native';

jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (callback: () => void | (() => void)) => {
    const { useEffect } = require('react');
    useEffect(callback, []);
  },
}));

jest.mock('../../db/database', () => ({
  getGymTrackingMode: jest.fn(),
  setGymTrackingMode: jest.fn(),
  getWorkoutReminderEnabled: jest.fn().mockResolvedValue(false),
  getWorkoutReminderTime: jest.fn().mockResolvedValue('09:15'),
  setWorkoutReminderEnabled: jest.fn().mockResolvedValue(undefined),
  setWorkoutReminderTime: jest.fn().mockResolvedValue(undefined),
  getCookWhenEmptyEnabled: jest.fn().mockResolvedValue(false),
  setCookWhenEmptyEnabled: jest.fn().mockResolvedValue(undefined),
  getWeeklyCookDayEnabled: jest.fn().mockResolvedValue(false),
  setWeeklyCookDayEnabled: jest.fn().mockResolvedValue(undefined),
  getWeeklyCookDay: jest.fn().mockResolvedValue(0),
  setWeeklyCookDay: jest.fn().mockResolvedValue(undefined),
  getWeeklyCookDayTime: jest.fn().mockResolvedValue('10:00'),
  setWeeklyCookDayTime: jest.fn().mockResolvedValue(undefined),
  getMealReminderEnabled: jest.fn().mockResolvedValue(false),
  getMealReminderTime: jest.fn().mockResolvedValue('08:00'),
  setMealReminderEnabled: jest.fn().mockResolvedValue(undefined),
  setMealReminderTime: jest.fn().mockResolvedValue(undefined),
  getBackupReminderEnabled: jest.fn().mockResolvedValue(false),
  setBackupReminderEnabled: jest.fn().mockResolvedValue(undefined),
  getBackupReminderDay: jest.fn().mockResolvedValue(0),
  setBackupReminderDay: jest.fn().mockResolvedValue(undefined),
  getBackupReminderTime: jest.fn().mockResolvedValue('18:00'),
  setBackupReminderTime: jest.fn().mockResolvedValue(undefined),
  getWeeklyReviewEnabled: jest.fn().mockResolvedValue(false),
  peekWeeklyReviewEnabled: jest.fn(() => false),
  setWeeklyReviewEnabled: jest.fn().mockResolvedValue(undefined),
  getWeeklyReviewDay: jest.fn().mockResolvedValue(0),
  setWeeklyReviewDay: jest.fn().mockResolvedValue(undefined),
  getWeeklyReviewTime: jest.fn().mockResolvedValue('19:00'),
  setWeeklyReviewTime: jest.fn().mockResolvedValue(undefined),
  getNutritionGoals: jest.fn().mockResolvedValue({ calories: 1800, protein: 150 }),
  setNutritionGoalCalories: jest.fn().mockResolvedValue(undefined),
  setNutritionGoalProtein: jest.fn().mockResolvedValue(undefined),
  setNutritionGoals: jest.fn().mockResolvedValue(undefined),
  getUserProfile: jest.fn().mockResolvedValue({
    heightCm: null,
    age: null,
    sex: null,
    activityLevel: null,
    goalType: null,
  }),
  setProfileHeightCm: jest.fn().mockResolvedValue(undefined),
  setProfileAge: jest.fn().mockResolvedValue(undefined),
  clearProfileHeightCm: jest.fn().mockResolvedValue(undefined),
  clearProfileAge: jest.fn().mockResolvedValue(undefined),
  setProfileSex: jest.fn().mockResolvedValue(undefined),
  setProfileActivityLevel: jest.fn().mockResolvedValue(undefined),
  setProfileGoalType: jest.fn().mockResolvedValue(undefined),
  getLatestBodyWeight: jest.fn().mockResolvedValue(null),
  getHydrationGoal: jest.fn().mockResolvedValue(2000),
  setHydrationGoal: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../../services/notifications', () => ({
  ...jest.requireActual('../../services/notifications'),
  ensurePermissions: jest.fn().mockResolvedValue(true),
  reconcileScheduledNotifications: jest.fn().mockResolvedValue(undefined),
  scheduleMealReminder: jest.fn().mockResolvedValue(undefined),
  cancelMealReminder: jest.fn().mockResolvedValue(undefined),
  scheduleBackupReminder: jest.fn().mockResolvedValue(undefined),
  cancelBackupReminder: jest.fn().mockResolvedValue(undefined),
}));

import SettingsScreen from '../SettingsScreen';
import { getGymTrackingMode, setGymTrackingMode } from '../../db/database';

async function flush() {
  await act(async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
    await new Promise<void>((resolve) => setImmediate(resolve));
  });
}

type Utils = ReturnType<typeof render>;

function isSelected(utils: Utils, label: string): boolean {
  return utils.getByLabelText(label).props.accessibilityState?.selected === true;
}

describe('SettingsScreen gym tracking', () => {
  let alertSpy: jest.SpyInstance;
  let errorSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(getGymTrackingMode).mockResolvedValue('full');
    jest.mocked(setGymTrackingMode).mockResolvedValue(undefined);
    alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    alertSpy.mockRestore();
    errorSpy.mockRestore();
  });

  it('offers Full and Attendance only, with Full selected by default', async () => {
    const utils = render(<SettingsScreen />);
    await flush();
    expect(utils.getByText('Gym tracking')).toBeTruthy();
    expect(isSelected(utils, 'Full')).toBe(true);
    expect(isSelected(utils, 'Attendance only')).toBe(false);
  });

  it('selects the stored mode', async () => {
    jest.mocked(getGymTrackingMode).mockResolvedValue('attendance');
    const utils = render(<SettingsScreen />);
    await flush();
    expect(isSelected(utils, 'Attendance only')).toBe(true);
    expect(isSelected(utils, 'Full')).toBe(false);
  });

  it('persists the pressed mode', async () => {
    const utils = render(<SettingsScreen />);
    await flush();
    await act(async () => {
      fireEvent.press(utils.getByLabelText('Attendance only'));
    });
    await flush();
    expect(setGymTrackingMode).toHaveBeenCalledWith('attendance');
    expect(isSelected(utils, 'Attendance only')).toBe(true);
  });

  it('reverts and alerts when the write fails', async () => {
    jest.mocked(setGymTrackingMode).mockRejectedValueOnce(new Error('disk full'));
    const utils = render(<SettingsScreen />);
    await flush();
    await act(async () => {
      fireEvent.press(utils.getByLabelText('Attendance only'));
    });
    await flush();
    expect(alertSpy).toHaveBeenCalledWith('Error', 'Failed to save your setting. Please try again.');
    expect(isSelected(utils, 'Full')).toBe(true);
    expect(isSelected(utils, 'Attendance only')).toBe(false);
  });
});
