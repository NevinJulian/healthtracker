import React from 'react';
import { StyleSheet } from 'react-native';
import { LightColors, type ThemeColors } from './tokens';

export type ColorScheme = 'light' | 'dark';
export type ThemePreference = 'system' | ColorScheme;

export interface Theme {
  colors: ThemeColors;
  scheme: ColorScheme;
  preference: ThemePreference;
  setPreference: (preference: ThemePreference) => Promise<void>;
}

const LIGHT_THEME: Theme = {
  colors: LightColors,
  scheme: 'light',
  preference: 'system',
  setPreference: async () => {},
};

const reload = async () => {};

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

export function useTheme(): Theme {
  return LIGHT_THEME;
}

export function useReloadThemePreference(): () => Promise<void> {
  return reload;
}

type NamedStyles = Parameters<typeof StyleSheet.create>[0];

export function makeStyles<T extends NamedStyles>(
  factory: (colors: ThemeColors) => T
): () => Readonly<T> {
  let styles: Readonly<T> | undefined;
  return () => (styles ??= StyleSheet.create(factory(LightColors)));
}
