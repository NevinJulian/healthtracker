import React from 'react';
import { Alert, StyleSheet, useColorScheme } from 'react-native';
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
  addDishPortion: jest.fn(),
  updateDishPortion: jest.fn(),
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
  addDishPortion,
  addFoodLogEntry,
  deleteFoodLogEntry,
  getCookedDish,
  getFoodLogForDate,
  getFoodProduct,
  listFoodProducts,
  listOpenCookedDishes,
  updateDishPortion,
  updateFoodLogEntry,
  upsertFoodProduct,
  type CookedDishDetail,
  type FoodLogEntry,
  type FoodProduct,
} from '../../db/database';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { DarkColors } from '../../theme/tokens';

const TODAY = '2026-09-19';
const BARCODE = '5000159407236';
const ROWS = ['From a dish', 'Scan a product', 'Saved products', 'By weight', 'Enter totals'];
const FIELDS = ['Label (optional)', 'Calories (kcal)', 'Protein (g)', 'Carbs (g)', 'Fat (g)'];
const AMOUNT = 'How much did you eat? (g)';

const PRODUCT: FoodProduct = {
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
};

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
const PASTA = 'Test pasta · 19 Sep · 400 g left';

function makeEntry(overrides: Partial<FoodLogEntry>): FoodLogEntry {
  return {
    id: 1,
    date: TODAY,
    label: 'Snack',
    calories: 200,
    protein: 10,
    carbs: 20,
    fat: 5,
    created_at: `${TODAY}T08:00:00.000Z`,
    grams: null,
    product_id: null,
    cooked_dish_id: null,
    ...overrides,
  };
}

const TYPED = makeEntry({});
const PRODUCT_ENTRY = makeEntry({ id: 2, label: 'Greek yoghurt', grams: 150, product_id: 7 });
const PORTION_ENTRY = makeEntry({ id: 3, label: 'Test pasta', grams: 100, cooked_dish_id: 5 });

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

async function pressText(utils: Sheet, text: string | RegExp) {
  await act(async () => {
    fireEvent.press(utils.getByText(text));
  });
  await flush();
}

async function scan(utils: Sheet) {
  await press(utils, 'Scan a product');
  await act(async () => {
    scannerProps!.onBarcode(BARCODE);
  });
  await flush();
}

function expectStart(utils: Sheet) {
  for (const row of ROWS) expect(utils.getByLabelText(row)).toBeTruthy();
  for (const label of [...FIELDS, AMOUNT, 'Portion size (g)', 'Save', 'Update', 'Delete', 'Back']) {
    expect(utils.queryByLabelText(label)).toBeNull();
  }
}

function expectNoTotalsFields(utils: Sheet) {
  for (const label of FIELDS) expect(utils.queryByLabelText(label)).toBeNull();
}

function expectNoWrites() {
  for (const write of [addFoodLogEntry, updateFoodLogEntry, deleteFoodLogEntry, addDishPortion, updateDishPortion, upsertFoodProduct]) {
    expect(write).not.toHaveBeenCalled();
  }
}

beforeEach(() => {
  jest.clearAllMocks();
  scannerProps = null;
  jest.mocked(getFoodLogForDate).mockResolvedValue([]);
  jest.mocked(getFoodProduct).mockResolvedValue(PRODUCT);
  jest.mocked(getCookedDish).mockResolvedValue(DISH);
  jest.mocked(listFoodProducts).mockResolvedValue([PRODUCT]);
  jest.mocked(listOpenCookedDishes).mockResolvedValue([DISH]);
  jest.mocked(upsertFoodProduct).mockResolvedValue(PRODUCT);
  jest.mocked(lookupBarcode).mockResolvedValue({ kind: 'product', product: PRODUCT, fromMemory: true });
  jest.mocked(addFoodLogEntry).mockResolvedValue(1);
  jest.mocked(addDishPortion).mockResolvedValue(1);
  jest.mocked(updateDishPortion).mockResolvedValue(undefined);
  jest.mocked(updateFoodLogEntry).mockResolvedValue(undefined);
  jest.mocked(deleteFoodLogEntry).mockResolvedValue(undefined);
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});

