import React from 'react';
import { StyleSheet, Text, useColorScheme } from 'react-native';
import { render } from '@testing-library/react-native';

import Button from '../Button';
import Card from '../Card';
import Row from '../Row';
import ScreenHeader from '../ScreenHeader';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { DarkColors } from '../../theme/tokens';

beforeEach(() => {
  jest.mocked(useColorScheme).mockReturnValue('dark');
});

const dark = (ui: React.ReactElement) => render(<ThemeProvider>{ui}</ThemeProvider>);
const style = (node: { props: { style?: unknown } } | null) =>
  StyleSheet.flatten(node?.props.style as object);
const root = (utils: ReturnType<typeof dark>) => {
  const tree = utils.toJSON();
  if (!tree || Array.isArray(tree)) throw new Error('expected a single root');
  return style(tree);
};

describe('shared components in dark', () => {
  it('Button', () => {
    const primary = dark(<Button title="Go" onPress={() => {}} />);
    expect(root(primary)).toMatchObject({ backgroundColor: DarkColors.sage });
    expect(style(primary.getByText('Go', { includeHiddenElements: true }))).toMatchObject({ color: DarkColors.surface });

    const ghost = dark(<Button title="Back" variant="ghost" onPress={() => {}} />);
    expect(root(ghost)).toMatchObject({ backgroundColor: DarkColors.surface, borderColor: DarkColors.border });
    expect(style(ghost.getByText('Back', { includeHiddenElements: true }))).toMatchObject({ color: DarkColors.sageDeep });
  });

  it('Card', () => {
    const card = dark(
      <Card>
        <Text>inside</Text>
      </Card>
    );
    expect(root(card)).toMatchObject({ backgroundColor: DarkColors.surface, shadowColor: DarkColors.shadow });
  });

  it('Row', () => {
    const row = dark(<Row title="Title" subtitle="Sub" />);
    expect(root(row)).toMatchObject({ backgroundColor: DarkColors.surface });
    expect(style(row.getByText('Title'))).toMatchObject({ color: DarkColors.textPrimary });
    expect(style(row.getByText('Sub'))).toMatchObject({ color: DarkColors.textSecondary });
  });

  it('ScreenHeader', () => {
    const header = dark(<ScreenHeader title="Title" subtitle="Sub" />);
    expect(style(header.getByText('Title'))).toMatchObject({ color: DarkColors.textPrimary });
    expect(style(header.getByText('Sub'))).toMatchObject({ color: DarkColors.textSecondary });
  });
});
