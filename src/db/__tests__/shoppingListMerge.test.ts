import { createSqljsDb } from '../testHelpers/sqljsExpoAdapter';

type DatabaseModule = typeof import('../database');

function loadFreshDatabaseModule(): DatabaseModule {
  jest.resetModules();
  jest.doMock('expo-sqlite', () => ({
    openDatabaseAsync: async () => createSqljsDb(),
    deleteDatabaseAsync: async () => {},
    SQLiteDatabase: class {},
  }));
  return require('../database') as DatabaseModule;
}

async function freshDb(): Promise<DatabaseModule> {
  const db = loadFreshDatabaseModule();
  await db.initDatabase();
  return db;
}

describe('shopping list merge on add', () => {
  afterEach(() => {
    jest.dontMock('expo-sqlite');
  });

  it('merges the same ingredient with a different qualifier into the first line', async () => {
    const db = await freshDb();
    await db.addShoppingListItem('Onion, diced', 1, 'whole');
    await db.addShoppingListItem('onion, chopped', 2, 'whole');

    const rows = await db.getShoppingListItems();
    expect(rows).toHaveLength(1);
    expect(rows[0].ingredient_name).toBe('Onion, diced');
    expect(rows[0].total_quantity).toBe(3);
    expect(rows[0].unit).toBe('whole');
  });

  it('keeps names that differ only after a comma inside brackets on separate lines', async () => {
    const db = await freshDb();
    await db.addShoppingListItem('Spelt pasta (Dinkel-Pasta, penne)', 320, 'g');
    await db.addShoppingListItem('Spelt pasta (Dinkel-Pasta, rigatoni)', 400, 'g');

    const rows = await db.getShoppingListItems();
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.total_quantity).sort((a, b) => a - b)).toEqual([320, 400]);
  });

  it('keeps names that differ only after a decimal comma on separate lines', async () => {
    const db = await freshDb();
    await db.addShoppingListItem('1,5% Milk', 500, 'g');
    await db.addShoppingListItem('1,5% Joghurt', 200, 'g');

    const rows = await db.getShoppingListItems();
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.ingredient_name === '1,5% Milk')?.total_quantity).toBe(500);
    expect(rows.find((r) => r.ingredient_name === '1,5% Joghurt')?.total_quantity).toBe(200);
  });

  it('merges g and kg into the unit of the existing line', async () => {
    const db = await freshDb();
    await db.addShoppingListItem('Flour', 500, 'g');
    await db.addShoppingListItem('Flour', 0.5, 'kg');

    const rows = await db.getShoppingListItems();
    expect(rows).toHaveLength(1);
    expect(rows[0].total_quantity).toBe(1000);
    expect(rows[0].unit).toBe('g');
  });

  it('merges l and ml into the unit of the existing line', async () => {
    const db = await freshDb();
    await db.addShoppingListItem('Milk', 1, 'l');
    await db.addShoppingListItem('Milk', 250, 'ml');

    const rows = await db.getShoppingListItems();
    expect(rows).toHaveLength(1);
    expect(rows[0].total_quantity).toBe(1.25);
    expect(rows[0].unit).toBe('l');
  });

  it('keeps incompatible units on separate lines', async () => {
    const db = await freshDb();
    await db.addShoppingListItem('Stock', 200, 'g');
    await db.addShoppingListItem('Stock', 100, 'ml');
    await db.addShoppingListItem('Onion', 2, 'whole');
    await db.addShoppingListItem('Onion', 150, 'g');

    const rows = await db.getShoppingListItems();
    expect(rows).toHaveLength(4);
  });

  it('never merges into a checked line', async () => {
    const db = await freshDb();
    await db.addShoppingListItem('Butter', 100, 'g');
    const [first] = await db.getShoppingListItems();
    await db.toggleShoppingListItem(first.id, true);
    await db.addShoppingListItem('Butter', 50, 'g');

    const rows = await db.getShoppingListItems();
    expect(rows).toHaveLength(2);
    const checked = rows.find((r) => r.is_checked);
    const open = rows.find((r) => !r.is_checked);
    expect(checked?.total_quantity).toBe(100);
    expect(open?.total_quantity).toBe(50);
  });

  it('adds to the lowest-id unchecked line when pre-existing duplicates exist', async () => {
    const db = await freshDb();
    const raw = db.getDatabase();
    await raw.runAsync(
      'INSERT INTO shopping_list (ingredient_name, total_quantity, unit, is_checked) VALUES (?, ?, ?, 0)',
      ['Rice', 100, 'g']
    );
    await raw.runAsync(
      'INSERT INTO shopping_list (ingredient_name, total_quantity, unit, is_checked) VALUES (?, ?, ?, 0)',
      ['Rice', 200, 'g']
    );
    await db.addShoppingListItem('Rice', 10, 'g');

    const rows = await db.getShoppingListItems();
    expect(rows).toHaveLength(2);
    const byQty = rows.map((r) => r.total_quantity).sort((a, b) => a - b);
    expect(byQty).toEqual([110, 200]);
  });

  it.each([
    ['Onion', 'Onions'],
    ['Egg', 'Eggs'],
    ['Tomato', 'Tomatoes'],
    ['Berry', 'Berries'],
  ])('merges "%s" and "%s" into one line with the first name', async (first, second) => {
    const db = await freshDb();
    await db.addShoppingListItem(first, 1, 'whole');
    await db.addShoppingListItem(second, 1, 'whole');

    const rows = await db.getShoppingListItems();
    expect(rows).toHaveLength(1);
    expect(rows[0].ingredient_name).toBe(first);
    expect(rows[0].total_quantity).toBe(2);
  });

  it.each([
    ['Pepper', 0, 'Peppers', 2],
    ['Peppers', 2, 'Pepper', 0],
    ['Pepper', 1, 'Peppers', 2],
    ['Peppers', 2, 'Pepper', 1],
    ['Pepper', 0, 'Peppers', 0],
    ['Peppers', 0, 'Pepper', 0],
  ])('keeps "%s" (%d) and "%s" (%d) on two lines', async (first, firstQty, second, secondQty) => {
    const db = await freshDb();
    await db.addShoppingListItem(first, firstQty, 'whole');
    await db.addShoppingListItem(second, secondQty, 'whole');

    const rows = await db.getShoppingListItems();
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.ingredient_name === first)?.total_quantity).toBe(firstQty);
    expect(rows.find((r) => r.ingredient_name === second)?.total_quantity).toBe(secondQty);
  });

  it('merges "Red bell peppers" into "Red bell pepper"', async () => {
    const db = await freshDb();
    await db.addShoppingListItem('Red bell pepper', 1, 'whole');
    await db.addShoppingListItem('Red bell peppers', 4, 'whole');

    const rows = await db.getShoppingListItems();
    expect(rows).toHaveLength(1);
    expect(rows[0].total_quantity).toBe(5);
  });

  it('keeps singular and plural on separate lines when the units cannot be combined', async () => {
    const db = await freshDb();
    await db.addShoppingListItem('Onion', 1, 'whole');
    await db.addShoppingListItem('Onions', 150, 'g');

    expect(await db.getShoppingListItems()).toHaveLength(2);
  });

  it('merges items of one recipe that share a key', async () => {
    const db = await freshDb();
    await db.addRecipeToShoppingList(
      [
        { name: 'Olive oil', quantity: 10, unit: 'ml' },
        { name: 'Garlic cloves, minced', quantity: 3, unit: 'whole' },
        { name: 'Olive oil (for roasting garlic)', quantity: 5, unit: 'ml' },
        { name: 'olive oil', quantity: 5, unit: 'ml' },
      ],
      'r001',
      2
    );

    const rows = await db.getShoppingListItems();
    expect(rows).toHaveLength(3);
    const oil = rows.find((r) => r.ingredient_name === 'Olive oil');
    expect(oil?.total_quantity).toBe(15);
  });

  it('merges a recipe ingredient into a line added earlier', async () => {
    const db = await freshDb();
    await db.addShoppingListItem('Garlic cloves, minced', 3, 'whole');
    await db.addRecipeToShoppingList(
      [{ name: 'Garlic cloves, whole', quantity: 2, unit: 'whole' }],
      'r001',
      1
    );

    const rows = await db.getShoppingListItems();
    expect(rows).toHaveLength(1);
    expect(rows[0].total_quantity).toBe(5);
  });

  it('rounds merged quantities to three decimals', async () => {
    const db = await freshDb();
    await db.addShoppingListItem('Cumin', 0.1, 'tsp');
    await db.addShoppingListItem('Cumin', 0.2, 'tsp');

    const rows = await db.getShoppingListItems();
    expect(rows).toHaveLength(1);
    expect(rows[0].total_quantity).toBe(0.3);
  });
});

