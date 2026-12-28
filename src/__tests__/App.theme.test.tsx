import React from 'react';
import { StatusBar, StyleSheet, useColorScheme } from 'react-native';
import { act, render, screen } from '@testing-library/react-native';

jest.mock('react-native-gesture-handler', () => ({}));
jest.mock('react-native-safe-area-context', () => {
  const R = require('react');
  return {
    initialWindowMetrics: {
      frame: { x: 0, y: 0, width: 390, height: 844 },
      insets: { top: 47, right: 0, bottom: 34, left: 0 },
    },
    SafeAreaProvider: ({ children, initialMetrics }: { children: React.ReactNode; initialMetrics?: unknown }) => {
      const [measured, setMeasured] = R.useState(initialMetrics != null);
      R.useEffect(() => {
        setMeasured(true);
      }, []);
      return measured ? children : null;
    },
  };
});
jest.mock('expo-font', () => ({ useFonts: jest.fn() }));
jest.mock('@expo-google-fonts/fraunces', () => ({ Fraunces_600SemiBold: 'Fraunces_600SemiBold' }));
jest.mock('@expo-google-fonts/plus-jakarta-sans', () => ({
  PlusJakartaSans_500Medium: 'a',
  PlusJakartaSans_600SemiBold: 'b',
  PlusJakartaSans_700Bold: 'c',
}));
jest.mock('../db/database', () => ({
  initDatabase: jest.fn(),
  getOnboardingComplete: jest.fn(),
  getLatestBodyWeight: jest.fn(),
  getSetting: jest.fn(),
  setSetting: jest.fn(),
}));
jest.mock('../services/rescueExport', () => ({
  exportRawDatabase: jest.fn(),
  hasRescueWal: jest.fn(() => Promise.resolve(false)),
  clearRescueCopies: jest.fn(() => Promise.resolve()),
}));
jest.mock('../services/backup', () => ({
  runAutoBackupIfDue: jest.fn(() => Promise.resolve()),
  listAutoBackups: jest.fn(() => Promise.resolve([])),
  shareFile: jest.fn(() => Promise.resolve(true)),
}));
jest.mock('../db/devStress369', () => ({ installStress369: jest.fn() }));
jest.mock('../services/notifications', () => ({
  configureNotificationHandler: jest.fn(),
  ensureAndroidChannel: jest.fn(() => Promise.resolve()),
  reconcileScheduledNotifications: jest.fn(() => Promise.resolve()),
  subscribeToWeeklyReviewTaps: jest.fn(),
  takeLaunchWeeklyReviewTap: jest.fn(),
}));
jest.mock('../navigation/navigationRef', () => ({
  navigationRef: { navigate: jest.fn() },
}));

interface NavigationTheme {
  dark: boolean;
  colors: { background: string; card: string; text: string; border: string };
}

const mockRendered: { theme?: NavigationTheme; navigator: string[] } = { navigator: [] };
jest.mock('@react-navigation/native', () => {
  const R = require('react');
  return {
    NavigationContainer: R.forwardRef((props: { theme: NavigationTheme; children: React.ReactNode }) => {
      mockRendered.theme = props.theme;
      return R.createElement(R.Fragment, null, props.children);
    }),
  };
});
jest.mock('../navigation/AppNavigator', () => {
  const { Text: T } = require('react-native');
  return {
    __esModule: true,
    default: () => {
      const { useTheme } = require('../theme/ThemeProvider');
      mockRendered.navigator.push(useTheme().scheme);
      return <T>NAVIGATOR</T>;
    },
  };
});

jest.mock('../screens/OnboardingScreen', () => {
  const { Text: T } = require('react-native');
  return { __esModule: true, default: () => <T>ONBOARDING</T> };
});

import { useFonts } from 'expo-font';
import { initDatabase, getOnboardingComplete, getLatestBodyWeight, getSetting } from '../db/database';
import App from '../../App';
import { DarkColors, LightColors } from '../theme/tokens';
import { COLD_RENDER_WAIT } from '../testUtils/coldRenderWait';

type Database = Awaited<ReturnType<typeof initDatabase>>;

const barStyle = () => screen.UNSAFE_getByType(StatusBar).props.barStyle;

async function start() {
  render(<App />);
  await screen.findByText('NAVIGATOR', undefined, COLD_RENDER_WAIT);
}

beforeEach(() => {
  jest.clearAllMocks();
  mockRendered.theme = undefined;
  mockRendered.navigator = [];
  jest.mocked(useColorScheme).mockReturnValue('dark');
  jest.mocked(initDatabase).mockResolvedValue({} as Database);
  jest.mocked(getSetting).mockResolvedValue(null);
  jest.mocked(getOnboardingComplete).mockResolvedValue(true);
  jest.mocked(getLatestBodyWeight).mockResolvedValue(null);
  jest.mocked(useFonts).mockReturnValue([true, null]);
});

describe('App theme', () => {
  it('paints the splash and status bar from the system scheme before the database is open', async () => {
    jest.mocked(initDatabase).mockReturnValue(new Promise<Database>(() => {}));
    render(<App />);
    await act(async () => {});
    const splash = screen.getByText('Loading your tracker…').parent!.parent!;
    expect(StyleSheet.flatten(splash.props.style).backgroundColor).toBe(DarkColors.background);
    expect(barStyle()).toBe('light-content');
    expect(getSetting).not.toHaveBeenCalled();
  });

  it('never renders the navigator dark when light is stored on a dark phone', async () => {
    jest.mocked(getSetting).mockResolvedValue('light');
    await start();
    expect(getSetting).toHaveBeenCalledWith('theme_preference');
    expect(mockRendered.navigator[0]).toBe('light');
    expect(mockRendered.navigator).not.toContain('dark');
    expect(mockRendered.theme?.dark).toBe(false);
    expect(mockRendered.theme?.colors.card).toBe(LightColors.surface);
    expect(barStyle()).toBe('dark-content');
  });

  it('themes the navigator when dark is stored on a light phone', async () => {
    jest.mocked(useColorScheme).mockReturnValue('light');
    jest.mocked(getSetting).mockResolvedValue('dark');
    await start();
    expect(mockRendered.navigator[0]).toBe('dark');
    expect(mockRendered.theme?.dark).toBe(true);
    expect(mockRendered.theme?.colors.card).toBe(DarkColors.surface);
    expect(mockRendered.theme?.colors.card).not.toBe(LightColors.surface);
    expect(mockRendered.theme?.colors.text).toBe(DarkColors.textPrimary);
    expect(mockRendered.theme?.colors.background).toBe(DarkColors.background);
    expect(mockRendered.theme?.colors.border).toBe(DarkColors.border);
    expect(barStyle()).toBe('light-content');
  });

  it('keeps the status bar light-on-dark on the recovery screen', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.mocked(initDatabase).mockRejectedValue(new Error('disk exploded'));
    render(<App />);
    await screen.findByRole('button', { name: 'Retry' }, COLD_RENDER_WAIT);
    expect(barStyle()).toBe('light-content');
  });

  it('keeps the status bar light-on-dark during onboarding', async () => {
    jest.mocked(getOnboardingComplete).mockResolvedValue(false);
    render(<App />);
    await screen.findByText('ONBOARDING', undefined, COLD_RENDER_WAIT);
    expect(barStyle()).toBe('light-content');
  });
});
