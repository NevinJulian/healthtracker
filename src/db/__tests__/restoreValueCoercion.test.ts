import { createSqljsDb } from '../testHelpers/sqljsExpoAdapter';

type DatabaseModule = typeof import('../database');

async function freshDb(): Promise<DatabaseModule> {
  jest.resetModules();
  jest.doMock('expo-sqlite', () => ({
    openDatabaseAsync: async () => createSqljsDb(),
    deleteDatabaseAsync: async () => {},
    SQLiteDatabase: class {},
  }));
  const db = require('../database') as DatabaseModule;
  await db.initDatabase();
  return db;
}

const macros = { kcal_100g: 100, protein_100g: 10, carbs_100g: 10, fat_100g: 1 };

describe('restoreFromPayload() value coercion', () => {
  afterEach(() => {
    jest.dontMock('expo-sqlite');
  });

  it.each([
    ['yes', 1],
    [2, 1],
    [-1, 1],
    [1, 1],
    [null, 0],
    [0, 0],
    ['0', 0],
    ['', 0],
  ])('restores is_consumed %j as %i', async (stored, expected) => {
    const db = await freshDb();

    await db.restoreFromPayload(
      {
        weekly_meal_plan: [
          { id: 1, date: '2024-06-01', meal_type: 'lunch', recipe_id: 'r001', is_consumed: stored },
        ],
      },
      44
    );

    const row = await db.getDatabase().getFirstAsync('SELECT is_consumed FROM weekly_meal_plan');
    expect(row).toEqual({ is_consumed: expected });
  });

  it.each([
    ['ml', 'ml', 'ml'],
    ['g', 'g', 'g'],
    ['kg', 'g', 'g'],
    [5, 'g', 'g'],
    [null, 'g', null],
  ])('restores unit %j as %j, and in food_log as %j', async (stored, expected, inLog) => {
    const db = await freshDb();

    await db.restoreFromPayload(
      {
        food_product: [{ id: 1, name: 'Milk', ...macros, unit: stored, source: 'manual', updated_at: 'x' }],
        cooked_dish: [{ id: 1, name: 'Soup', cooked_on: '2024-06-01', done: 0, created_at: 'x' }],
        cooked_dish_item: [{ id: 1, dish_id: 1, name: 'Milk', grams: 100, ...macros, unit: stored }],
        food_log: [
          { id: 1, date: '2024-06-01', label: 'Milk', calories: 1, protein: 1, carbs: 1, fat: 1, unit: stored, created_at: 'x' },
        ],
      },
      44
    );

    const unitOf = async (table: string) =>
      (await db.getDatabase().getFirstAsync<{ unit: string | null }>(`SELECT unit FROM ${table}`))?.unit;
    expect(await unitOf('food_product')).toBe(expected);
    expect(await unitOf('cooked_dish_item')).toBe(expected);
    expect(await unitOf('food_log')).toBe(inLog);
  });

  it('leaves the unit of a shopping line alone', async () => {
    const db = await freshDb();

    await db.restoreFromPayload(
      { shopping_list: [{ id: 1, ingredient_name: 'Eggs', total_quantity: 6, unit: 'pcs', is_checked: 0 }] },
      44
    );

    expect(await db.getDatabase().getFirstAsync('SELECT unit FROM shopping_list')).toEqual({ unit: 'pcs' });
  });
});
