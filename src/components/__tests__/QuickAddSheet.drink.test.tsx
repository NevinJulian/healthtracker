import React from 'react';
import { Alert } from 'react-native';
import { act, fireEvent, render } from '@testing-library/react-native';

jest.mock('../../db/database', () => ({
  ...jest.requireActual('../../db/database'),
  getFoodLogForDate: jest.fn(),
  addFoodLogEntry: jest.fn(),
  updateFoodLogEntry: jest.fn(),
  deleteFoodLogEntry: jest.fn(),
  getFoodProduct: jest.fn(),
  upsertFoodProduct: jest.fn(),
}));

jest.mock('../../api/barcodeLookup', () => ({
  lookupBarcode: jest.fn(),
}));

let scannerProps: { onBarcode: (barcode: string) => void } | null = null;

jest.mock('../BarcodeScanner', () => ({
  __esModule: true,
  default: (props: NonNullable<typeof scannerProps>) => {
    scannerProps = props;
    return null;
  },
}));

import QuickAddSheet from '../QuickAddSheet';
import { lookupBarcode } from '../../api/barcodeLookup';
import {
  addFoodLogEntry,
  getFoodLogForDate,
  getFoodProduct,
  updateFoodLogEntry,
  upsertFoodProduct,
  type FoodLogEntry,
  type FoodProduct,
} from '../../db/database';

const mockLookup = jest.mocked(lookupBarcode);
const mockAdd = jest.mocked(addFoodLogEntry);
const mockUpdate = jest.mocked(updateFoodLogEntry);
const mockGetLog = jest.mocked(getFoodLogForDate);
const mockGetProduct = jest.mocked(getFoodProduct);
const mockUpsert = jest.mocked(upsertFoodProduct);

const TODAY = '2026-09-19';

function makeBeer(overrides: Partial<FoodProduct> = {}): FoodProduct {
  return {
    id: 7,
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
    ...overrides,
  };
}

function makeEntry(overrides: Partial<FoodLogEntry> = {}): FoodLogEntry {
  return {
    id: 3,
    date: TODAY,
    label: 'Lager',
    calories: 215,
    protein: 2,
    carbs: 15,
    fat: 0,
    created_at: `${TODAY}T08:00:00.000Z`,
    grams: 500,
    unit: 'ml',
    product_id: 7,
    ...overrides,
  };
}

async function flush() {
  await act(async () => {
    for (let i = 0; i < 8; i++) await Promise.resolve();
  });
}

async function renderSheet(entry: FoodLogEntry | null = null) {
  const utils = render(<QuickAddSheet visible today={TODAY} entry={entry} onClose={jest.fn()} onChanged={jest.fn()} />);
  await flush();
  return utils;
}

async function scanProduct(product: FoodProduct) {
  mockLookup.mockResolvedValueOnce({ kind: 'product', product, fromMemory: true });
  await act(async () => {
    scannerProps!.onBarcode(product.barcode ?? '');
  });
  await flush();
}

beforeEach(() => {
  jest.clearAllMocks();
  scannerProps = null;
  mockGetLog.mockResolvedValue([]);
  mockAdd.mockResolvedValue(1);
  mockUpdate.mockResolvedValue(undefined);
  mockGetProduct.mockResolvedValue(null);
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});

