import React from 'react';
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

const LAGER: FoodProduct = {
  id: 9,
  barcode: '5000159407236',
  name: 'Lager',
  kcal_100g: 43,
  protein_100g: 0.4,
  carbs_100g: 3,
  fat_100g: 0,
  package_g: 500,
  unit: 'ml',
  source: 'off',
  updated_at: '2026-09-01T10:00:00.000Z',
};

beforeEach(() => {
  jest.mocked(listFoodProducts).mockResolvedValue([LAGER]);
});

it('adds a drink in ml with the whole pack in ml', async () => {
  const onAdd = jest.fn(() => Promise.resolve());
  const { getByText, getByLabelText } = render(<AddIngredientSheet visible onClose={jest.fn()} onAdd={onAdd} />);
  await act(async () => {});
  fireEvent.press(getByLabelText('Saved products'));
  await act(async () => {});
  fireEvent.press(getByText('Lager'));

  expect(getByText('Per 100 ml: 43 kcal · 0.4 g protein · 3 g carbs · 0 g fat')).toBeTruthy();
  fireEvent.press(getByLabelText('Whole pack (500 ml)'));
  expect(getByLabelText('Amount (ml)').props.value).toBe('500');
  await act(async () => {
    fireEvent.press(getByLabelText('Add'));
  });

  expect(onAdd).toHaveBeenCalledWith({
    name: 'Lager', grams: 500, unit: 'ml', kcal100g: 43, protein100g: 0.4, carbs100g: 3, fat100g: 0, productId: 9,
  });
});