describe('each step from the start step, and Back', () => {
  it.each<[string, (utils: Sheet) => Promise<void>, (utils: Sheet) => unknown]>([
    ['the dish list', (u) => press(u, 'From a dish'), (u) => u.getByText(PASTA)],
    ['the saved products', (u) => press(u, 'Saved products'), (u) => u.getByLabelText('Search saved products')],
    ['the By weight form', (u) => press(u, 'By weight'), (u) => u.getByText('Product values per 100 g')],
    ['the amount of a scanned product', scan, (u) => u.getByLabelText(AMOUNT)],
  ])('reaches %s without totals fields', async (_name, open, shown) => {
    const utils = await renderSheet();
    expectStart(utils);

    await open(utils);
    expect(shown(utils)).toBeTruthy();
    for (const row of ROWS.slice(1)) expect(utils.queryByLabelText(row)).toBeNull();
    if (utils.queryByText('Product values per 100 g') === null) expectNoTotalsFields(utils);
    expect(utils.queryByLabelText('Label (optional)')).toBeNull();

    await press(utils, 'Back');
    expectStart(utils);
    expectNoWrites();
  });

  it('reaches the totals step, the only one with label and macro fields', async () => {
    const utils = await renderSheet();
    await press(utils, 'Enter totals');
    for (const label of FIELDS) expect(utils.getByLabelText(label)).toBeTruthy();
    fireEvent.changeText(utils.getByLabelText('Calories (kcal)'), '250');

    await press(utils, 'Back');
    expectStart(utils);
    expectNoWrites();
    await press(utils, 'Enter totals');
    expect(utils.getByLabelText('Calories (kcal)').props.value).toBe('');
  });

  it('keeps the step and the typed values of a new entry on a day chip', async () => {
    const utils = await renderSheet();
    await press(utils, 'Enter totals');
    fireEvent.changeText(utils.getByLabelText('Calories (kcal)'), '250');

    await pressText(utils, 'Yesterday');

    expect(utils.getByLabelText('Calories (kcal)').props.value).toBe('250');
  });

  it('returns from "Edit values" to the amount step with the typed amount', async () => {
    const utils = await renderSheet();
    await scan(utils);
    fireEvent.changeText(utils.getByLabelText(AMOUNT), '200');

    await press(utils, 'Edit values');
    await press(utils, 'Cancel');

    expect(utils.getByText('Greek yoghurt')).toBeTruthy();
    expect(utils.getByLabelText(AMOUNT).props.value).toBe('200');
  });

  it('leaves an edit on a day chip', async () => {
    const utils = await renderSheet(TYPED);
    await pressText(utils, 'Yesterday');

    expectStart(utils);
    expectNoWrites();
  });
});

describe('the dish list', () => {
  it.each([
    ['an ingredient', { itemCount: 0 }, 'Add an ingredient on the Dishes tab first'],
    ['a cooked weight', { cooked_weight_g: null, left_g: null }, 'Set the cooked weight on the Dishes tab first'],
    ['both', { itemCount: 0, cooked_weight_g: null, left_g: null }, 'Add an ingredient on the Dishes tab first'],
  ])('greys out a dish without %s and does not open it', async (_name, missing, reason) => {
    jest.mocked(listOpenCookedDishes).mockResolvedValue([{ ...DISH, ...missing }]);
    const utils = await renderSheet();
    await press(utils, 'From a dish');
    expect(utils.getByText('Test pasta · 19 Sep')).toBeTruthy();

    await pressText(utils, reason);

    expect(utils.getByText(reason)).toBeTruthy();
    expect(utils.queryByLabelText('Portion size (g)')).toBeNull();
    expect(utils.queryByLabelText('Change dish')).toBeNull();
    expectNoWrites();
  });

  it('says when no dish is open', async () => {
    jest.mocked(listOpenCookedDishes).mockResolvedValue([]);
    const utils = await renderSheet();
    await press(utils, 'From a dish');

    expect(utils.getByText('No open dishes. Start one on the Dishes tab.')).toBeTruthy();
  });

  it('says when the dishes cannot be read', async () => {
    const quiet = jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.mocked(listOpenCookedDishes).mockRejectedValue(new Error('db'));
    const utils = await renderSheet();
    await press(utils, 'From a dish');

    expect(utils.getByText('The dishes could not be read.')).toBeTruthy();
    expect(utils.queryByText(/No open dishes/)).toBeNull();
    quiet.mockRestore();
  });

  it('gives a new portion "Change dish" and no Back', async () => {
    const utils = await renderSheet();
    await press(utils, 'From a dish');
    await pressText(utils, PASTA);

    expect(utils.getByLabelText('Change dish')).toBeTruthy();
    expect(utils.getByLabelText('Portion size (g)')).toBeTruthy();
    expect(utils.queryByLabelText('Back')).toBeNull();
    expectNoTotalsFields(utils);
  });
});

