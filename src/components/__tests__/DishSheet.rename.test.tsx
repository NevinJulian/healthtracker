import React, { useCallback, useEffect, useState } from 'react';
import { Alert, StyleSheet, useColorScheme } from 'react-native';
import { act, fireEvent, render } from '@testing-library/react-native';

type Row = { id: number; name: string; cooked_on: string; cooked_weight_g: number | null; done: boolean };
const initialRow: Row = { id: 5, name: 'Dish', cooked_on: '2026-09-19', cooked_weight_g: 500, done: false };
const mockStore: { row: Row } = { row: { ...initialRow } };
let mockPending: { resolve: () => void; name: string }[] = [];
const mockDetail = (r: Row) => ({
  ...r,
  created_at: 'x',
  items: [],
  totals: { calories: 0, protein: 0, carbs: 0, fat: 0 },
  portionCount: 0,
  itemCount: 0,
  locked: false,
  left_g: r.cooked_weight_g,
});
jest.mock('../../db/database', () => ({
  ...jest.requireActual('../../db/database'),
  getCookedDish: jest.fn(async () => mockDetail(mockStore.row)),
  listOpenCookedDishes: jest.fn(async () => (mockStore.row.done ? [] : [mockDetail(mockStore.row)])),
  updateCookedDish: jest.fn(
    (_id: number, input: { name: string }) =>
      new Promise<void>((resolve) => {
        mockPending.push({
          name: input.name,
          resolve: () => {
            mockStore.row = { ...mockStore.row, name: input.name };
            resolve();
          },
        });
      })
  ),
}));
jest.mock('../AddIngredientSheet', () => ({ __esModule: true, default: () => null }));
import DishesTab from '../DishesTab';
import DishSheet from '../DishSheet';
import { getCookedDish, listOpenCookedDishes, updateCookedDish, type CookedDishSummary } from '../../db/database';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { DarkColors } from '../../theme/tokens';

function Host() {
  const [dishes, setDishes] = useState<CookedDishSummary[]>([]);
  const [open, setOpen] = useState(false);
  const load = useCallback(async () => setDishes(await listOpenCookedDishes()), []);
  useEffect(() => {
    void load();
  }, [load]);
  return (
    <>
      <DishesTab dishes={dishes} onNew={() => {}} onOpen={() => setOpen(true)} />
      {open && <DishSheet visible dishId={5} today="2026-09-19" onClose={() => setOpen(false)} onChanged={load} />}
    </>
  );
}
async function openAndRename(rename = true) {
  const utils = render(<Host />);
  await act(async () => {});
  await act(async () => {
    fireEvent.press(utils.getByText(/^Dish · /));
  });
  if (rename) fireEvent.changeText(utils.getByLabelText('Dish name'), 'Chili');
  return utils;
}
const flush = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
const resolveAll = async () => {
  while (mockPending.length) {
    mockPending.shift()!.resolve();
    await flush();
  }
};
const unchangedExceptName = () => {
  const { name: _name, ...rest } = mockStore.row;
  const { name: _initial, ...expected } = initialRow;
  expect(rest).toEqual(expected);
};
beforeEach(() => {
  mockStore.row = { ...initialRow };
  mockPending = [];
  jest.mocked(updateCookedDish).mockClear();
});

it('(a) Close pressed while the end-editing save is running', async () => {
  const utils = await openAndRename();
  await act(async () => {
    fireEvent(utils.getByLabelText('Dish name'), 'endEditing');
  });
  await act(async () => {
    fireEvent.press(utils.getByLabelText('Close'));
  });
  await resolveAll();
  await flush();
  expect(utils.queryByLabelText('Close')).toBeNull();
  expect(updateCookedDish).toHaveBeenCalledTimes(1);
  expect(utils.getByText(/^Chili · 19 Sep · 0 kcal · 500 g left$/)).toBeTruthy();
  unchangedExceptName();
});

