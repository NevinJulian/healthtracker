import React from 'react';
import { ScrollView, StyleSheet, Switch, TextInput, useColorScheme, View } from 'react-native';
import { render, act } from '@testing-library/react-native';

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
  listAutoBackups: jest.fn().mockResolvedValue([
    { name: 'auto', uri: 'file:///auto.json', createdAt: new Date(2026, 0, 2, 9, 0), sizeBytes: 10 },
  ]),
  listSafetySnapshots: jest.fn().mockResolvedValue([]),
  restoreBackupFromUri: jest.fn(),
}));

import SettingsScreen from '../SettingsScreen';
import Card from '../../components/Card';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { DarkColors } from '../../theme/tokens';

const style = (node: { props: { style?: unknown } }) => StyleSheet.flatten(node.props.style as object);

async function renderDark() {
  const utils = render(
    <ThemeProvider>
      <SettingsScreen />
    </ThemeProvider>
  );
  await act(async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
    await new Promise<void>((resolve) => setImmediate(resolve));
  });
  return utils;
}

type Utils = Awaited<ReturnType<typeof renderDark>>;

const iconColor = (utils: Utils, name: string) => utils.UNSAFE_getAllByProps({ name })[0].props.color;

beforeEach(() => {
  jest.mocked(useColorScheme).mockReturnValue('dark');
});

describe('SettingsScreen in dark', () => {
  it('paints the screen, its cards and section text', async () => {
    const utils = await renderDark();
    expect(style(utils.UNSAFE_getByType(ScrollView))).toMatchObject({ backgroundColor: DarkColors.background });
    expect(style(utils.UNSAFE_getAllByType(Card)[1].findByType(View))).toMatchObject({
      backgroundColor: DarkColors.surface,
    });
    expect(style(utils.getByText('Gym tracking'))).toMatchObject({ color: DarkColors.sageDeep });
    expect(style(utils.getByText(/Attendance only hides/))).toMatchObject({ color: DarkColors.textSecondary });
  });

  it('paints the Appearance card and its chips', async () => {
    const utils = await renderDark();
    expect(style(utils.UNSAFE_getAllByType(Card)[0].findByType(View))).toMatchObject({
      backgroundColor: DarkColors.surface,
      shadowColor: DarkColors.shadow,
    });
    expect(style(utils.getByText('Appearance'))).toMatchObject({ color: DarkColors.sageDeep });
    expect(iconColor(utils, 'contrast-outline')).toBe(DarkColors.sageDeep);
    expect(style(utils.getByLabelText('System appearance'))).toMatchObject({ backgroundColor: DarkColors.sageTint });
    expect(style(utils.getByText('System'))).toMatchObject({ color: DarkColors.sageDeep });
    expect(style(utils.getByLabelText('Dark appearance'))).toMatchObject({ backgroundColor: DarkColors.canvasSunken });
    expect(style(utils.getByText('Dark'))).toMatchObject({ color: DarkColors.textMuted });
  });

  it('paints the switches, steppers, inputs and backup rows', async () => {
    const utils = await renderDark();

    const switches = utils.UNSAFE_getAllByType(Switch);
    expect(switches.length).toBeGreaterThan(0);
    for (const { props } of switches) {
      expect(props.trackColor.false).toBe(DarkColors.canvasSunken);
      expect([DarkColors.sage, DarkColors.clay, DarkColors.sky]).toContain(props.trackColor.true);
      expect(props.thumbColor).toBe(props.value ? DarkColors.surface : DarkColors.textMuted);
      expect(props.ios_backgroundColor).toBe(DarkColors.canvasSunken);
    }

    const stepper = utils.getAllByLabelText('Decrease Hour')[0];
    expect(style(stepper)).toMatchObject({ backgroundColor: DarkColors.sageTint });
    expect(iconColor(utils, 'remove-outline')).toBe(DarkColors.sageDeep);
    expect(style(utils.getAllByText('09')[0])).toMatchObject({ color: DarkColors.textPrimary });

    const inputs = utils.UNSAFE_getAllByType(TextInput);
    expect(inputs.length).toBeGreaterThan(0);
    for (const input of inputs) {
      expect(input.props.placeholderTextColor).toBe(DarkColors.textMuted);
      expect(style(input)).toMatchObject({
        backgroundColor: DarkColors.background,
        borderColor: DarkColors.line2,
        color: DarkColors.textPrimary,
      });
    }

    expect(style(utils.getByText('Back up data'))).toMatchObject({ color: DarkColors.textPrimary });
    expect(style(utils.getByText('Export all your data to a JSON file'))).toMatchObject({
      color: DarkColors.textSecondary,
    });
    expect(iconColor(utils, 'cloud-upload-outline')).toBe(DarkColors.skyDeep);
    expect(iconColor(utils, 'chevron-forward-outline')).toBe(DarkColors.textMuted);
  });
});
