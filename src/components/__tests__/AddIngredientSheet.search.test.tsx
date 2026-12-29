import React from 'react';
import { StyleSheet, useColorScheme } from 'react-native';
import { act, fireEvent, render } from '@testing-library/react-native';

jest.mock('../../db/database', () => ({
  ...jest.requireActual('../../db/database'),
  listFoodProducts: jest.fn(),
}));
jest.mock('../../api/openfoodfacts', () => ({ lookupNutrition: jest.fn() }));
jest.mock('../../api/barcodeLookup', () => ({ lookupBarcode: jest.fn() }));
jest.mock('../BarcodeScanner', () => ({ __esModule: true, default: () => null }));

import AddIngredientSheet from '../AddIngredientSheet';
import { listFoodProducts, type FoodProduct } from '../../db/database';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { DarkColors } from '../../theme/tokens';

const product = (id: number, name: string): FoodProduct => ({
  id,
  barcode: null,
  name,
  kcal_100g: 350,
  protein_100g: 12,
  carbs_100g: 70,
  fat_100g: 2,
  package_g: null,
  unit: 'g',
  source: 'manual',
  updated_at: '2026-09-01T10:00:00.000Z',
});

it('filters the saved products by name', async () => {
  jest.mocked(listFoodProducts).mockResolvedValue([product(1, 'Penne'), product(2, 'Rice')]);
  const utils = render(<AddIngredientSheet visible onClose={jest.fn()} onAdd={jest.fn()} />);
  fireEvent.press(utils.getByLabelText('Saved products'));
  await act(async () => {});

  fireEvent.changeText(utils.getByLabelText('Search saved products'), 'RIC');

  expect(utils.queryByText('Penne')).toBeNull();
  expect(utils.getByText('Rice')).toBeTruthy();
});

describe('dark mode', () => {
  beforeEach(() => {
    jest.mocked(useColorScheme).mockReturnValue('dark');
  });

  afterEach(() => {
    jest.mocked(useColorScheme).mockReset();
  });

  it('colours a saved product from the dark palette', async () => {
    jest.mocked(listFoodProducts).mockResolvedValue([product(1, 'Penne')]);
    const utils = render(<AddIngredientSheet visible onClose={jest.fn()} onAdd={jest.fn()} />, {
      wrapper: ThemeProvider,
    });
    fireEvent.press(utils.getByLabelText('Saved products'));
    await act(async () => {});

    expect(StyleSheet.flatten(utils.getByText('Penne').props.style).color).toBe(DarkColors.textPrimary);
  });
});
