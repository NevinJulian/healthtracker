import React from 'react';
import { StyleSheet, useColorScheme } from 'react-native';
import { act, fireEvent, render } from '@testing-library/react-native';

jest.mock('../../db/database', () => ({
  ...jest.requireActual('../../db/database'),
  listFoodProducts: jest.fn(),
}));
jest.mock('../../api/openfoodfacts', () => ({ lookupNutrition: jest.fn() }));
jest.mock('../../api/barcodeLookup', () => ({ lookupBarcode: jest.fn() }));

let scannerProps: { onBarcode: (barcode: string) => void } | null = null;
jest.mock('../BarcodeScanner', () => ({
  __esModule: true,
  default: (props: NonNullable<typeof scannerProps>) => {
    scannerProps = props;
    return null;
  },
}));

import AddIngredientSheet from '../AddIngredientSheet';
import { listFoodProducts, type FoodProduct } from '../../db/database';
import { lookupBarcode } from '../../api/barcodeLookup';
import { lookupNutrition } from '../../api/openfoodfacts';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { DarkColors } from '../../theme/tokens';

const mockProducts = jest.mocked(listFoodProducts);
const mockOnline = jest.mocked(lookupNutrition);
const mockBarcode = jest.mocked(lookupBarcode);

const PRODUCT: FoodProduct = {
  id: 7,
  barcode: '5000159407236',
  name: 'Penne',
  kcal_100g: 350,
  protein_100g: 12,
  carbs_100g: 70,
  fat_100g: 2,
  package_g: 500,
  unit: 'g',
  source: 'off',
  updated_at: '2026-09-01T10:00:00.000Z',
};

async function open() {
  const onAdd = jest.fn(() => Promise.resolve());
  const utils = render(<AddIngredientSheet visible onClose={jest.fn()} onAdd={onAdd} />);
  await act(async () => {});
  return { ...utils, onAdd };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockProducts.mockResolvedValue([PRODUCT]);
});

it('offers the five ways to add an ingredient', async () => {
  const { getByLabelText } = await open();
  for (const title of ['Scan', 'Saved products', 'Basics', 'Search by name', 'By hand']) {
    expect(getByLabelText(title)).toBeTruthy();
  }
});

it('adds a Basics item with kcal from 4/4/9', async () => {
  const { getByText, getByLabelText, onAdd } = await open();
  fireEvent.press(getByLabelText('Basics'));
  fireEvent.changeText(getByLabelText('Search basics'), 'olive oil');
  fireEvent.press(getByText('olive oil'));
  fireEvent.changeText(getByLabelText('Amount (g)'), '10');
  await act(async () => {
    fireEvent.press(getByLabelText('Add'));
  });
  expect(onAdd).toHaveBeenCalledWith({
    name: 'olive oil', grams: 10, kcal100g: 900, protein100g: 0, carbs100g: 0, fat100g: 100, productId: null,
  });
});

it('adds a saved product with its id and offers the whole pack', async () => {
  const { getByText, getByLabelText, onAdd } = await open();
  fireEvent.press(getByLabelText('Saved products'));
  await act(async () => {});
  fireEvent.press(getByText('Penne'));
  fireEvent.press(getByLabelText('Whole pack (500 g)'));
  expect(getByLabelText('Amount (g)').props.value).toBe('500');
  await act(async () => {
    fireEvent.press(getByLabelText('Add'));
  });
  expect(onAdd).toHaveBeenCalledWith({
    name: 'Penne', grams: 500, kcal100g: 350, protein100g: 12, carbs100g: 70, fat100g: 2, productId: 7,
  });
});

it('adds a hand-entered item without a product id and without a pack button', async () => {
  const { getByText, queryByLabelText, getByLabelText, onAdd } = await open();
  fireEvent.press(getByLabelText('By hand'));
  fireEvent.changeText(getByLabelText('Name'), 'Granny stew');
  fireEvent.changeText(getByLabelText('Calories per 100 g (kcal)'), '120');
  fireEvent.changeText(getByLabelText('Protein per 100 g (g)'), '8');
  fireEvent.changeText(getByLabelText('Carbs per 100 g (g)'), '10');
  fireEvent.changeText(getByLabelText('Fat per 100 g (g)'), '4');
  fireEvent.press(getByLabelText('Next'));
  expect(queryByLabelText(/Whole pack/)).toBeNull();
  fireEvent.changeText(getByLabelText('Amount (g)'), '250');
  await act(async () => {
    fireEvent.press(getByLabelText('Add'));
  });
  expect(onAdd).toHaveBeenCalledWith({
    name: 'Granny stew', grams: 250, kcal100g: 120, protein100g: 8, carbs100g: 10, fat100g: 4, productId: null,
  });
});

describe('Search by name', () => {
  async function search(name: string) {
    const utils = await open();
    fireEvent.press(utils.getByLabelText('Search by name'));
    fireEvent.changeText(utils.getByLabelText('Ingredient name'), name);
    await act(async () => {
      fireEvent.press(utils.getByLabelText('Search online'));
    });
    return utils;
  }

  it('says nothing was found, or there is no network, when the lookup returns null', async () => {
    mockOnline.mockResolvedValue(null);
    const { getByText } = await search('zzzz');
    expect(getByText('Nothing found online, or no network. Enter it by hand.')).toBeTruthy();
  });

  it('says Open Food Facts is busy when the lookup was refused', async () => {
    mockOnline.mockResolvedValue('not-looked-up');
    const { getByText } = await search('zzzz');
    expect(getByText('Open Food Facts is busy. Try again later.')).toBeTruthy();
  });

  it('goes to the amount step with an online result', async () => {
    mockOnline.mockResolvedValue({ kcal: 120, protein: 5, carbs: 20, fat: 2 });
    const { getByLabelText } = await search('quinoa');
    expect(getByLabelText('Amount (g)')).toBeTruthy();
  });
});

it('goes to the amount step after a scan finds a product', async () => {
  mockBarcode.mockResolvedValue({ kind: 'product', product: PRODUCT, fromMemory: true });
  const { getByText, getByLabelText } = await open();
  fireEvent.press(getByLabelText('Scan'));
  await act(async () => {
    scannerProps!.onBarcode('5000159407236');
  });
  expect(getByLabelText('Amount (g)')).toBeTruthy();
  expect(getByLabelText('Whole pack (500 g)')).toBeTruthy();
});

describe('dark mode', () => {
  beforeEach(() => {
    jest.mocked(useColorScheme).mockReturnValue('dark');
  });

  afterEach(() => {
    jest.mocked(useColorScheme).mockReset();
  });

  it('takes the placeholder colour from the dark palette', async () => {
    const utils = render(<AddIngredientSheet visible onClose={jest.fn()} onAdd={jest.fn()} />, {
      wrapper: ThemeProvider,
    });
    await act(async () => {});
    fireEvent.press(utils.getByLabelText('Basics'));

    expect(utils.getByLabelText('Search basics').props.placeholderTextColor).toBe(DarkColors.textMuted);
  });
});
