import { StyleSheet } from 'react-native';
import { render, screen } from '@testing-library/react-native';

jest.mock('../../db/database', () => {
  const day = (date: string, hammer_task: string) => ({
    date,
    hammer_task,
    walking_task: 'Walk 30 min',
    walk_completed: false,
    hammer_completed: false,
    fasting_completed: false,
  });
  return {
    syncRollingSchedule: jest.fn(() => Promise.resolve()),
    getRollingWindow: jest.fn(() =>
      Promise.resolve([day('2026-09-19', 'Upper body'), day('2026-09-20', 'Lower body')])
    ),
    toISODate: jest.fn(() => '2026-09-19'),
  };
});

import OverviewScreen from '../OverviewScreen';
import { LightColors } from '../../theme/tokens';

const color = (text: string) => StyleSheet.flatten(screen.getByText(text).props.style).color;

it('shows the counts and leaves the title to the navigation header', async () => {
  render(<OverviewScreen />);

  expect(await screen.findByText('0 done')).toBeTruthy();
  expect(screen.getByText('1 tracked')).toBeTruthy();
  expect(screen.getByText('1 ahead')).toBeTruthy();
  expect(screen.queryByText('Rolling Schedule')).toBeNull();
  expect(screen.queryByText('7-day training window')).toBeNull();
});

it('dims the texts of a future day and not those of today', async () => {
  render(<OverviewScreen />);
  await screen.findByText('Lower body');

  for (const text of ['Lower body', 'SUN', '20 Sept']) expect(color(text)).toBe(LightColors.textDimmed);
  expect(color('Upper body')).toBe(LightColors.textPrimary);
});
