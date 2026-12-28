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

let scannerProps: {
  visible: boolean;
  onBarcode: (barcode: string) => void;
  onManual: () => void;
  onClose: () => void;
} | null = null;

jest.mock('../BarcodeScanner', () => ({
  __esModule: true,
  default: (props: NonNullable<typeof scannerProps>) => {
    scannerProps = props;
    return null;
  },
}));

import QuickAddSheet from '../QuickAddSheet';
import { lookupBarcode, type BarcodeLookup } from '../../api/barcodeLookup';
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
const YESTERDAY = '2026-09-18';
const BARCODE = '5000159407236';

function makeProduct(overrides: Partial<FoodProduct> = {}): FoodProduct {
  return {
    id: 7,
    barcode: BARCODE,
    name: 'Greek yoghurt',
    kcal_100g: 100,
    protein_100g: 9,
    carbs_100g: 4,
    fat_100g: 5,
    package_g: 500,
    unit: 'g',
    source: 'off',
    updated_at: '2026-09-01T10:00:00.000Z',
    ...overrides,
  };
}

function makeEntry(overrides: Partial<FoodLogEntry> = {}): FoodLogEntry {
  return {
    id: 3,
    date: TODAY,
    label: 'Greek yoghurt',
    calories: 150,
    protein: 13.5,
    carbs: 6,
    fat: 7.5,
    created_at: `${TODAY}T08:00:00.000Z`,
    grams: 150,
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
  const onChanged = jest.fn();
  const utils = render(
    <QuickAddSheet visible today={TODAY} entry={entry} onClose={jest.fn()} onChanged={onChanged} />
  );
  await flush();
  return { ...utils, onChanged };
}

async function scan(result: BarcodeLookup, barcode = BARCODE) {
  mockLookup.mockResolvedValueOnce(result);
  await act(async () => {
    scannerProps!.onBarcode(barcode);
  });
  await flush();
}

function manual(reason: 'not-found' | 'incomplete' | 'offline' | 'rate-limited' | 'failed', draft = {}): BarcodeLookup {
  return {
    kind: 'manual',
    reason,
    draft: {
      barcode: BARCODE,
      name: '',
      kcal100g: null,
      protein100g: null,
      carbs100g: null,
      fat100g: null,
      packageG: null,
      ...draft,
    },
  };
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

describe('QuickAddSheet scan', () => {
  it('starts with the five rows and no fields, and "Scan a product" opens the scanner', async () => {
    const { getByText, getByLabelText, queryByLabelText, toJSON } = await renderSheet();

    const text = JSON.stringify(toJSON());
    const places = ['From a dish', 'Scan a product', 'Saved products', 'By weight', 'Enter totals'].map((row) =>
      text.indexOf(row)
    );
    expect(places[0]).toBeGreaterThan(-1);
    expect(places).toEqual([...places].sort((a, b) => a - b));
    expect(queryByLabelText('Label (optional)')).toBeNull();
    expect(queryByLabelText('Calories (kcal)')).toBeNull();
    expect(queryByLabelText('Save')).toBeNull();
    expect(scannerProps?.visible).toBe(false);

    fireEvent.press(getByLabelText('Scan a product'));

    expect(scannerProps?.visible).toBe(true);
    expect(getByText('Quick add')).toBeTruthy();
  });

  it('shows the scanned product with its values per 100 g and a whole pack button', async () => {
    const { getByText, getByLabelText, queryByLabelText } = await renderSheet();
    await scan({ kind: 'product', product: makeProduct(), fromMemory: false });

    expect(mockLookup).toHaveBeenCalledWith(BARCODE, expect.anything());
    expect(scannerProps?.visible).toBe(false);
    expect(getByText('Greek yoghurt')).toBeTruthy();
    expect(getByText('Per 100 g: 100 kcal · 9 g protein · 4 g carbs · 5 g fat')).toBeTruthy();
    expect(getByText('How much did you eat? (g)')).toBeTruthy();
    expect(getByLabelText('Whole pack (500 g)')).toBeTruthy();
    expect(queryByLabelText('Calories (kcal)')).toBeNull();
  });

  it('leaves out the whole pack button when the package size is unknown', async () => {
    const { queryByLabelText } = await renderSheet();
    await scan({ kind: 'product', product: makeProduct({ package_g: null }), fromMemory: true });

    expect(queryByLabelText(/Whole pack/)).toBeNull();
  });

  it('saves the portion on the chosen day with the computed macros', async () => {
    const { getByLabelText, getByText, onChanged } = await renderSheet();
    fireEvent.press(getByText('Yesterday'));
    await scan({ kind: 'product', product: makeProduct(), fromMemory: false });

    fireEvent.changeText(getByLabelText('How much did you eat? (g)'), '150');
    await act(async () => {
      fireEvent.press(getByLabelText('Save'));
    });
    await flush();

    expect(mockAdd).toHaveBeenCalledWith({
      date: YESTERDAY,
      label: 'Greek yoghurt',
      calories: 150,
      protein: 13.5,
      carbs: 6,
      fat: 7.5,
      grams: 150,
      productId: 7,
    });
    expect(onChanged).toHaveBeenCalled();
  });

  it('fills the whole pack into the grams field', async () => {
    const { getByLabelText, getByDisplayValue } = await renderSheet();
    await scan({ kind: 'product', product: makeProduct({ kcal_100g: 50 }), fromMemory: false });

    fireEvent.press(getByLabelText('Whole pack (500 g)'));

    expect(getByDisplayValue('500')).toBeTruthy();
  });

  it('does not save without valid grams', async () => {
    const { getByLabelText } = await renderSheet();
    await scan({ kind: 'product', product: makeProduct(), fromMemory: false });

    fireEvent.press(getByLabelText('Save'));
    fireEvent.changeText(getByLabelText('How much did you eat? (g)'), '0');
    fireEvent.press(getByLabelText('Save'));
    fireEvent.changeText(getByLabelText('How much did you eat? (g)'), '5001');
    fireEvent.press(getByLabelText('Save'));

    expect(mockAdd).not.toHaveBeenCalled();
  });

  it('goes back to the start rows on Back', async () => {
    const { getByLabelText, queryByText, queryByLabelText } = await renderSheet();
    await scan({ kind: 'product', product: makeProduct(), fromMemory: false });

    fireEvent.press(getByLabelText('Back'));

    expect(queryByText('How much did you eat? (g)')).toBeNull();
    expect(getByLabelText('Enter totals')).toBeTruthy();
    expect(queryByLabelText('Calories (kcal)')).toBeNull();
  });
});

describe('QuickAddSheet manual product form', () => {
  it.each([
    ['not-found', 'Product not found. Fill it in; it is saved for next time.'],
    ['offline', 'No network, so the product could not be looked up. Fill it in; it is saved for next time.'],
    ['rate-limited', 'Open Food Facts is busy. Fill it in yourself or try again later.'],
  ] as const)('opens the form with the %s notice', async (reason, notice) => {
    const { getByText } = await renderSheet();
    await scan(manual(reason));

    expect(getByText('Product values per 100 g')).toBeTruthy();
    expect(getByText(notice)).toBeTruthy();
  });

  it('prefills what was found', async () => {
    const { getByDisplayValue } = await renderSheet();
    await scan(manual('incomplete', { name: 'Thing', kcal100g: 80, packageG: 250 }));

    expect(getByDisplayValue('Thing')).toBeTruthy();
    expect(getByDisplayValue('80')).toBeTruthy();
    expect(getByDisplayValue('250')).toBeTruthy();
  });

  it('saves the form against the barcode and then asks for the grams', async () => {
    const saved = makeProduct({ id: 9, name: 'Cheese', kcal_100g: 350, source: 'manual', package_g: null });
    mockUpsert.mockResolvedValue(saved);
    const { getByLabelText, getByText } = await renderSheet();
    await scan(manual('not-found'));

    fireEvent.changeText(getByLabelText('Name'), 'Cheese');
    fireEvent.changeText(getByLabelText('Calories (kcal)'), '350');
    fireEvent.changeText(getByLabelText('Protein (g)'), '25');
    fireEvent.changeText(getByLabelText('Carbs (g)'), '0');
    fireEvent.changeText(getByLabelText('Fat (g)'), '28');
    await act(async () => {
      fireEvent.press(getByLabelText('Save product'));
    });
    await flush();

    expect(mockUpsert).toHaveBeenCalledWith({
      barcode: BARCODE,
      name: 'Cheese',
      kcal100g: 350,
      protein100g: 25,
      carbs100g: 0,
      fat100g: 28,
      packageG: null,
      source: 'manual',
    });
    expect(getByText('How much did you eat? (g)')).toBeTruthy();
    expect(getByText('Cheese')).toBeTruthy();
  });

  it('keeps the form open and saves nothing when a value is out of range', async () => {
    const { getByLabelText } = await renderSheet();
    await scan(manual('not-found'));

    fireEvent.changeText(getByLabelText('Name'), 'Cheese');
    fireEvent.changeText(getByLabelText('Calories (kcal)'), '901');
    fireEvent.changeText(getByLabelText('Protein (g)'), '1');
    fireEvent.changeText(getByLabelText('Carbs (g)'), '1');
    fireEvent.changeText(getByLabelText('Fat (g)'), '1');
    fireEvent.press(getByLabelText('Save product'));
    await flush();

    expect(mockUpsert).not.toHaveBeenCalled();
  });

  it('saves a 0 kcal product', async () => {
    mockUpsert.mockResolvedValue(makeProduct({ id: 10, name: 'Water', kcal_100g: 0 }));
    const { getByLabelText } = await renderSheet();
    await scan(manual('not-found'));

    fireEvent.changeText(getByLabelText('Name'), 'Water');
    fireEvent.changeText(getByLabelText('Calories (kcal)'), '0');
    fireEvent.changeText(getByLabelText('Protein (g)'), '0');
    fireEvent.changeText(getByLabelText('Carbs (g)'), '0');
    fireEvent.changeText(getByLabelText('Fat (g)'), '0');
    await act(async () => {
      fireEvent.press(getByLabelText('Save product'));
    });
    await flush();

    expect(mockUpsert).toHaveBeenCalledWith(expect.objectContaining({ name: 'Water', kcal100g: 0 }));
  });

  it('opens the form without a barcode when the scanner asks for hand entry', async () => {
    mockUpsert.mockResolvedValue(makeProduct({ id: 11, barcode: null }));
    const { getByLabelText, getByText } = await renderSheet();

    await act(async () => {
      scannerProps!.onManual();
    });
    expect(getByText('Product values per 100 g')).toBeTruthy();
    fireEvent.changeText(getByLabelText('Name'), 'Bread');
    fireEvent.changeText(getByLabelText('Calories (kcal)'), '250');
    fireEvent.changeText(getByLabelText('Protein (g)'), '8');
    fireEvent.changeText(getByLabelText('Carbs (g)'), '45');
    fireEvent.changeText(getByLabelText('Fat (g)'), '3');
    await act(async () => {
      fireEvent.press(getByLabelText('Save product'));
    });
    await flush();

    expect(mockUpsert).toHaveBeenCalledWith(expect.objectContaining({ barcode: null, name: 'Bread', source: 'manual' }));
  });

  it('closes the form on Cancel', async () => {
    const { getByLabelText, queryByText, queryByLabelText } = await renderSheet();
    await scan(manual('not-found'));

    fireEvent.press(getByLabelText('Cancel'));

    expect(queryByText('Product values per 100 g')).toBeNull();
    expect(getByLabelText('Enter totals')).toBeTruthy();
    expect(queryByLabelText('Calories (kcal)')).toBeNull();
  });

  it('tells the user when the lookup cannot write to the database', async () => {
    mockLookup.mockRejectedValueOnce(new Error('disk full'));
    const { getByLabelText, queryByLabelText } = await renderSheet();

    await act(async () => {
      scannerProps!.onBarcode(BARCODE);
    });
    await flush();

    expect(Alert.alert).toHaveBeenCalled();
    expect(getByLabelText('Enter totals')).toBeTruthy();
    expect(queryByLabelText('Calories (kcal)')).toBeNull();
  });
});

describe('QuickAddSheet entries with a product', () => {
  it('shows the grams of an opened entry and recomputes from the product on update', async () => {
    mockGetProduct.mockResolvedValue(makeProduct({ kcal_100g: 120 }));
    const { getByLabelText, getByDisplayValue, getByText } = await renderSheet(makeEntry());

    expect(mockGetProduct).toHaveBeenCalledWith(7);
    expect(getByDisplayValue('150')).toBeTruthy();
    expect(getByText('Greek yoghurt')).toBeTruthy();

    fireEvent.changeText(getByLabelText('How much did you eat? (g)'), '200');
    await act(async () => {
      fireEvent.press(getByLabelText('Update'));
    });
    await flush();

    expect(mockUpdate).toHaveBeenCalledWith(3, {
      label: 'Greek yoghurt',
      calories: 240,
      protein: 18,
      carbs: 8,
      fat: 10,
      grams: 200,
      productId: 7,
    });
  });

  it('ends the edit on Back without touching the entry', async () => {
    mockGetProduct.mockResolvedValue(makeProduct());
    mockGetLog.mockResolvedValue([makeEntry()]);
    const { getByLabelText, getByText, queryByLabelText } = await renderSheet(makeEntry());
    fireEvent.changeText(getByLabelText('How much did you eat? (g)'), '50');

    fireEvent.press(getByLabelText('Back'));

    expect(queryByLabelText('Update')).toBeNull();
    expect(queryByLabelText('Delete')).toBeNull();
    expect(getByLabelText('Scan a product')).toBeTruthy();
    fireEvent.press(getByLabelText('Enter totals'));
    expect(getByLabelText('Label (optional)').props.value).toBe('');
    expect(getByLabelText('Calories (kcal)').props.value).toBe('');
    expect(getByLabelText('Save').props.accessibilityState.disabled).toBe(true);
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockAdd).not.toHaveBeenCalled();

    fireEvent.press(getByLabelText('Back'));
    fireEvent.press(getByText(/^Greek yoghurt \u2014/));
    await flush();
    expect(getByLabelText('How much did you eat? (g)').props.value).toBe('150');
  });

  it('offers no start rows while editing a typed entry, and Back writes nothing', async () => {
    const { getByLabelText, queryByLabelText } = await renderSheet(
      makeEntry({ label: 'Snack', calories: 200, grams: null, product_id: null })
    );
    expect(getByLabelText('Label (optional)').props.value).toBe('Snack');
    expect(getByLabelText('Calories (kcal)').props.value).toBe('200');
    for (const row of ['From a dish', 'Scan a product', 'Saved products', 'By weight', 'Enter totals']) {
      expect(queryByLabelText(row)).toBeNull();
    }

    fireEvent.press(getByLabelText('Back'));

    expect(queryByLabelText('Update')).toBeNull();
    expect(getByLabelText('Enter totals')).toBeTruthy();
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockAdd).not.toHaveBeenCalled();
  });

  it('opens a product entry from the day list', async () => {
    mockGetLog.mockResolvedValue([makeEntry()]);
    mockGetProduct.mockResolvedValue(makeProduct());
    const { getByText, getByDisplayValue } = await renderSheet();

    await act(async () => {
      fireEvent.press(getByText('Greek yoghurt — 150 g · 150 kcal · 14 g protein'));
    });
    await flush();

    expect(getByDisplayValue('150')).toBeTruthy();
  });

  it('falls back to the plain fields when the product is gone', async () => {
    mockGetProduct.mockResolvedValue(null);
    const { getByLabelText, getByDisplayValue, queryByText } = await renderSheet(makeEntry());

    expect(queryByText('How much did you eat? (g)')).toBeNull();
    expect(getByDisplayValue('Greek yoghurt')).toBeTruthy();
    expect(getByDisplayValue('150')).toBeTruthy();
    expect(getByLabelText('Calories (kcal)')).toBeTruthy();

    await act(async () => {
      fireEvent.press(getByLabelText('Update'));
    });
    await flush();

    expect(mockUpdate).toHaveBeenCalledWith(3, expect.objectContaining({ label: 'Greek yoghurt', calories: 150 }));
  });

  it('updates the remembered product from "Edit values" by its id', async () => {
    const product = makeProduct({ barcode: null, source: 'manual' });
    mockUpsert.mockResolvedValue({ ...product, kcal_100g: 130 });
    const { getByLabelText, getByDisplayValue, getByText } = await renderSheet();
    await scan({ kind: 'product', product, fromMemory: true });

    fireEvent.press(getByLabelText('Edit values'));
    expect(getByText('Product values per 100 g')).toBeTruthy();
    expect(getByDisplayValue('Greek yoghurt')).toBeTruthy();
    fireEvent.changeText(getByLabelText('Calories (kcal)'), '130');
    await act(async () => {
      fireEvent.press(getByLabelText('Save product'));
    });
    await flush();

    expect(mockUpsert).toHaveBeenCalledWith({
      id: 7,
      barcode: null,
      name: 'Greek yoghurt',
      kcal100g: 130,
      protein100g: 9,
      carbs100g: 4,
      fat100g: 5,
      packageG: 500,
      source: 'manual',
    });
    expect(getByText('Per 100 g: 130 kcal · 9 g protein · 4 g carbs · 5 g fat')).toBeTruthy();
  });
});