it('(b) end-editing fires after Close', async () => {
  const utils = await openAndRename();
  await act(async () => {
    fireEvent.press(utils.getByLabelText('Close'));
  });
  await act(async () => {
    fireEvent(utils.getByLabelText('Dish name'), 'endEditing');
  });
  await resolveAll();
  await flush();
  expect(utils.queryByLabelText('Close')).toBeNull();
  expect(updateCookedDish).toHaveBeenCalledTimes(1);
  expect(utils.getByText(/^Chili · 19 Sep · 0 kcal · 500 g left$/)).toBeTruthy();
  unchangedExceptName();
});

it('Close with no name change writes nothing and closes', async () => {
  const utils = await openAndRename(false);
  await act(async () => {
    fireEvent.press(utils.getByLabelText('Close'));
  });
  await flush();
  expect(utils.queryByLabelText('Close')).toBeNull();
  expect(updateCookedDish).not.toHaveBeenCalled();
  expect(utils.getByText(/^Dish · 19 Sep/)).toBeTruthy();
});

const pressClose = async (utils: ReturnType<typeof render>) => {
  await act(async () => {
    fireEvent.press(utils.getByLabelText('Close'));
  });
  await flush();
};

it('Close while the dish is still loading writes nothing and closes', async () => {
  mockStore.row = { ...initialRow, name: 'Chili', cooked_on: '2026-09-16' };
  let finishLoad!: () => void;
  jest.mocked(getCookedDish).mockImplementationOnce(
    () => new Promise((resolve) => (finishLoad = () => resolve(mockDetail(mockStore.row))))
  );
  const onClose = jest.fn();
  const utils = render(<DishSheet visible dishId={5} today="2026-09-19" onClose={onClose} onChanged={jest.fn()} />);

  await pressClose(utils);
  expect(onClose).toHaveBeenCalledTimes(1);
  await act(async () => finishLoad());
  await flush();

  expect(updateCookedDish).not.toHaveBeenCalled();
});

it('closes an unchanged dish when the database cannot be read', async () => {
  const utils = await openAndRename(false);
  const read = jest.mocked(getCookedDish);
  const readable = read.getMockImplementation()!;
  read.mockRejectedValue(new Error('disk I/O error'));

  await pressClose(utils);
  read.mockImplementation(readable);

  expect(utils.queryByLabelText('Close')).toBeNull();
  expect(updateCookedDish).not.toHaveBeenCalled();
});

it('Close saves a date whose own save failed', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const error = jest.spyOn(console, 'error').mockImplementation(() => {});
  const utils = await openAndRename(false);
  jest.mocked(updateCookedDish).mockRejectedValueOnce(new Error('database is locked'));
  await act(async () => {
    fireEvent.press(utils.getByText('Yesterday'));
  });
  await flush();

  await pressClose(utils);
  await resolveAll();

  expect(updateCookedDish).toHaveBeenLastCalledWith(5, { name: 'Dish', cookedOn: '2026-09-18' });
  expect(updateCookedDish).toHaveBeenCalledTimes(2);
  expect(utils.queryByLabelText('Close')).toBeNull();
  alert.mockRestore();
  error.mockRestore();
});

describe('dark mode', () => {
  beforeEach(() => {
    jest.mocked(useColorScheme).mockReturnValue('dark');
  });

  afterEach(() => {
    jest.mocked(useColorScheme).mockReset();
  });

  it('colours the dish row and the name input from the dark palette', async () => {
    const utils = render(<Host />, { wrapper: ThemeProvider });
    await act(async () => {});
    expect(StyleSheet.flatten(utils.getByText(/^Dish · /).props.style).color).toBe(DarkColors.textPrimary);

    await act(async () => {
      fireEvent.press(utils.getByText(/^Dish · /));
    });
    expect(StyleSheet.flatten(utils.getByLabelText('Dish name').props.style).color).toBe(DarkColors.textPrimary);
  });
});
