import React from 'react';
import { StyleSheet, useColorScheme } from 'react-native';
import { render } from '@testing-library/react-native';

interface Options {
  headerStyle: { backgroundColor: string; borderBottomColor: string };
  headerTintColor: string;
  headerRight: () => React.ReactElement;
  drawerStyle: { backgroundColor: string };
  drawerActiveTintColor: string;
  drawerInactiveTintColor: string;
  drawerActiveBackgroundColor: string;
  drawerIcon: (props: { focused: boolean }) => React.ReactElement;
}

let mockScreenOptions: (props: { route: { name: string } }) => Options;
jest.mock('@react-navigation/drawer', () => ({
  createDrawerNavigator: () => ({
    Navigator: (props: { screenOptions: typeof mockScreenOptions }) => {
      mockScreenOptions = props.screenOptions;
      return null;
    },
    Screen: () => null,
  }),
}));
jest.mock('@react-navigation/stack', () => ({
  createStackNavigator: () => ({ Navigator: () => null, Screen: () => null }),
}));
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ dispatch: jest.fn() }),
  DrawerActions: { toggleDrawer: jest.fn() },
}));

import AppNavigator from '../AppNavigator';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { DarkColors, LightColors } from '../../theme/tokens';

describe.each([
  ['light', LightColors],
  ['dark', DarkColors],
] as const)('AppNavigator in %s', (scheme, colors) => {
  function options() {
    jest.mocked(useColorScheme).mockReturnValue(scheme);
    render(
      <ThemeProvider>
        <AppNavigator />
      </ThemeProvider>
    );
    return mockScreenOptions({ route: { name: 'Today' } });
  }

  const inProvider = (element: React.ReactElement) => render(<ThemeProvider>{element}</ThemeProvider>);

  it('colours the header and the drawer', () => {
    const o = options();
    expect(o.headerStyle.backgroundColor).toBe(colors.surface);
    expect(o.headerStyle.borderBottomColor).toBe(colors.line);
    expect(o.headerTintColor).toBe(colors.textPrimary);
    expect(o.drawerStyle.backgroundColor).toBe(colors.background);
    expect(o.drawerActiveTintColor).toBe(colors.sageDeep);
    expect(o.drawerInactiveTintColor).toBe(colors.textSecondary);
    expect(o.drawerActiveBackgroundColor).toBe(colors.sageTint);
  });

  it('colours the drawer icons and the menu button', () => {
    const o = options();
    const iconColor = (focused: boolean) =>
      inProvider(o.drawerIcon({ focused })).UNSAFE_getByProps({ size: 20 }).props.color;
    expect(iconColor(true)).toBe(colors.sageDeep);
    expect(iconColor(false)).toBe(colors.textSecondary);

    const button = inProvider(o.headerRight()).getByLabelText('Open navigation menu');
    const line = React.Children.toArray(button.props.children)[0] as React.ReactElement<{ style: object }>;
    expect(StyleSheet.flatten(line.props.style)).toMatchObject({ backgroundColor: colors.textPrimary });
  });
});
