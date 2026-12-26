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
  listFoodProducts: jest.fn(),
  listOpenCookedDishes: jest.fn(),
  getCookedDish: jest.fn(),
}));

jest.mock('../../api/barcodeLookup', () => ({ lookupBarcode: jest.fn() }));

let scannerProps: { visible: boolean; onBarcode: (barcode: string) => void } | null = null;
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
  getCookedDish,
  getFoodLogForDate,
  getFoodProduct,
  listFoodProducts,
  listOpenCookedDishes,
  updateFoodLogEntry,
  upsertFoodProduct,
  type CookedDishDetail,
  type FoodLogEntry,
  type FoodProduct,
} from '../../db/database';

const mockAdd = jest.mocked(addFoodLogEntry);
const mockUpdate = jest.mocked(updateFoodLogEntry);
const mockGetProduct = jest.mocked(getFoodProduct);
const mockUpsert = jest.mocked(upsertFoodProduct);
const mockProducts = jest.mocked(listFoodProducts);
const mockDishes = jest.mocked(listOpenCookedDishes);

const TODAY = '2026-09-19';

function makeProduct(overrides: Partial<FoodProduct> = {}): FoodProduct {
  return {
    id: 7,
    barcode: '5000159407236',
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

const OATS = makeProduct({
  id: 21,
  barcode: null,
  name: 'Test oats',
  kcal_100g: 370,
  protein_100g: 13,
  carbs_100g: 59,
  fat_100g: 7,
  package_g: null,
  source: 'manual',
});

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

const DISH: CookedDishDetail = {
  id: 5,
  name: 'Test pasta',
  cooked_on: TODAY,
  cooked_weight_g: 400,
  done: false,
  created_at: `${TODAY}T10:00:00.000Z`,
  totals: { calories: 400, protein: 40, carbs: 30, fat: 20 },
  portionCount: 0,
  itemCount: 1,
  locked: false,
  left_g: 400,
  items: [],
};
const DISH_ROW = 'Test pasta · 19 Sep · 400 g left';

async function flush() {
  await act(async () => {
    for (let i = 0; i < 8; i++) await Promise.resolve();
  });
}

async function renderSheet(entry: FoodLogEntry | null = null) {
  const utils = render(
    <QuickAddSheet visible today={TODAY} entry={entry} onClose={jest.fn()} onChanged={jest.fn()} />
  );
  await flush();
  return utils;
}

type Sheet = Awaited<ReturnType<typeof renderSheet>>;

async function press(utils: Sheet, label: string) {
  await act(async () => {
    fireEvent.press(utils.getByLabelText(label));
  });
  await flush();
}

async function fillOats(utils: Sheet) {
  fireEvent.changeText(utils.getByLabelText('Name'), 'Test oats');
  fireEvent.changeText(utils.getByLabelText('Calories (kcal)'), '370');
  fireEvent.changeText(utils.getByLabelText('Protein (g)'), '13');
  fireEvent.changeText(utils.getByLabelText('Carbs (g)'), '59');
  fireEvent.changeText(utils.getByLabelText('Fat (g)'), '7');
  await press(utils, 'Save product');
}

const amount = (utils: Sheet) => utils.getByLabelText('How much did you eat? (g)');

beforeEach(() => {
  jest.clearAllMocks();
  scannerProps = null;
  jest.mocked(getFoodLogForDate).mockResolvedValue([]);
  jest.mocked(getCookedDish).mockResolvedValue(null);
  mockDishes.mockResolvedValue([]);
  mockAdd.mockResolvedValue(1);
  mockUpdate.mockResolvedValue(undefined);
  mockGetProduct.mockResolvedValue(null);
  mockUpsert.mockResolvedValue(OATS);
  mockProducts.mockResolvedValue([]);
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});

describe('By weight', () => {
  it('saves a product without a barcode and logs the amount against it', async () => {
    const utils = await renderSheet();
    await press(utils, 'By weight');
    expect(scannerProps?.visible).toBe(false);
    await fillOats(utils);

    expect(mockUpsert.mock.calls[0][0]).toEqual({
      barcode: null,
      name: 'Test oats',
      kcal100g: 370,
      protein100g: 13,
      carbs100g: 59,
      fat100g: 7,
      packageG: null,
      source: 'manual',
    });
    fireEvent.changeText(amount(utils), '50');
    await press(utils, 'Save');

    expect(mockAdd).toHaveBeenCalledWith({
      date: TODAY,
      label: 'Test oats',
      calories: 185,
      protein: 6.5,
      carbs: 29.5,
      fat: 3.5,
      grams: 50,
      productId: 21,
    });
  });

  it('does not carry an earlier amount over, and inserts again the second time', async () => {
    mockGetProduct.mockResolvedValue(makeProduct());
    const utils = await renderSheet(makeEntry());
    expect(amount(utils).props.value).toBe('150');

    await press(utils, 'By weight');
    await fillOats(utils);
    expect(amount(utils).props.value).toBe('');

    await press(utils, 'By weight');
    expect(utils.getByLabelText('Name').props.value).toBe('');
    expect(utils.getByLabelText('Calories (kcal)').props.value).toBe('');
    await fillOats(utils);

    expect(mockUpsert).toHaveBeenCalledTimes(2);
    for (const [input] of mockUpsert.mock.calls) expect(input).not.toHaveProperty('id');
  });
});

describe('Saved products', () => {
  it('filters by name and goes to the amount on pick', async () => {
    mockProducts.mockResolvedValue([makeProduct(), OATS]);
    const utils = await renderSheet();
    await press(utils, 'Saved products');
    expect(utils.getByText('Greek yoghurt')).toBeTruthy();

    fireEvent.changeText(utils.getByLabelText('Search saved products'), 'zzz');
    expect(utils.getByText('No product matches.')).toBeTruthy();
    fireEvent.changeText(utils.getByLabelText('Search saved products'), 'OATS');
    expect(utils.queryByText('Greek yoghurt')).toBeNull();

    await act(async () => {
      fireEvent.press(utils.getByText('Test oats'));
    });
    expect(utils.queryByLabelText('Search saved products')).toBeNull();
    fireEvent.changeText(amount(utils), '30');
    await press(utils, 'Save');

    expect(mockAdd).toHaveBeenCalledWith(expect.objectContaining({ calories: 111, grams: 30, productId: 21 }));
  });

  it('says when nothing is saved', async () => {
    const utils = await renderSheet();
    await press(utils, 'Saved products');
    expect(utils.getByText('No saved products yet.')).toBeTruthy();
  });

  it('tells the user when the products cannot be read', async () => {
    const quiet = jest.spyOn(console, 'error').mockImplementation(() => {});
    mockProducts.mockRejectedValue(new Error('db'));
    const utils = await renderSheet();
    await press(utils, 'Saved products');
    expect(Alert.alert).toHaveBeenCalledWith('Could not load products', 'The saved products could not be read.');
    quiet.mockRestore();
  });

  it('asks for ml for an ml product and saves the unit', async () => {
    mockProducts.mockResolvedValue([makeProduct({ name: 'Oat drink', unit: 'ml' })]);
    const utils = await renderSheet();
    await press(utils, 'Saved products');
    await act(async () => {
      fireEvent.press(utils.getByText('Oat drink'));
    });
    expect(utils.getByText('How much did you drink? (ml)')).toBeTruthy();
    await press(utils, 'Whole pack (500 ml)');
    await press(utils, 'Save');

    expect(mockAdd).toHaveBeenCalledWith(expect.objectContaining({ grams: 500, unit: 'ml', productId: 7 }));
  });

  it.each(['scan', 'saved list'])(
    'keeps the unit of an edited entry when its product comes from the %s',
    async (route) => {
      const nowMl = makeProduct({ unit: 'ml' });
      mockGetProduct.mockResolvedValue(makeProduct());
      mockProducts.mockResolvedValue([nowMl]);
      jest.mocked(lookupBarcode).mockResolvedValue({ kind: 'product', product: nowMl, fromMemory: true });
      const utils = await renderSheet(makeEntry());

      if (route === 'scan') {
        await act(async () => {
          scannerProps!.onBarcode('5000159407236');
        });
        await flush();
      } else {
        await press(utils, 'Saved products');
        await act(async () => {
          fireEvent.press(utils.getByText('Greek yoghurt'));
        });
      }
      expect(amount(utils).props.value).toBe('');
      fireEvent.changeText(amount(utils), '200');
      await press(utils, 'Update');

      expect(mockUpdate).toHaveBeenCalledWith(3, {
        label: 'Greek yoghurt',
        calories: 200,
        protein: 18,
        carbs: 8,
        fat: 10,
        grams: 200,
        productId: 7,
      });
    }
  );
});

describe('around the new buttons', () => {
  it('saves a typed entry as before', async () => {
    const utils = await renderSheet();
    expect(utils.getByLabelText('By weight')).toBeTruthy();
    expect(utils.getByLabelText('Saved products')).toBeTruthy();

    fireEvent.changeText(utils.getByLabelText('Label (optional)'), 'Snack');
    fireEvent.changeText(utils.getByLabelText('Calories (kcal)'), '200');
    await press(utils, 'Save');

    expect(mockAdd).toHaveBeenCalledWith({
      date: TODAY,
      label: 'Snack',
      calories: 200,
      protein: 0,
      carbs: 0,
      fat: 0,
    });
    expect(mockUpsert).not.toHaveBeenCalled();
  });

  it('returns to the typed fields on Cancel from the form and from the list', async () => {
    const utils = await renderSheet();
    await press(utils, 'By weight');
    await press(utils, 'Cancel');
    expect(utils.getByLabelText('Calories (kcal)')).toBeTruthy();
    expect(utils.queryByText('Product values per 100 g')).toBeNull();

    await press(utils, 'Saved products');
    expect(utils.queryByLabelText('Calories (kcal)')).toBeNull();
    await press(utils, 'Cancel');
    expect(utils.getByLabelText('Calories (kcal)')).toBeTruthy();
    expect(utils.queryByLabelText('Search saved products')).toBeNull();
  });

  it('brings the amount card back on Cancel from the list', async () => {
    mockGetProduct.mockResolvedValue(makeProduct({ unit: 'ml' }));
    const utils = await renderSheet(makeEntry({ unit: 'ml' }));
    fireEvent.changeText(utils.getByLabelText('How much did you drink? (ml)'), '200');

    await press(utils, 'Saved products');
    await press(utils, 'Cancel');

    expect(utils.getByText('Greek yoghurt')).toBeTruthy();
    expect(utils.getByLabelText('How much did you drink? (ml)').props.value).toBe('200');
    await press(utils, 'Update');
    expect(mockUpdate).toHaveBeenCalledWith(3, expect.objectContaining({ grams: 200, unit: 'ml', productId: 7 }));
  });

  it('keeps the list open on a day change', async () => {
    const utils = await renderSheet();
    await press(utils, 'Saved products');
    await act(async () => {
      fireEvent.press(utils.getByText('Yesterday'));
    });
    expect(utils.getByLabelText('Search saved products')).toBeTruthy();
  });

  it('closes an open dish prompt for the form and for the list', async () => {
    mockDishes.mockResolvedValue([DISH]);
    const utils = await renderSheet();

    await act(async () => {
      fireEvent.press(utils.getByText(DISH_ROW));
    });
    await press(utils, 'By weight');
    expect(utils.getByText('Product values per 100 g')).toBeTruthy();
    expect(utils.queryByLabelText('Portion size (g)')).toBeNull();
    await press(utils, 'Cancel');

    await act(async () => {
      fireEvent.press(utils.getByText(DISH_ROW));
    });
    await press(utils, 'Saved products');
    expect(utils.getByLabelText('Search saved products')).toBeTruthy();
    expect(utils.queryByLabelText('Portion size (g)')).toBeNull();
    expect(utils.queryByText('From a dish')).toBeNull();
  });

  it('closes an open dish prompt for a scan and does not bring it back', async () => {
    mockDishes.mockResolvedValue([DISH]);
    jest.mocked(lookupBarcode).mockResolvedValue({ kind: 'product', product: makeProduct(), fromMemory: true });
    const utils = await renderSheet();
    await act(async () => {
      fireEvent.press(utils.getByText(DISH_ROW));
    });
    expect(utils.getByLabelText('Portion size (g)')).toBeTruthy();

    await press(utils, 'Scan a product');
    expect(scannerProps?.visible).toBe(true);
    await act(async () => {
      scannerProps!.onBarcode('5000159407236');
    });
    await flush();

    expect(utils.getByText('Greek yoghurt')).toBeTruthy();
    expect(amount(utils)).toBeTruthy();
    expect(utils.queryByLabelText('Portion size (g)')).toBeNull();

    await press(utils, 'Cancel');
    expect(utils.getByLabelText('Calories (kcal)')).toBeTruthy();
    expect(utils.queryByLabelText('Portion size (g)')).toBeNull();
  });

  it('shows the amount, not the list, after By weight from the open list', async () => {
    const utils = await renderSheet();
    await press(utils, 'Saved products');
    await press(utils, 'By weight');
    await fillOats(utils);

    expect(amount(utils)).toBeTruthy();
    expect(utils.queryByLabelText('Search saved products')).toBeNull();
  });

  it.each(['a barcode is being looked up', 'the product form is open'])(
    'disables both buttons while %s',
    async (state) => {
      jest.mocked(lookupBarcode).mockReturnValue(new Promise(() => {}));
      const utils = await renderSheet();
      if (state === 'the product form is open') {
        await press(utils, 'By weight');
      } else {
        await act(async () => {
          scannerProps!.onBarcode('5000159407236');
        });
      }
      for (const label of ['By weight', 'Saved products']) {
        expect(utils.getByLabelText(label).props.accessibilityState.disabled).toBe(true);
      }
    }
  );

  it('disables all three buttons while editing a dish portion', async () => {
    const utils = await renderSheet(makeEntry({ product_id: null, cooked_dish_id: 5 }));
    for (const label of ['Scan a product', 'By weight', 'Saved products']) {
      expect(utils.getByLabelText(label).props.accessibilityState.disabled).toBe(true);
    }
  });
});
