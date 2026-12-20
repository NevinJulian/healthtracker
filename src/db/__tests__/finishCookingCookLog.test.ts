import { createSqljsDb, SqljsExpoDb } from '../testHelpers/sqljsExpoAdapter';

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

const RECIPE_ID = 'r001';
const SERVINGS = 3;

async function setup() {
  const db = loadFreshDatabaseModule();
  await db.initDatabase();
  const raw = db.getDatabase();
  const insert = await raw.runAsync(
    'INSERT INTO cooking_tasks (recipe_id, servings_to_cook) VALUES (?, ?)',
    [RECIPE_ID, SERVINGS]
  );
  return { db, raw, taskId: insert.lastInsertRowId };
}

describe('finishCooking writes a cook_log row', () => {
  afterEach(() => {
    jest.dontMock('expo-sqlite');
  });

  it('records one cook_log row with the servings and today', async () => {
    const { db, raw, taskId } = await setup();

    await db.finishCooking(taskId, RECIPE_ID, SERVINGS);

    const rows = await raw.getAllAsync<{ recipe_id: string; portions: number; date: string }>(
      'SELECT recipe_id, portions, date FROM cook_log'
    );
    expect(rows).toEqual([{ recipe_id: RECIPE_ID, portions: SERVINGS, date: db.toISODate() }]);
  });

  it('leaves no cook_log row, inventory change or task loss when the transaction fails', async () => {
    const { db, raw, taskId } = await setup();
    const original = raw.runAsync.bind(raw);
    (raw as unknown as SqljsExpoDb).runAsync = (async (sql: string, params?: unknown) => {
      if (sql.includes('DELETE FROM cooking_tasks')) {
        throw new Error('simulated failure');
      }
      return original(sql, params as any);
    }) as SqljsExpoDb['runAsync'];

    await expect(db.finishCooking(taskId, RECIPE_ID, SERVINGS)).rejects.toThrow(
      'simulated failure'
    );

    expect(await raw.getAllAsync('SELECT * FROM cook_log')).toHaveLength(0);
    expect(await raw.getAllAsync('SELECT * FROM meal_inventory')).toHaveLength(0);
    expect(await raw.getAllAsync('SELECT * FROM cooking_tasks WHERE id = ?', [taskId])).toHaveLength(
      1
    );
  });

  it('feeds the most-cooked and often-cooked readers', async () => {
    const { db, taskId } = await setup();

    await db.finishCooking(taskId, RECIPE_ID, SERVINGS);

    const most = await db.getMostCookedRecipes();
    expect(most).toHaveLength(1);
    expect(most[0]).toMatchObject({
      recipe_id: RECIPE_ID,
      cookEvents: 1,
      totalPortions: SERVINGS,
    });
    const often = await db.getOftenCookedRecipes(5, db.toISODate());
    expect(often.map((r) => r.recipe_id)).toContain(RECIPE_ID);
  });
});
