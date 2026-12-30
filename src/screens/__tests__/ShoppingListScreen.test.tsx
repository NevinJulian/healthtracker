import { StyleSheet, useColorScheme } from 'react-native';
import { render, waitFor } from '@testing-library/react-native';

jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (callback: () => void | (() => void)) => {
    const { useEffect } = require('react');
    useEffect(callback, []);
  },
}));

jest.mock('../../db/database', () => ({
  getShoppingListItems: jest.fn().mockResolvedValue([]),
  toggleShoppingListItem: jest.fn().mockResolvedValue(undefined),
  clearCompletedShoppingList: jest.fn().mockResolvedValue(undefined),
}));

import ShoppingListScreen from '../ShoppingListScreen';
import { getShoppingListItems, ShoppingListItem } from '../../db/database';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { DarkColors } from '../../theme/tokens';

const mockGetItems = jest.mocked(getShoppingListItems);

function item(id: number, name: string, is_checked = false, total_quantity = 2): ShoppingListItem {
  return { id, ingredient_name: name, total_quantity, unit: 'g', is_checked };
}

const SECTION_TITLES = [
  'Produce',
  'Meat and fish',
  'Dairy and eggs',
  'Bakery',
  'Pantry',
  'Tins and jars',
  'Frozen',
  'Spices and oils',
  'Drinks',
  'Other',
];

function textsInOrder(root: ReturnType<typeof render>, wanted: string[]): string[] {
  return root
    .getAllByText(/./)
    .map((node) => node.props.children)
    .filter((child): child is string => typeof child === 'string' && wanted.includes(child));
}

describe('ShoppingListScreen', () => {
  beforeEach(() => {
    mockGetItems.mockReset();
  });

  it('shows section headers in aisle order with title-case text', async () => {
    mockGetItems.mockResolvedValue([
      item(1, 'xyzzy'),
      item(2, 'Sparkling water'),
      item(3, 'Chicken breast'),
      item(4, 'Onion'),
      item(5, 'Olive oil'),
    ]);
    const view = render(<ShoppingListScreen />);
    await waitFor(() => expect(view.getByText('Onion')).toBeTruthy());

    expect(textsInOrder(view, SECTION_TITLES)).toEqual([
      'Produce',
      'Meat and fish',
      'Spices and oils',
      'Drinks',
      'Other',
    ]);
  });

  it('shows the counts and the clear action, and leaves the title to the navigation header', async () => {
    mockGetItems.mockResolvedValue([item(1, 'Onion'), item(2, 'Milk', true)]);
    const view = render(<ShoppingListScreen />);

    expect(await view.findByText('2 items · 1 done')).toBeTruthy();
    expect(view.getByLabelText('Clear done')).toBeTruthy();
    expect(view.queryByText('Shopping')).toBeNull();
  });

  it('omits sections with no items', async () => {
    mockGetItems.mockResolvedValue([item(1, 'Onion')]);
    const view = render(<ShoppingListScreen />);
    await waitFor(() => expect(view.getByText('Onion')).toBeTruthy());

    expect(textsInOrder(view, SECTION_TITLES)).toEqual(['Produce']);
  });

  it('sorts items alphabetically inside a section with checked items last', async () => {
    mockGetItems.mockResolvedValue([
      item(1, 'Spinach'),
      item(2, 'Avocado', true),
      item(3, 'Carrot, grated'),
      item(4, 'Onion'),
      item(5, 'Banana', true),
    ]);
    const view = render(<ShoppingListScreen />);
    await waitFor(() => expect(view.getByText('Onion')).toBeTruthy());

    expect(
      textsInOrder(view, ['Spinach', 'Avocado', 'Carrot, grated', 'Onion', 'Banana'])
    ).toEqual(['Carrot, grated', 'Onion', 'Spinach', 'Avocado', 'Banana']);
  });
});

describe('ShoppingListScreen quantities', () => {
  it('shows a merged amount with its stored decimals', async () => {
    mockGetItems.mockReset();
    mockGetItems.mockResolvedValue([
      { id: 1, ingredient_name: 'Milk', total_quantity: 1.25, unit: 'l', is_checked: false },
    ]);
    const view = render(<ShoppingListScreen />);
    await waitFor(() => expect(view.getByText('Milk')).toBeTruthy());

    expect(view.getByText('1.25 l')).toBeTruthy();
  });

  it('shows only the name for a name-only line', async () => {
    mockGetItems.mockReset();
    mockGetItems.mockResolvedValue([item(1, 'Salt', false, 0), item(2, 'Onion')]);
    const view = render(<ShoppingListScreen />);
    await waitFor(() => expect(view.getByText('Salt')).toBeTruthy());

    expect(view.queryByText('0 g')).toBeNull();
    expect(view.queryByText('0')).toBeNull();
    expect(view.getByText('2 g')).toBeTruthy();
  });
});

describe('dark mode', () => {
  beforeEach(() => {
    jest.mocked(useColorScheme).mockReturnValue('dark');
  });

  afterEach(() => {
    jest.mocked(useColorScheme).mockReset();
  });

  it('colours an item name from the dark palette', async () => {
    mockGetItems.mockReset();
    mockGetItems.mockResolvedValue([item(1, 'Onion')]);
    const view = render(<ShoppingListScreen />, { wrapper: ThemeProvider });
    await waitFor(() => expect(view.getByText('Onion')).toBeTruthy());

    expect(StyleSheet.flatten(view.getByText('Onion').props.style).color).toBe(DarkColors.textPrimary);
  });
});