describe('editing from the day list', () => {
  const KINDS: [string, FoodLogEntry, string, () => jest.Mock][] = [
    ['dish portion', PORTION_ENTRY, 'Portion size (g)', () => jest.mocked(updateDishPortion)],
    ['product entry', PRODUCT_ENTRY, AMOUNT, () => jest.mocked(updateFoodLogEntry)],
    ['typed entry', TYPED, 'Calories (kcal)', () => jest.mocked(updateFoodLogEntry)],
  ];
  const row = (entry: FoodLogEntry) => new RegExp(`^${entry.label} \u2014`);

  async function edit(entry: FoodLogEntry) {
    jest.mocked(getFoodLogForDate).mockResolvedValue([entry]);
    const utils = await renderSheet();
    await pressText(utils, row(entry));
    return utils;
  }

  it.each(KINDS)('opens the step of a %s with Update and Delete', async (_name, entry, field, update) => {
    const utils = await edit(entry);

    expect(utils.getByLabelText(field)).toBeTruthy();
    for (const other of ['Portion size (g)', AMOUNT, 'Calories (kcal)']) {
      if (other !== field) expect(utils.queryByLabelText(other)).toBeNull();
    }
    expect(utils.getByLabelText('Delete')).toBeTruthy();
    expect(utils.getByLabelText('Back')).toBeTruthy();
    expect(utils.queryByLabelText('Change dish')).toBeNull();
    await press(utils, 'Update');

    expect(update()).toHaveBeenCalledTimes(1);
    expect(update().mock.calls[0][0]).toBe(entry.id);
    expectStart(utils);
  });

  it.each(KINDS)('deletes a %s', async (_name, entry) => {
    const utils = await edit(entry);
    await press(utils, 'Delete');
    const buttons = jest.mocked(Alert.alert).mock.calls[0][2]!;
    await act(async () => {
      buttons.find((b) => b.text === 'Delete')!.onPress!();
    });
    await flush();

    expect(deleteFoodLogEntry).toHaveBeenCalledWith(entry.id);
    expectStart(utils);
  });

  it.each(KINDS)('leaves a %s on the same entry, on Back and on a day chip without writing', async (_name, entry) => {
    const utils = await edit(entry);

    await pressText(utils, row(entry));
    expectStart(utils);

    await pressText(utils, row(entry));
    await press(utils, 'Back');
    expectStart(utils);

    await pressText(utils, row(entry));
    await pressText(utils, 'Yesterday');
    expectStart(utils);
    expectNoWrites();
  });

  it('opens the entry the sheet was given', async () => {
    const utils = await renderSheet(PORTION_ENTRY);

    expect(utils.getByLabelText('Portion size (g)').props.value).toBe('100');
    expect(utils.getByLabelText('Update')).toBeTruthy();
  });

  it('offers no Update while the product is loading', async () => {
    jest.mocked(getFoodProduct).mockReturnValue(new Promise(() => {}));
    const utils = await edit(PRODUCT_ENTRY);

    expect(utils.getByText('Loading\u2026')).toBeTruthy();
    expect(utils.getByLabelText('Back')).toBeTruthy();
    for (const label of [...FIELDS, AMOUNT, 'Update', 'Save']) expect(utils.queryByLabelText(label)).toBeNull();
  });

  it('falls back to the totals of the entry when the product cannot be read', async () => {
    const quiet = jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.mocked(getFoodProduct).mockRejectedValue(new Error('db'));
    const utils = await edit(PRODUCT_ENTRY);

    expect(utils.getByLabelText('Label (optional)').props.value).toBe('Greek yoghurt');
    expect(utils.getByLabelText('Calories (kcal)').props.value).toBe('200');
    expect(utils.getByLabelText('Update')).toBeTruthy();
    quiet.mockRestore();
  });

  it.each([
    ['is missing', () => jest.mocked(getCookedDish).mockResolvedValue(null)],
    ['cannot be read', () => jest.mocked(getCookedDish).mockRejectedValue(new Error('db'))],
  ])('offers only Delete and Back when the dish %s', async (_name, breakDish) => {
    const quiet = jest.spyOn(console, 'error').mockImplementation(() => {});
    breakDish();
    const utils = await edit(PORTION_ENTRY);

    expect(utils.getByText('Could not load the dish.')).toBeTruthy();
    expect(utils.getByLabelText('Delete')).toBeTruthy();
    expect(utils.getByLabelText('Back')).toBeTruthy();
    for (const label of [...FIELDS, 'Portion size (g)', 'Update', 'Save']) {
      expect(utils.queryByLabelText(label)).toBeNull();
    }
    quiet.mockRestore();
  });
});

