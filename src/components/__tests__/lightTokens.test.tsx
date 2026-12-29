import React from 'react';
import { StyleSheet } from 'react-native';
import { render } from '@testing-library/react-native';

import Row from '../Row';
import { LightColors } from '../../theme/tokens';

describe('shared components in light', () => {
  it('Row dimmed uses the dimmed text token for title and subtitle', () => {
    const row = render(<Row title="Title" subtitle="Sub" dimmed />);
    for (const text of ['Title', 'Sub']) {
      expect(StyleSheet.flatten(row.getByText(text).props.style)).toMatchObject({ color: LightColors.textDimmed });
    }
  });
});
