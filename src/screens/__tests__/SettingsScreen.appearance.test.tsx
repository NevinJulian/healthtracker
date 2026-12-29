import React from 'react';
import { Alert, ScrollView, StyleSheet, useColorScheme } from 'react-native';
import { render, fireEvent, act } from '@testing-library/react-native';

jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (callback: () => void | (() => void)) => {
    const { useEffect } = require('react');
    useEffect(callback, []);
  },
}));

jest.mock('../../db/database', () => ({
  getSetting: jest.fn(),
  setSetting: jest.fn(),
  getGymTrackingMode: jest.fn().mockResolvedValue('full'),
  setGymTrackingMode: jest.fn().mockResolvedValue(undefined),
  getWorkoutReminderEnabled: jest.fn().mockResolvedValue(true),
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

jest.mock('../../services/backup', () => ({
  exportBackup: jest.fn(),
  importBackup: jest.fn(),
  shareFile: jest.fn(),
  listAutoBackups: jest.fn().mockResolvedValue([]),
  listSafetySnapshots: jest.fn().mockResolvedValue([]),
  restoreBackupFromUri: jest.fn(),
}));

import SettingsScreen from '../SettingsScreen';
import { getSetting, setSetting } from '../../db/database';
import { importBackup } from '../../services/backup';
import { ThemeProvider, useReloadThemePreference } from '../../theme/ThemeProvider';
import { DarkColors, LightColors } from '../../theme/tokens';

let reload: () => Promise<void>;

// Stands in for App, which loads the stored preference before the screen mounts.
function Startup() {
  reload = useReloadThemePreference();
  return null;
}

async function flush() {
  await act(async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
    await new Promise<void>((resolve) => setImmediate(resolve));
  });
}

async function renderScreen() {
  const utils = render(
    <ThemeProvider>
      <Startup />
      <SettingsScreen />
    </ThemeProvider>
  );
  await act(() => reload());
  await flush();
  return utils;
}

type Utils = Awaited<ReturnType<typeof renderScreen>>;

const selected = (utils: Utils) =>
  ['System', 'Light', 'Dark'].filter(
    (label) => utils.getByLabelText(`${label} appearance`).props.accessibilityState?.selected === true
  );
const background = (utils: Utils) =>
  StyleSheet.flatten(utils.UNSAFE_getByType(ScrollView).props.style).backgroundColor;

describe('SettingsScreen appearance', () => {
  let alertSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(useColorScheme).mockReturnValue('light');
    jest.mocked(getSetting).mockResolvedValue(null);
    jest.mocked(setSetting).mockResolvedValue(undefined);
    alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  });

  afterEach(() => {
    alertSpy.mockRestore();
  });

  it('offers System, Light and Dark as radios, with System selected by default', async () => {
    const utils = await renderScreen();
    expect(utils.getByText('Appearance')).toBeTruthy();
    expect(selected(utils)).toEqual(['System']);
    expect(utils.getByLabelText('Dark appearance').props.accessibilityRole).toBe('radio');
  });

  it('selects the stored choice', async () => {
    jest.mocked(getSetting).mockResolvedValue('light');
    const utils = await renderScreen();
    expect(selected(utils)).toEqual(['Light']);
  });

  it('saves Dark and repaints the screen background', async () => {
    const utils = await renderScreen();
    expect(background(utils)).toBe(LightColors.background);
    await act(async () => {
      fireEvent.press(utils.getByLabelText('Dark appearance'));
    });
    expect(setSetting).toHaveBeenCalledWith('theme_preference', 'dark');
    expect(selected(utils)).toEqual(['Dark']);
    expect(background(utils)).toBe(DarkColors.background);
    expect(alertSpy).not.toHaveBeenCalled();
  });

  it('keeps the choice and says so when saving fails', async () => {
    jest.mocked(setSetting).mockRejectedValue(new Error('disk full'));
    const utils = await renderScreen();
    await act(async () => {
      fireEvent.press(utils.getByLabelText('Dark appearance'));
    });
    await flush();
    expect(alertSpy).toHaveBeenCalledWith("Couldn't save appearance", expect.any(String));
    expect(selected(utils)).toEqual(['Dark']);
  });

  it('re-reads the preference after a restore', async () => {
    const utils = await renderScreen();
    jest.mocked(importBackup).mockResolvedValue({ tablesRestored: 1, rowsRestored: 1, safetySnapshotUri: '' });
    jest.mocked(getSetting).mockResolvedValue('dark');
    fireEvent.press(utils.getByLabelText('Restore from backup'));
    const buttons = alertSpy.mock.calls[0][2] as { text: string; onPress?: () => Promise<void> }[];
    await act(async () => {
      await buttons.find((b) => b.text === 'Restore')!.onPress!();
    });
    await flush();
    expect(selected(utils)).toEqual(['Dark']);
    expect(background(utils)).toBe(DarkColors.background);
  });

  it.each(['succeeds', 'fails'])('is disabled while a restore runs and comes back when it %s', async (outcome) => {
    const utils = await renderScreen();
    let finish: () => void = () => undefined;
    jest.mocked(importBackup).mockReturnValue(
      new Promise((resolve, reject) => {
        finish = () =>
          outcome === 'fails'
            ? reject(new Error('bad file'))
            : resolve({ tablesRestored: 1, rowsRestored: 1, safetySnapshotUri: '' });
      })
    );
    const disabled = () =>
      ['System', 'Light', 'Dark'].map(
        (label) => utils.getByLabelText(`${label} appearance`).props.accessibilityState?.disabled === true
      );

    fireEvent.press(utils.getByLabelText('Restore from backup'));
    const buttons = alertSpy.mock.calls[0][2] as { text: string; onPress?: () => Promise<void> }[];
    let restoring: Promise<void> | undefined;
    await act(async () => {
      restoring = buttons.find((b) => b.text === 'Restore')!.onPress!();
    });
    expect(disabled()).toEqual([true, true, true]);
    fireEvent.press(utils.getByLabelText('Dark appearance'));
    expect(setSetting).not.toHaveBeenCalled();

    await act(async () => {
      finish();
      await restoring;
    });
    await flush();
    expect(disabled()).toEqual([false, false, false]);
  });
});
