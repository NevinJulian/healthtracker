import { Alert } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

let mockFocusCallback: (() => void | (() => void)) | null = null;
jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (callback: () => void | (() => void)) => {
    const R = require('react');
    R.useEffect(() => {
      mockFocusCallback = callback;
      return callback();
    }, [callback]);
  },
}));

jest.mock('../../utils/dates', () => ({
  ...jest.requireActual('../../utils/dates'),
  todayKey: () => '2026-11-14',
}));

jest.mock('../../db/database', () => ({
  getStartDate: jest.fn(),
  getDailyLogsBetween: jest.fn(),
  upsertLogField: jest.fn(),
}));

import GymCalendarScreen from '../GymCalendarScreen';
import { getDailyLogsBetween, getStartDate, upsertLogField, type DailyLogEntry } from '../../db/database';
import { StyleSheet, useColorScheme } from 'react-native';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { DarkColors, LightColors } from '../../theme/tokens';

const mockStart = jest.mocked(getStartDate);
const mockLogs = jest.mocked(getDailyLogsBetween);
const mockUpsert = jest.mocked(upsertLogField);

function log(date: string): DailyLogEntry {
  return { date, hammer_completed: true } as DailyLogEntry;
}

async function renderScreen() {
  render(<GymCalendarScreen />);
  await screen.findByText('November 2026');
}

beforeEach(() => {
  jest.clearAllMocks();
  mockFocusCallback = null;
  mockStart.mockResolvedValue('2026-09-10');
  mockLogs.mockResolvedValue([log('2026-11-03'), log('2026-11-10')]);
  mockUpsert.mockResolvedValue(undefined);
});

describe('GymCalendarScreen', () => {
  it('fills gym days with sageFill, rings today in textPrimary and keeps a locked gym day readable', async () => {
    mockLogs.mockResolvedValue([log('2026-11-14'), log('2026-11-20')]);
    await renderScreen();

    const circle = (day: number) => screen.getByText(String(day)).parent!.parent!;
    expect(StyleSheet.flatten(circle(14).props.style)).toMatchObject({
      backgroundColor: LightColors.sageFill,
      borderColor: LightColors.textPrimary,
    });
    expect(StyleSheet.flatten(screen.getByText('20').props.style).color).toBe(LightColors.textOnSage);
  });

  it('opens on the current month with the gym count', async () => {
    await renderScreen();
    expect(mockLogs).toHaveBeenCalledWith('2026-11-01', '2026-11-30');
    expect(screen.getByText('2 gym days')).toBeTruthy();
    expect(screen.queryByText('Gym calendar')).toBeNull();
    expect(screen.getByLabelText('Day 3, gym')).toBeTruthy();
    expect(screen.getByLabelText('Day 4, no gym')).toBeTruthy();
  });

  it('toggles today on', async () => {
    await renderScreen();
    fireEvent.press(screen.getByLabelText('Day 14, no gym'));
    expect(mockUpsert).toHaveBeenCalledWith('2026-11-14', 'hammer_completed', true);
    expect(await screen.findByText('3 gym days')).toBeTruthy();
  });

  it('toggles a past gym day off', async () => {
    await renderScreen();
    fireEvent.press(screen.getByLabelText('Day 3, gym'));
    expect(mockUpsert).toHaveBeenCalledWith('2026-11-03', 'hammer_completed', false);
    expect(await screen.findByText('1 gym day')).toBeTruthy();
  });

  it('toggles a past day that has no log row', async () => {
    await renderScreen();
    fireEvent.press(screen.getByLabelText('Day 5, no gym'));
    expect(mockUpsert).toHaveBeenCalledWith('2026-11-05', 'hammer_completed', true);
    expect(await screen.findByText('3 gym days')).toBeTruthy();
  });

  it('alerts and shows the stored state when the write fails', async () => {
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    mockUpsert.mockRejectedValueOnce(new Error('disk full'));
    await renderScreen();

    await act(async () => {
      fireEvent.press(screen.getByLabelText('Day 14, no gym'));
    });

    expect(alertSpy.mock.calls).toEqual([['Error', 'Failed to save your change. Please try again.']]);
    expect(screen.getByLabelText('Day 14, no gym')).toBeTruthy();
    expect(screen.getByText('2 gym days')).toBeTruthy();
    alertSpy.mockRestore();
    errorSpy.mockRestore();
  });

  it('ignores a future day', async () => {
    await renderScreen();
    fireEvent.press(screen.getByLabelText('Day 20, no gym'));
    expect(mockUpsert).not.toHaveBeenCalled();
  });

  it('disables next in the current month and goes back one month', async () => {
    await renderScreen();
    expect(screen.getByLabelText('Next month').props.accessibilityState).toMatchObject({ disabled: true });
    fireEvent.press(screen.getByLabelText('Previous month'));
    expect(await screen.findByText('October 2026')).toBeTruthy();
    expect(mockLogs).toHaveBeenLastCalledWith('2026-10-01', '2026-10-31');
    expect(screen.getByLabelText('Next month').props.accessibilityState).toMatchObject({ disabled: false });
  });

  it('disables prev in the start month', async () => {
    mockStart.mockResolvedValue('2026-10-20');
    await renderScreen();
    fireEvent.press(screen.getByLabelText('Previous month'));
    expect(await screen.findByText('October 2026')).toBeTruthy();
    expect(screen.getByLabelText('Previous month').props.accessibilityState).toMatchObject({ disabled: true });
  });

  it('reloads on a second focus', async () => {
    await renderScreen();
    expect(screen.getByLabelText('Day 12, no gym')).toBeTruthy();
    mockLogs.mockResolvedValue([log('2026-11-03'), log('2026-11-10'), log('2026-11-12')]);
    await act(async () => {
      mockFocusCallback?.();
    });
    expect(await screen.findByLabelText('Day 12, gym')).toBeTruthy();
    expect(screen.getByText('3 gym days')).toBeTruthy();
  });
});

describe('GymCalendarScreen in dark', () => {
  beforeEach(() => {
    jest.mocked(useColorScheme).mockReturnValue('dark');
  });
  afterEach(() => {
    jest.mocked(useColorScheme).mockReturnValue('light');
  });

  it('takes its text colour from the dark palette', async () => {
    render(
      <ThemeProvider>
        <GymCalendarScreen />
      </ThemeProvider>
    );
    expect(StyleSheet.flatten((await screen.findByText('November 2026')).props.style).color).toBe(DarkColors.textPrimary);
  });
});