describe('results that arrive after the step changed', () => {
  const found = { kind: 'product', product: PRODUCT, fromMemory: true } as const;

  function deferred<T>() {
    let resolve: (value: T) => void = () => {};
    let reject: (err: Error) => void = () => {};
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  }

  async function settle(finish: () => void) {
    await act(async () => finish());
    await flush();
  }

  async function sheetWithTypedEntry() {
    jest.mocked(getFoodLogForDate).mockResolvedValue([TYPED]);
    return renderSheet();
  }

  it('drops a lookup result after another entry was tapped', async () => {
    const lookup = deferred<typeof found>();
    jest.mocked(lookupBarcode).mockReturnValue(lookup.promise);
    const utils = await sheetWithTypedEntry();
    await scan(utils);

    await pressText(utils, /^Snack \u2014/);
    await settle(() => lookup.resolve(found));

    expect(utils.getByLabelText('Calories (kcal)').props.value).toBe('200');
    expect(utils.getByLabelText('Update')).toBeTruthy();
    expect(utils.queryByLabelText(AMOUNT)).toBeNull();
  });

  it('drops a lookup result after an entry was tapped and left with Back', async () => {
    const lookup = deferred<typeof found>();
    jest.mocked(lookupBarcode).mockReturnValue(lookup.promise);
    const utils = await sheetWithTypedEntry();
    await scan(utils);

    await pressText(utils, /^Snack \u2014/);
    await press(utils, 'Back');
    await settle(() => lookup.resolve(found));

    expectStart(utils);
  });

  it('keeps quiet about a failed lookup after the step changed', async () => {
    const quiet = jest.spyOn(console, 'error').mockImplementation(() => {});
    const lookup = deferred<typeof found>();
    jest.mocked(lookupBarcode).mockReturnValue(lookup.promise);
    const utils = await sheetWithTypedEntry();
    await scan(utils);

    await pressText(utils, /^Snack \u2014/);
    await settle(() => lookup.reject(new Error('disk full')));

    expect(Alert.alert).not.toHaveBeenCalled();
    quiet.mockRestore();
  });

  it('drops a linked product load after Back', async () => {
    const load = deferred<FoodProduct>();
    jest.mocked(getFoodProduct).mockReturnValue(load.promise);
    const utils = await renderSheet(PRODUCT_ENTRY);

    await press(utils, 'Back');
    await settle(() => load.resolve(PRODUCT));

    expectStart(utils);
  });

  it.each<[string, (utils: Sheet) => unknown]>([
    ['From a dish', (u) => u.getByText(PASTA)],
    ['Saved products', (u) => u.getByLabelText('Search saved products')],
    ['By weight', (u) => u.getByText('Product values per 100 g')],
    ['Enter totals', (u) => u.getByLabelText('Label (optional)')],
    ['Scan a product', () => expect(scannerProps!.visible).toBe(true)],
  ])('ends a running lookup when "%s" is tapped', async (startRow, shown) => {
    const lookup = deferred<typeof found>();
    jest.mocked(lookupBarcode).mockReturnValue(lookup.promise);
    const utils = await renderSheet();
    await scan(utils);
    expect(utils.getByText('Looking up the product\u2026')).toBeTruthy();

    await press(utils, startRow);
    expect(jest.mocked(lookupBarcode).mock.calls[0][1]!.aborted).toBe(true);
    await settle(() => lookup.resolve(found));

    shown(utils);
    expect(utils.queryByText('Looking up the product\u2026')).toBeNull();
    expect(utils.queryByLabelText(AMOUNT)).toBeNull();
  });

  it('enables the start rows after an entry was opened during a lookup and left with Back', async () => {
    jest.mocked(lookupBarcode).mockReturnValue(new Promise(() => {}));
    const utils = await sheetWithTypedEntry();
    await scan(utils);

    await pressText(utils, /^Snack \u2014/);
    await press(utils, 'Back');

    expectStart(utils);
    expect(utils.queryByText('Looking up the product\u2026')).toBeNull();
    await press(utils, 'Enter totals');
    expect(utils.getByLabelText('Label (optional)')).toBeTruthy();
  });

  it('shows the product of a lookup that finishes on the start step', async () => {
    const lookup = deferred<typeof found>();
    jest.mocked(lookupBarcode).mockReturnValue(lookup.promise);
    const utils = await renderSheet();
    await scan(utils);

    await settle(() => lookup.resolve(found));

    expect(utils.getByText('Greek yoghurt')).toBeTruthy();
    expect(utils.getByLabelText(AMOUNT)).toBeTruthy();
    expect(utils.queryByText('Looking up the product\u2026')).toBeNull();
  });

  it('disables "Edit values" while a lookup runs', async () => {
    const utils = await renderSheet();
    await scan(utils);
    jest.mocked(lookupBarcode).mockReturnValue(new Promise(() => {}));

    await act(async () => {
      scannerProps!.onBarcode(BARCODE);
    });

    expect(utils.getByLabelText('Edit values').props.accessibilityState.disabled).toBe(true);
    expect(utils.getByText('Looking up the product\u2026')).toBeTruthy();
  });

  it.each(['Cancel', 'Back'])('ignores %s while "Edit values" saves, then logs the new values', async (leave) => {
    const save = deferred<FoodProduct>();
    jest.mocked(upsertFoodProduct).mockReturnValue(save.promise);
    const utils = await renderSheet();
    await scan(utils);
    await press(utils, 'Edit values');
    fireEvent.changeText(utils.getByLabelText('Calories (kcal)'), '250');
    await press(utils, 'Save product');

    await press(utils, leave);
    expect(utils.getByText('Product values per 100 g')).toBeTruthy();
    await settle(() => save.resolve({ ...PRODUCT, kcal_100g: 250 }));

    expect(utils.getByText(/^Per 100 g: 250 kcal/)).toBeTruthy();
    fireEvent.changeText(utils.getByLabelText(AMOUNT), '200');
    await press(utils, 'Save');
    expect(addFoodLogEntry).toHaveBeenCalledWith(expect.objectContaining({ calories: 500, grams: 200 }));
  });

  it('ignores a day list tap while a product save runs', async () => {
    const save = deferred<FoodProduct>();
    jest.mocked(upsertFoodProduct).mockReturnValue(save.promise);
    const utils = await sheetWithTypedEntry();
    await scan(utils);
    await press(utils, 'Edit values');
    await press(utils, 'Save product');

    await pressText(utils, /^Snack \u2014/);
    await settle(() => save.resolve(PRODUCT));

    expect(utils.getByLabelText(AMOUNT)).toBeTruthy();
  });

  it('lets Cancel leave "Edit values" after a failed save', async () => {
    const quiet = jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.mocked(upsertFoodProduct).mockRejectedValue(new Error('db'));
    const utils = await renderSheet();
    await scan(utils);
    await press(utils, 'Edit values');
    await press(utils, 'Save product');

    await press(utils, 'Cancel');

    expect(utils.getByLabelText(AMOUNT)).toBeTruthy();
    quiet.mockRestore();
  });

  it('stays on the start step when a product save finishes after a day chip left the edit', async () => {
    const save = deferred<FoodProduct>();
    jest.mocked(upsertFoodProduct).mockReturnValue(save.promise);
    const utils = await renderSheet(PRODUCT_ENTRY);
    await press(utils, 'Edit values');
    await press(utils, 'Save product');

    await pressText(utils, 'Yesterday');
    await settle(() => save.resolve(PRODUCT));

    expectStart(utils);
  });

  it('stays on the tapped entry when a dish portion save finishes late', async () => {
    const save = deferred<number>();
    jest.mocked(addDishPortion).mockReturnValue(save.promise);
    const utils = await sheetWithTypedEntry();
    await press(utils, 'From a dish');
    await pressText(utils, PASTA);
    fireEvent.changeText(utils.getByLabelText('Portion size (g)'), '100');
    await press(utils, 'Save');

    await pressText(utils, /^Snack \u2014/);
    await settle(() => save.resolve(1));

    expect(utils.getByLabelText('Update')).toBeTruthy();
    expect(utils.getByLabelText('Calories (kcal)').props.value).toBe('200');
  });

  it('ignores "Edit values" while a new amount is being saved', async () => {
    const save = deferred<number>();
    jest.mocked(addFoodLogEntry).mockReturnValue(save.promise);
    const utils = await renderSheet();
    await scan(utils);
    fireEvent.changeText(utils.getByLabelText(AMOUNT), '150');
    await press(utils, 'Save');

    await press(utils, 'Edit values');
    expect(utils.queryByText('Product values per 100 g')).toBeNull();

    await settle(() => save.resolve(2));
    expectStart(utils);
    expect(addFoodLogEntry).toHaveBeenCalledTimes(1);
  });

  it('keeps the new step and its typed values when a delete finishes late', async () => {
    const remove = deferred<void>();
    jest.mocked(deleteFoodLogEntry).mockReturnValue(remove.promise);
    const utils = await renderSheet(TYPED);
    await press(utils, 'Delete');
    const buttons = jest.mocked(Alert.alert).mock.calls[0][2]!;
    await act(async () => {
      buttons.find((b) => b.text === 'Delete')!.onPress!();
    });

    await pressText(utils, 'Yesterday');
    await press(utils, 'Enter totals');
    fireEvent.changeText(utils.getByLabelText('Calories (kcal)'), '250');
    await settle(() => remove.resolve());

    expect(utils.getByLabelText('Calories (kcal)').props.value).toBe('250');
  });

  it.each(['Update', 'Delete'])('ignores Back and day list taps while %s runs', async (action) => {
    const write = deferred<void>();
    jest.mocked(updateFoodLogEntry).mockReturnValue(write.promise);
    jest.mocked(deleteFoodLogEntry).mockReturnValue(write.promise);
    const other = makeEntry({ id: 4, label: 'Apple', calories: 80 });
    jest.mocked(getFoodLogForDate).mockResolvedValue([TYPED, other]);
    const utils = await renderSheet(TYPED);
    await press(utils, action);
    if (action === 'Delete') {
      const buttons = jest.mocked(Alert.alert).mock.calls[0][2]!;
      await act(async () => {
        buttons.find((b) => b.text === 'Delete')!.onPress!();
      });
    }

    await press(utils, 'Back');
    await pressText(utils, /^Snack \u2014/);
    await pressText(utils, /^Apple \u2014/);
    expect(utils.getByLabelText('Calories (kcal)').props.value).toBe('200');

    await settle(() => write.resolve());
    expectStart(utils);
    await pressText(utils, /^Apple \u2014/);
    expect(utils.getByLabelText('Calories (kcal)').props.value).toBe('80');
  });

  it('lists the selected day when the day changes before a save ends', async () => {
    const save = deferred<number>();
    jest.mocked(addFoodLogEntry).mockReturnValue(save.promise);
    const apple = makeEntry({ id: 4, label: 'Apple', date: '2026-09-18' });
    jest.mocked(getFoodLogForDate).mockImplementation(async (date) => (date === TODAY ? [TYPED] : [apple]));
    const utils = await renderSheet();
    await press(utils, 'Enter totals');
    fireEvent.changeText(utils.getByLabelText('Calories (kcal)'), '250');
    await press(utils, 'Save');

    await pressText(utils, 'Yesterday');
    await settle(() => save.resolve(2));

    expect(addFoodLogEntry).toHaveBeenCalledWith(expect.objectContaining({ date: TODAY }));
    expect(utils.getByText(/^Apple \u2014/)).toBeTruthy();
    expect(utils.queryByText(/^Snack \u2014/)).toBeNull();
  });

  it('drops the reload after a save when the day changes before it ends', async () => {
    const reload = deferred<FoodLogEntry[]>();
    const apple = makeEntry({ id: 4, label: 'Apple', date: '2026-09-18' });
    const utils = await renderSheet();
    await press(utils, 'Enter totals');
    fireEvent.changeText(utils.getByLabelText('Calories (kcal)'), '250');
    jest.mocked(getFoodLogForDate).mockImplementation((date) =>
      date === TODAY ? reload.promise : Promise.resolve([apple])
    );
    await press(utils, 'Save');

    await pressText(utils, 'Yesterday');
    await settle(() => reload.resolve([TYPED]));

    expect(utils.getByText(/^Apple \u2014/)).toBeTruthy();
    expect(utils.queryByText(/^Snack \u2014/)).toBeNull();
  });

  it('lets Back leave an edit after a failed update', async () => {
    const quiet = jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.mocked(updateFoodLogEntry).mockRejectedValue(new Error('db'));
    const utils = await renderSheet(TYPED);
    await press(utils, 'Update');

    await press(utils, 'Back');

    expectStart(utils);
    quiet.mockRestore();
  });

  it('stays on the tapped entry when a save finishes late', async () => {
    const save = deferred<number>();
    jest.mocked(addFoodLogEntry).mockReturnValue(save.promise);
    const utils = await sheetWithTypedEntry();
    await press(utils, 'Enter totals');
    fireEvent.changeText(utils.getByLabelText('Calories (kcal)'), '250');
    await press(utils, 'Save');

    await pressText(utils, /^Snack \u2014/);
    await settle(() => save.resolve(2));

    expect(utils.getByLabelText('Update')).toBeTruthy();
    expect(utils.getByLabelText('Calories (kcal)').props.value).toBe('200');
  });
});

describe('dark mode', () => {
  beforeEach(() => {
    jest.mocked(useColorScheme).mockReturnValue('dark');
  });

  afterEach(() => {
    jest.mocked(useColorScheme).mockReset();
  });

  it('colours an entry of the day from the dark palette', async () => {
    jest.mocked(getFoodLogForDate).mockResolvedValue([makeEntry({})]);
    const utils = render(
      <QuickAddSheet visible today={TODAY} entry={null} onClose={jest.fn()} onChanged={jest.fn()} />,
      { wrapper: ThemeProvider }
    );
    await act(async () => {});

    expect(StyleSheet.flatten(utils.getByText(/^Snack/).props.style).color).toBe(DarkColors.textPrimary);
  });
});
