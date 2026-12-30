import React from 'react';
import { Appearance, Text, useColorScheme } from 'react-native';
import { act, render } from '@testing-library/react-native';

jest.mock('../../db/database', () => ({
  getSetting: jest.fn(),
  setSetting: jest.fn(),
}));

import { getSetting, setSetting } from '../../db/database';
import { ThemeProvider, makeStyles, useReloadThemePreference, useTheme, type Theme } from '../ThemeProvider';
import { DarkColors, LightColors } from '../tokens';

const useStyles = makeStyles((colors) => ({ probe: { backgroundColor: colors.background } }));

let theme: Theme;
let reload: () => Promise<void>;
let mounts = 0;

function Probe() {
  theme = useTheme();
  reload = useReloadThemePreference();
  const styles = useStyles();
  React.useEffect(() => {
    mounts += 1;
  }, []);
  return <Text testID="probe" style={styles.probe}>probe</Text>;
}

const system = jest.mocked(useColorScheme);
const read = jest.mocked(getSetting);
const write = jest.mocked(setSetting);

function renderProvider() {
  return render(
    <ThemeProvider>
      <Probe />
    </ThemeProvider>
  );
}

const background = (utils: ReturnType<typeof renderProvider>) =>
  utils.getByTestId('probe').props.style.backgroundColor;

beforeEach(() => {
  jest.clearAllMocks();
  mounts = 0;
  system.mockReturnValue('light');
  read.mockResolvedValue(null);
  write.mockResolvedValue(undefined);
});

describe('ThemeProvider', () => {
  it('reads nothing until asked, then reads theme_preference', async () => {
    renderProvider();
    expect(read).not.toHaveBeenCalled();
    await act(() => reload());
    expect(read).toHaveBeenCalledWith('theme_preference');
  });

  it.each([
    ['dark', 'light', 'dark'],
    ['light', 'dark', 'light'],
  ] as const)('applies a stored %s over a %s system', async (stored, device, scheme) => {
    system.mockReturnValue(device);
    read.mockResolvedValue(stored);
    renderProvider();
    await act(() => reload());
    expect(theme.preference).toBe(stored);
    expect(theme.scheme).toBe(scheme);
    expect(theme.colors).toBe(scheme === 'dark' ? DarkColors : LightColors);
  });

  it.each([null, 'purple'])('treats a stored %p as system', async (stored) => {
    renderProvider();
    await act(() => theme.setPreference('dark'));
    read.mockResolvedValue(stored);
    await act(() => reload());
    expect(theme.preference).toBe('system');
    expect(theme.scheme).toBe('light');
  });

  it('keeps the current value when the read fails', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    renderProvider();
    await act(() => theme.setPreference('dark'));
    read.mockRejectedValue(new Error('locked'));
    await act(() => reload());
    expect(theme.preference).toBe('dark');
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('saves a new preference and applies it', async () => {
    renderProvider();
    await act(() => theme.setPreference('dark'));
    expect(write).toHaveBeenCalledWith('theme_preference', 'dark');
    expect(theme.scheme).toBe('dark');
  });

  it('keeps the new preference for the session when saving fails', async () => {
    write.mockRejectedValue(new Error('disk full'));
    renderProvider();
    await act(async () => {
      await expect(theme.setPreference('dark')).rejects.toThrow('disk full');
    });
    expect(theme.scheme).toBe('dark');
  });

  it('follows the system in system mode and ignores it under an override', async () => {
    system.mockReturnValue('dark');
    const utils = renderProvider();
    expect(theme.scheme).toBe('dark');

    system.mockReturnValue('light');
    utils.rerender(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>
    );
    expect(theme.scheme).toBe('light');

    await act(() => theme.setPreference('dark'));
    expect(theme.scheme).toBe('dark');
  });

  it('treats an unknown system scheme as light', () => {
    system.mockReturnValue(null);
    renderProvider();
    expect(theme.scheme).toBe('light');
  });

  it('repaints makeStyles without a remount', async () => {
    const utils = renderProvider();
    expect(background(utils)).toBe(LightColors.background);
    await act(() => theme.setPreference('dark'));
    expect(background(utils)).toBe(DarkColors.background);
    await act(() => theme.setPreference('light'));
    expect(background(utils)).toBe(LightColors.background);
    expect(mounts).toBe(1);
  });

  it('is light without a provider', async () => {
    system.mockReturnValue('dark');
    const utils = render(<Probe />);
    expect(theme.scheme).toBe('light');
    expect(theme.preference).toBe('system');
    expect(background(utils)).toBe(LightColors.background);
    await act(async () => {
      await theme.setPreference('dark');
      await reload();
    });
    expect(read).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
  });
});

describe('ThemeProvider native appearance', () => {
  let phone: 'light' | 'dark';
  let override: jest.SpyInstance;

  beforeEach(() => {
    phone = 'light';
    override = jest.spyOn(Appearance, 'setColorScheme').mockImplementation((next) => {
      system.mockReturnValue(next === 'light' || next === 'dark' ? next : phone);
    });
  });

  afterEach(() => override.mockRestore());

  it.each([
    ['light', 'light'],
    ['dark', 'dark'],
    ['system', 'auto'],
  ] as const)('choosing %s sets the native scheme to %s', async (preference, native) => {
    renderProvider();
    await act(() => theme.setPreference(preference));
    expect(override.mock.calls).toEqual([[native]]);
  });

  it.each([
    ['light', 'light'],
    ['dark', 'dark'],
    [null, 'auto'],
    ['purple', 'auto'],
  ] as const)('reload with a stored %p sets the native scheme to %s', async (stored, native) => {
    read.mockResolvedValue(stored);
    renderProvider();
    await act(() => reload());
    expect(override.mock.calls).toEqual([[native]]);
  });

  it('leaves the native scheme alone when the read fails', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    read.mockRejectedValue(new Error('locked'));
    renderProvider();
    await act(() => reload());
    expect(override).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('leaves the native scheme alone without a provider', async () => {
    render(<Probe />);
    await act(async () => {
      await theme.setPreference('dark');
      await reload();
    });
    expect(override).not.toHaveBeenCalled();
  });

  it.each([
    ['light', 'dark'],
    ['dark', 'light'],
  ] as const)('reports a %s phone again after %s then System', async (device, chosen) => {
    phone = device;
    system.mockReturnValue(device);
    renderProvider();
    await act(() => theme.setPreference(chosen));
    expect(system()).toBe(chosen);
    await act(() => theme.setPreference('system'));
    expect(theme.scheme).toBe(device);
  });
});
