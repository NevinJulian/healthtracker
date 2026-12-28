import React from 'react';
import { Alert, StyleSheet, useColorScheme } from 'react-native';
import { act, fireEvent, render } from '@testing-library/react-native';

jest.mock('../../db/database', () => ({
  ...jest.requireActual('../../db/database'),
  upsertFoodProduct: jest.fn(),
}));

import ProductForm from '../ProductForm';
import { upsertFoodProduct, type FoodProduct } from '../../db/database';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { DarkColors } from '../../theme/tokens';

const mockUpsert = jest.mocked(upsertFoodProduct);

const SAVED: FoodProduct = {
  id: 1,
  barcode: '5000159407236',
  name: 'Lager',
  kcal_100g: 43,
  protein_100g: 0.4,
  carbs_100g: 3,
  fat_100g: 0,
  package_g: 500,
  unit: 'ml',
  source: 'manual',
  updated_at: '2026-09-01T10:00:00.000Z',
};

const INITIAL = { name: 'Lager', kcal100g: 43, protein100g: 0.4, carbs100g: 3, fat100g: 0, packageG: 500 };

beforeEach(() => {
  jest.clearAllMocks();
  mockUpsert.mockResolvedValue(SAVED);
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});

describe('ProductForm unit', () => {
  it('starts in g with gram labels', () => {
    const { getByText, getByLabelText } = render(
      <ProductForm barcode="5000159407236" initial={INITIAL} onSaved={jest.fn()} onCancel={jest.fn()} />
    );
    expect(getByText('Unit')).toBeTruthy();
    expect(getByText('Product values per 100 g')).toBeTruthy();
    expect(getByLabelText('Package size (g, optional)')).toBeTruthy();
  });

  it('saves with ml and the same values', async () => {
    const onSaved = jest.fn();
    const { getByLabelText, getByText } = render(
      <ProductForm barcode="5000159407236" initial={INITIAL} onSaved={onSaved} onCancel={jest.fn()} />
    );

    fireEvent.press(getByLabelText('Unit ml'));
    expect(getByText('Product values per 100 ml')).toBeTruthy();
    expect(getByLabelText('Package size (ml, optional)')).toBeTruthy();
    await act(async () => {
      fireEvent.press(getByLabelText('Save product'));
    });

    expect(mockUpsert).toHaveBeenCalledWith({
      barcode: '5000159407236',
      name: 'Lager',
      kcal100g: 43,
      protein100g: 0.4,
      carbs100g: 3,
      fat100g: 0,
      packageG: 500,
      unit: 'ml',
      source: 'manual',
    });
    expect(onSaved).toHaveBeenCalledWith(SAVED);
  });

  it('starts in ml for a draft in ml', () => {
    const { getByText } = render(
      <ProductForm barcode="5000159407236" initial={{ ...INITIAL, unit: 'ml' }} onSaved={jest.fn()} onCancel={jest.fn()} />
    );
    expect(getByText('Product values per 100 ml')).toBeTruthy();
  });

  it('can switch an ml product back to g', async () => {
    const { getByLabelText } = render(
      <ProductForm barcode="5000159407236" productId={1} initial={{ ...INITIAL, unit: 'ml' }} onSaved={jest.fn()} onCancel={jest.fn()} />
    );
    fireEvent.press(getByLabelText('Unit g'));
    await act(async () => {
      fireEvent.press(getByLabelText('Save product'));
    });
    expect(mockUpsert.mock.calls[0][0].unit ?? 'g').toBe('g');
  });
});

describe('dark mode', () => {
  beforeEach(() => {
    jest.mocked(useColorScheme).mockReturnValue('dark');
  });

  afterEach(() => {
    jest.mocked(useColorScheme).mockReset();
  });

  it('colours the package input from the dark palette', async () => {
    const utils = render(
      <ProductForm barcode="5000159407236" initial={INITIAL} onSaved={jest.fn()} onCancel={jest.fn()} />,
      { wrapper: ThemeProvider }
    );

    expect(StyleSheet.flatten(utils.getByLabelText('Package size (g, optional)').props.style).color).toBe(DarkColors.textPrimary);
  });
});