describe('shopping list merge edge cases', () => {
  afterEach(() => {
    jest.dontMock('expo-sqlite');
  });

  it.each(['constructor', '__proto__'])(
    'merges the same name with the unit "%s" into a finite sum',
    async (unit) => {
      const db = await freshDb();
      await db.addShoppingListItem('Thing', 1, unit);
      await db.addShoppingListItem('Thing', 2, unit);

      const rows = await db.getShoppingListItems();
      expect(rows).toHaveLength(1);
      expect(rows[0].total_quantity).toBe(3);
      expect(rows[0].unit).toBe(unit);
    }
  );

  it('adds a new line when the merged sum would overflow, leaving the first line unchanged', async () => {
    const db = await freshDb();
    await db.addShoppingListItem('Rice', 1e308, 'g');
    await db.addShoppingListItem('Rice', 1e308, 'g');

    const rows = await db.getShoppingListItems();
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.total_quantity)).toEqual([1e308, 1e308]);
  });

  it('adds a new line when a unit conversion would overflow', async () => {
    const db = await freshDb();
    await db.addShoppingListItem('Rice', 1, 'g');
    await db.addShoppingListItem('Rice', 1e306, 'kg');

    const rows = await db.getShoppingListItems();
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.unit === 'g')?.total_quantity).toBe(1);
  });

  it('never changes an existing line for a non-finite quantity', async () => {
    const db = await freshDb();
    await db.addShoppingListItem('Rice', 100, 'g');
    await db.addShoppingListItem('Rice', Infinity, 'g').catch(() => undefined);
    await db.addShoppingListItem('Rice', NaN, 'g').catch(() => undefined);

    const rows = await db.getShoppingListItems();
    const first = rows.find((r) => r.id === Math.min(...rows.map((x) => x.id)));
    expect(first?.total_quantity).toBe(100);
  });
});

