import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { Appearance, StyleSheet, useColorScheme } from 'react-native';
import { getSetting, setSetting } from '../db/database';
import { DarkColors, LightColors, type ThemeColors } from './tokens';

type ColorScheme = 'light' | 'dark';
export type ThemePreference = 'system' | ColorScheme;

export interface Theme {
  colors: ThemeColors;
  scheme: ColorScheme;
  preference: ThemePreference;
  setPreference: (preference: ThemePreference) => Promise<void>;
}

const PREFERENCE_KEY = 'theme_preference';

interface ThemeContextValue {
  theme: Theme;
  reload: () => Promise<void>;
}

// Alerts and the keyboard are native, so they only follow an app-wide override. No change event
// fires for it, so call this before the state update that re-renders.
function applyNativeScheme(preference: ThemePreference) {
  Appearance.setColorScheme(preference === 'system' ? 'auto' : preference);
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: {
    colors: LightColors,
    scheme: 'light',
    preference: 'system',
    setPreference: async () => {},
  },
  reload: async () => {},
});

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [preference, setPreferenceState] = useState<ThemePreference>('system');
  const system = useColorScheme() === 'dark' ? 'dark' : 'light';
  const scheme = preference === 'system' ? system : preference;

  const setPreference = useCallback((next: ThemePreference) => {
    applyNativeScheme(next);
    setPreferenceState(next);
    return setSetting(PREFERENCE_KEY, next);
  }, []);

  // Never rejects: a failed read must not turn startup into the recovery screen.
  const reload = useCallback(async () => {
    try {
      const stored = await getSetting(PREFERENCE_KEY);
      const next = stored === 'light' || stored === 'dark' ? stored : 'system';
      applyNativeScheme(next);
      setPreferenceState(next);
    } catch (error) {
      console.warn('[Theme] Could not read the appearance setting:', error);
    }
  }, []);

  const value = useMemo<ThemeContextValue>(
    () => ({
      theme: {
        colors: scheme === 'dark' ? DarkColors : LightColors,
        scheme,
        preference,
        setPreference,
      },
      reload,
    }),
    [scheme, preference, setPreference, reload]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): Theme {
  return useContext(ThemeContext).theme;
}

/** Re-reads the stored preference, for when the database was opened or replaced. */
export function useReloadThemePreference(): () => Promise<void> {
  return useContext(ThemeContext).reload;
}

type NamedStyles = Parameters<typeof StyleSheet.create>[0];

/** A style sheet per colour scheme; call the returned hook in every component that uses it. */
export function makeStyles<T extends NamedStyles>(
  factory: (colors: ThemeColors) => T
): () => Readonly<T> {
  const sheets: Partial<Record<ColorScheme, Readonly<T>>> = {};
  return () => {
    const { scheme, colors } = useTheme();
    return (sheets[scheme] ??= StyleSheet.create(factory(colors)));
  };
}
