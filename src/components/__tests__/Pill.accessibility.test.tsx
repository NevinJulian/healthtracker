import React from 'react';
import { render } from '@testing-library/react-native';

import Pill from '../Pill';

const READ = { includeHiddenElements: false };

describe('Pill for screen readers', () => {
  it('reads an unlabelled pill as plain text, without a stop of its own', () => {
    const pill = render(<Pill label="3/5" />);
    expect(pill.queryByText('3/5', READ)).not.toBeNull();
    expect(pill.UNSAFE_queryAllByProps({ accessible: true })).toHaveLength(0);
  });

  it('reads a labelled pill by its label', () => {
    const pill = render(<Pill label="3/5" accessibilityLabel="3 of 5 done" />);
    expect(pill.getByLabelText('3 of 5 done', READ).props.accessible).toBe(true);
  });
});