describe('QuickAddSheet with a drink', () => {
  it('asks for ml and offers the whole pack in ml', async () => {
    const { getByText, getByLabelText, queryByText } = await renderSheet();
    await scanProduct(makeBeer());

    expect(getByText('Per 100 ml: 43 kcal · 0.4 g protein · 3 g carbs · 0 g fat')).toBeTruthy();
    expect(getByText('How much did you drink? (ml)')).toBeTruthy();
    expect(getByLabelText('Whole pack (500 ml)')).toBeTruthy();
    expect(queryByText('How much did you eat? (g)')).toBeNull();
  });

  it('fills the whole pack and saves the entry in ml', async () => {
    const { getByLabelText, getByDisplayValue } = await renderSheet();
    await scanProduct(makeBeer());

    fireEvent.press(getByLabelText('Whole pack (500 ml)'));
    expect(getByDisplayValue('500')).toBeTruthy();
    await act(async () => {
      fireEvent.press(getByLabelText('Save'));
    });
    await flush();

    expect(mockAdd).toHaveBeenCalledWith({
      date: TODAY,
      label: 'Lager',
      calories: 215,
      protein: 2,
      carbs: 15,
      fat: 0,
      grams: 500,
      unit: 'ml',
      productId: 7,
    });
  });

  it('words the amount error without grams', async () => {
    const { getByLabelText, getByText } = await renderSheet();
    await scanProduct(makeBeer());

    fireEvent.changeText(getByLabelText('How much did you drink? (ml)'), '9999');

    expect(getByText('Amount must be above 0 and at most 5000')).toBeTruthy();
  });

  it('lists an ml entry in ml', async () => {
    mockGetLog.mockResolvedValue([makeEntry()]);
    const { getByText } = await renderSheet();

    expect(getByText('Lager — 500 ml · 215 kcal · 2 g protein')).toBeTruthy();
  });

  it('edits an entry in the unit it was saved in after the product was switched to g', async () => {
    mockGetProduct.mockResolvedValue(makeBeer({ unit: 'g' }));
    const { getByLabelText } = await renderSheet(makeEntry());

    fireEvent.changeText(getByLabelText('How much did you drink? (ml)'), '330');
    await act(async () => {
      fireEvent.press(getByLabelText('Update'));
    });
    await flush();

    expect(mockUpdate).toHaveBeenCalledWith(3, expect.objectContaining({ grams: 330, unit: 'ml' }));
  });

  it('edits an old gram entry in g after the product was switched to ml', async () => {
    mockGetProduct.mockResolvedValue(makeBeer());
    const { getByLabelText } = await renderSheet(makeEntry({ unit: null, grams: 150 }));

    fireEvent.changeText(getByLabelText('How much did you eat? (g)'), '200');
    await act(async () => {
      fireEvent.press(getByLabelText('Update'));
    });
    await flush();

    const [, input] = mockUpdate.mock.calls[0];
    expect(input.grams).toBe(200);
    expect(input.unit ?? null).toBeNull();
  });

  it('moves the edited entry to the unit chosen in "Edit values" and keeps its amount', async () => {
    const product = makeBeer({ unit: 'g' });
    mockGetProduct.mockResolvedValue(product);
    mockUpsert.mockResolvedValue({ ...product, unit: 'ml' });
    const { getByLabelText, getByText } = await renderSheet(makeEntry({ unit: null }));

    fireEvent.press(getByLabelText('Edit values'));
    fireEvent.press(getByLabelText('Unit ml'));
    await act(async () => {
      fireEvent.press(getByLabelText('Save product'));
    });
    await flush();

    expect(getByText(/^Per 100 ml: /)).toBeTruthy();
    expect(getByLabelText('Whole pack (500 ml)')).toBeTruthy();
    expect(getByLabelText('How much did you drink? (ml)').props.value).toBe('500');
    await act(async () => {
      fireEvent.press(getByLabelText('Update'));
    });
    await flush();

    expect(mockUpdate).toHaveBeenCalledWith(3, expect.objectContaining({ grams: 500, unit: 'ml', productId: 7 }));
  });

  it('keeps the unit of the edited entry when "Edit values" leaves the product unit alone', async () => {
    const product = makeBeer();
    mockGetProduct.mockResolvedValue(product);
    mockUpsert.mockResolvedValue({ ...product, kcal_100g: 45 });
    const { getByLabelText } = await renderSheet(makeEntry({ unit: null }));

    fireEvent.press(getByLabelText('Edit values'));
    await act(async () => {
      fireEvent.press(getByLabelText('Save product'));
    });
    await flush();

    expect(getByLabelText('How much did you eat? (g)').props.value).toBe('500');
  });

  it('opens the product form for "Edit values" with the unit chosen', async () => {
    const product = makeBeer();
    mockUpsert.mockResolvedValue({ ...product, unit: 'g' });
    const { getByLabelText, getByText } = await renderSheet();
    await scanProduct(product);

    fireEvent.press(getByLabelText('Edit values'));
    expect(getByText('Product values per 100 ml')).toBeTruthy();
    fireEvent.press(getByLabelText('Unit g'));
    await act(async () => {
      fireEvent.press(getByLabelText('Save product'));
    });
    await flush();

    expect(mockUpsert).toHaveBeenCalledWith(expect.objectContaining({ id: 7, kcal100g: 43, packageG: 500 }));
    expect(mockUpsert.mock.calls[0][0].unit ?? 'g').toBe('g');
  });
});
