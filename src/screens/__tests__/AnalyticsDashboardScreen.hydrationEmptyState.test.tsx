/**
 * The hydration card shows its empty state when no water was ever logged:
 * initDatabase() always creates today's row, so the history is never an empty
 * array, only zeros.
 */
import { render, act } from '@testing-library/react-native';

// ─── Mock @react-navigation/native's useFocusEffect ─────────────────────────
let latestFocusEffect: (() => void | (() => void)) | null = null;

jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (cb: () => void | (() => void)) => {
    latestFocusEffect = cb;
  },
}));

// ─── Mock ../../db/database ─────────────────────────────────────────────────
// getWaterHistory's resolved value is swapped per-test via this mutable
// binding (read lazily by the jest.fn() implementation at call time, not at
// factory-definition time — matching mockWeightRows in
// AnalyticsDashboardScreen.weightResilience.test.tsx).
let mockWaterRows: { date: string; water_ml: number }[] = [];

jest.mock('../../db/database', () => ({
  getGymTrackingMode: jest.fn().mockResolvedValue('full'),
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
  getInventorySnapshot: jest
    .fn()
    .mockResolvedValue({ recipesInStock: 0, totalPortions: 0, items: [] }),
  getNutritionGoals: jest.fn().mockResolvedValue({ calories: 1800, protein: 150 }),
  getWaterHistory: jest.fn(() => Promise.resolve(mockWaterRows)),
  getBodyMeasurements: jest.fn().mockResolvedValue([]),
  getHydrationGoal: jest.fn().mockResolvedValue(2000),
  getLoggedExercises: jest.fn().mockResolvedValue([]),
  getUserProfile: jest.fn().mockResolvedValue({
    heightCm: null,
    age: null,
    sex: null,
    activityLevel: null,
    goalType: null,
  }),
  getAdaptiveTdeeAppliedOn: jest.fn().mockResolvedValue(null),
  getWorkoutHistory: jest.fn().mockResolvedValue([]),
}));

import AnalyticsDashboardScreen from '../AnalyticsDashboardScreen';
import { StyleSheet, useColorScheme } from 'react-native';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { DarkColors } from '../../theme/tokens';

const flush = () =>
  act(async () => {
    await new Promise((resolve) => setImmediate(resolve));
  });

describe('AnalyticsDashboardScreen — hydration card empty state (#306)', () => {
  beforeEach(() => {
    latestFocusEffect = null;
  });

  it('renders the empty state when the only row is a zero-water day (no water ever logged)', async () => {
    mockWaterRows = [{ date: '2024-06-15', water_ml: 0 }];

    const { getByText, queryByText } = render(<AnalyticsDashboardScreen />);

    expect(latestFocusEffect).not.toBeNull();
    act(() => {
      latestFocusEffect!();
    });
    await flush();
    await flush();

    expect(getByText('No hydration data logged yet.')).toBeTruthy();
    expect(queryByText('ml avg / day')).toBeNull();
  });

  it('renders the average (not the empty state) when at least one day has logged water', async () => {
    mockWaterRows = [{ date: '2024-06-15', water_ml: 500 }];

    const { getByText, queryByText } = render(<AnalyticsDashboardScreen />);

    expect(latestFocusEffect).not.toBeNull();
    act(() => {
      latestFocusEffect!();
    });
    await flush();
    await flush();

    expect(queryByText('No hydration data logged yet.')).toBeNull();
    expect(getByText('500')).toBeTruthy();
    expect(getByText('ml avg / day')).toBeTruthy();
  });
});

describe('AnalyticsDashboardScreen in dark', () => {
  beforeEach(() => {
    jest.mocked(useColorScheme).mockReturnValue('dark');
  });
  afterEach(() => {
    jest.mocked(useColorScheme).mockReturnValue('light');
  });

  it('takes its text colour from the dark palette', async () => {
    latestFocusEffect = null;
    mockWaterRows = [];
    const { getByText } = render(
      <ThemeProvider>
        <AnalyticsDashboardScreen />
      </ThemeProvider>
    );
    act(() => {
      latestFocusEffect!();
    });
    await flush();
    await flush();
    expect(StyleSheet.flatten(getByText('Body weight').props.style).color).toBe(DarkColors.textPrimary);
  });
});
