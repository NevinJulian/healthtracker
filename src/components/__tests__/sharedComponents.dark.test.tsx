import React from 'react';
import { ScrollView, StyleSheet, Text, useColorScheme } from 'react-native';
import { act, render } from '@testing-library/react-native';

import Button from '../Button';
import Card from '../Card';
import DayChips from '../DayChips';
import IconChip from '../IconChip';
import LoadErrorView from '../LoadErrorView';
import Pill from '../Pill';
import ProgressBar from '../ProgressBar';
import RecoveryScreen from '../RecoveryScreen';
import Row from '../Row';
import ScreenHeader from '../ScreenHeader';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { DarkColors } from '../../theme/tokens';

jest.mock('../../services/rescueExport', () => ({
  exportRawDatabase: jest.fn(),
  hasRescueWal: jest.fn(() => Promise.resolve(false)),
}));
jest.mock('../../services/backup', () => ({
  listAutoBackups: jest.fn(() => Promise.resolve([])),
  shareFile: jest.fn(),
}));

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

  it.each([
    ['sage', 'sageTint', 'sageDeep'],
    ['clay', 'clayTint', 'clayDeep'],
    ['sky', 'skyTint', 'skyDeep'],
    ['gold', 'goldTint', 'goldDeep'],
  ] as const)('Pill and IconChip, %s', (accent, tint, deep) => {
    const pill = dark(<Pill label="3" accent={accent} />);
    expect(root(pill)).toMatchObject({ backgroundColor: DarkColors[tint] });
    expect(style(pill.getByText('3', { includeHiddenElements: true }))).toMatchObject({ color: DarkColors[deep] });

    const chip = dark(<IconChip accent={accent} icon={<Text>i</Text>} />);
    expect(root(chip)).toMatchObject({ backgroundColor: DarkColors[tint] });
  });

  it('ProgressBar', () => {
    const bar = dark(<ProgressBar progress={0.5} accessibilityLabel="Water" />);
    expect(root(bar)).toMatchObject({ backgroundColor: DarkColors.canvasSunken });
    const tree = bar.toJSON();
    if (!tree || Array.isArray(tree)) throw new Error('expected a single root');
    expect(style(tree.children![0] as { props: { style?: unknown } })).toMatchObject({
      backgroundColor: DarkColors.sage,
    });
  });

  it('DayChips', () => {
    const chips = dark(<DayChips today="2026-03-10" day="2026-03-10" onSelect={() => {}} />);
    const [active, other] = chips.getAllByRole('button');
    expect(style(active)).toMatchObject({ backgroundColor: DarkColors.sageTint, borderColor: DarkColors.sageDeep });
    expect(style(other)).toMatchObject({ backgroundColor: DarkColors.canvasSunken, borderColor: DarkColors.line2 });
    expect(style(chips.getByText('Today'))).toMatchObject({ color: DarkColors.sageDeep });
    expect(style(chips.getByText('Yesterday'))).toMatchObject({ color: DarkColors.textSecondary });
  });

  it('LoadErrorView', () => {
    const screen = dark(<LoadErrorView variant="screen" title="Oops" onRetry={() => {}} />);
    expect(style(screen.getByText('Oops'))).toMatchObject({ color: DarkColors.textPrimary });
    expect(style(screen.getByText('Your data is safe. Try again.'))).toMatchObject({ color: DarkColors.textSecondary });

    const banner = dark(<LoadErrorView variant="banner" onRetry={() => {}} />);
    expect(root(banner)).toMatchObject({ backgroundColor: DarkColors.clayTint });
    expect(style(banner.getByText(/Couldn't refresh/))).toMatchObject({ color: DarkColors.clayDeep });
  });

  it('RecoveryScreen', async () => {
    const recovery = dark(<RecoveryScreen title="Broken" detail="why" />);
    await act(async () => {});
    expect(style(recovery.UNSAFE_getByType(ScrollView))).toMatchObject({ backgroundColor: DarkColors.background });
    expect(style(recovery.getByText('Broken'))).toMatchObject({ color: DarkColors.danger });
    expect(style(recovery.getByText('why'))).toMatchObject({ color: DarkColors.textSecondary });
  });
});
