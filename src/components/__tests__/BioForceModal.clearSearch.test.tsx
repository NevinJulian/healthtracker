import React from 'react';
import { StyleSheet } from 'react-native';
import { act, fireEvent, render } from '@testing-library/react-native';

jest.mock('../../db/database', () => ({
  getBioForceLibrary: jest.fn(() => Promise.resolve([])),
}));

import BioForceModal from '../BioForceModal';
import { LightColors } from '../../theme/tokens';

it('writes the clear-search cross in textPrimary', async () => {
  const view = render(<BioForceModal isVisible onClose={() => {}} onAddWorkout={() => {}} />);
  await act(async () => {});
  fireEvent.changeText(view.getByPlaceholderText('Search 113+ exercises...'), 'curl');

  expect(StyleSheet.flatten(view.getByText('×').props.style).color).toBe(LightColors.textPrimary);
});