describe('shopping list name-only lines', () => {
  afterEach(() => {
    jest.dontMock('expo-sqlite');
  });

  it('adds one name-only line and ignores further name-only adds, whatever the unit', async () => {
    const db = await freshDb();
    await db.addShoppingListItem('Salt', 0, 'g');
    await db.addShoppingListItem('Salt', 0, 'g');
    await db.addShoppingListItem('Salt', 0, 'pinch');

    const rows = await db.getShoppingListItems();
    expect(rows).toHaveLength(1);
    expect(rows[0].total_quantity).toBe(0);
  });

  it('adds nothing when a name-only item meets an open line with an amount in another unit', async () => {
    const db = await freshDb();
    await db.addShoppingListItem('Salt', 5, 'g');
    await db.addShoppingListItem('Salt', 0, 'pinch');

    const rows = await db.getShoppingListItems();
    expect(rows).toHaveLength(1);
    expect(rows[0].total_quantity).toBe(5);
    expect(rows[0].unit).toBe('g');
  });

  it('gives an open name-only line the amount and unit of an item that has an amount', async () => {
    const db = await freshDb();
    await db.addShoppingListItem('Salt', 0, 'pinch');
    await db.addShoppingListItem('Salt', 200, 'g');

    const rows = await db.getShoppingListItems();
    expect(rows).toHaveLength(1);
    expect(rows[0].total_quantity).toBe(200);
    expect(rows[0].unit).toBe('g');
  });

  it('takes an amount in any unit onto an open name-only line', async () => {
    const db = await freshDb();
    await db.addShoppingListItem('Salt', 0, 'g');
    await db.addShoppingListItem('Salt', 3, 'pinch');

    const rows = await db.getShoppingListItems();
    expect(rows).toHaveLength(1);
    expect(rows[0].total_quantity).toBe(3);
    expect(rows[0].unit).toBe('pinch');
  });

  it('adds a new name-only line beside a checked line and leaves the checked line alone', async () => {
    const db = await freshDb();
    await db.addShoppingListItem('Salt', 0, 'g');
    const [first] = await db.getShoppingListItems();
    await db.toggleShoppingListItem(first.id, true);
    await db.addShoppingListItem('Salt', 0, 'g');

    const rows = await db.getShoppingListItems();
    expect(rows).toHaveLength(2);
    expect(rows.filter((r) => r.is_checked)).toHaveLength(1);
    expect(rows.find((r) => r.id === first.id)?.total_quantity).toBe(0);
  });

  it('adds a new line for an amount beside a checked name-only line', async () => {
    const db = await freshDb();
    await db.addShoppingListItem('Salt', 0, 'g');
    const [first] = await db.getShoppingListItems();
    await db.toggleShoppingListItem(first.id, true);
    await db.addShoppingListItem('Salt', 100, 'g');

    const rows = await db.getShoppingListItems();
    expect(rows).toHaveLength(2);
    const checked = rows.find((r) => r.id === first.id);
    expect(checked?.is_checked).toBe(true);
    expect(checked?.total_quantity).toBe(0);
    expect(rows.find((r) => !r.is_checked)?.total_quantity).toBe(100);
  });
});
