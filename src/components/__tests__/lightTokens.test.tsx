import React from 'react';
import { StyleSheet } from 'react-native';
import { render } from '@testing-library/react-native';

import Button from '../Button';
import Row from '../Row';
import { LightColors } from '../../theme/tokens';

describe('shared components in light', () => {
  it('the primary Button is filled with sageFill', () => {
    const tree = render(<Button title="Go" onPress={() => {}} />).toJSON();
    if (!tree || Array.isArray(tree)) throw new Error('expected a single root');
    expect(StyleSheet.flatten(tree.props.style)).toMatchObject({ backgroundColor: LightColors.sageFill });
  });

  it('Row dimmed uses the dimmed text token for title and subtitle', () => {
    const row = render(<Row title="Title" subtitle="Sub" dimmed />);
    for (const text of ['Title', 'Sub']) {
      expect(StyleSheet.flatten(row.getByText(text).props.style)).toMatchObject({ color: LightColors.textDimmed });
    }
  });
});
