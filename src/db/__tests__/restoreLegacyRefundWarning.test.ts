/**
 * A backup without weekly_meal_plan.consumed_from_inventory_id restores with a
 * NULL pointer, so its eaten meals cannot refund a portion. restoreFromPayload
 * detects the missing key on the payload (the restored column always exists)
 * and reports how many consumed rows are affected.
 */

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

const RECIPE_ID = 'r001'; // seeded by seedRecipeLibrary()

/** A v33-shaped weekly_meal_plan row: no consumed_from_inventory_id key. */
function legacyPlanRow(
  id: number,
  mealType: string,
  isConsumed: 0 | 1
): Record<string, unknown> {
  return {
    id,
    date: '2024-06-01',
    meal_type: mealType,
    recipe_id: RECIPE_ID,
    is_consumed: isConsumed,
  };
}

describe('restoreFromPayload() with a pre-v34 (v33-shaped) backup (#310)', () => {
  afterEach(() => {
    jest.dontMock('expo-sqlite');
  });

  it('reports how many consumed meals lost their refund path', async () => {
    const db = loadFreshDatabaseModule();
    await db.initDatabase();

    const result = await db.restoreFromPayload({
      meal_inventory: [
        { id: 1, recipe_id: RECIPE_ID, portions_available: 4, date_cooked: '2024-01-01' },
      ],
      weekly_meal_plan: [
        legacyPlanRow(10, 'breakfast', 1),
        legacyPlanRow(11, 'lunch', 1),
        legacyPlanRow(12, 'dinner', 0),
      ],
    }, 38);

    // Two consumed rows, one unconsumed — only the consumed ones matter.
    expect(result.consumedMealsWithoutRefund).toBe(2);

    // The restore itself still succeeded in full.
    expect(result.rowsRestored).toBe(4);
  });

  it('counts only consumed rows that survive the slot dedupe', async () => {
    const db = loadFreshDatabaseModule();
    await db.initDatabase();

    const result = await db.restoreFromPayload({
      weekly_meal_plan: [
        legacyPlanRow(10, 'breakfast', 1),
        legacyPlanRow(11, 'breakfast', 1),
        legacyPlanRow(12, 'breakfast', 1),
        legacyPlanRow(13, 'lunch', 1),
      ],
    }, 38);

    const survivors = await db
      .getDatabase()
      .getFirstAsync<{ n: number }>(
        'SELECT COUNT(*) AS n FROM weekly_meal_plan WHERE is_consumed = 1'
      );
    expect(survivors?.n).toBe(2);
    expect(result.consumedMealsWithoutRefund).toBe(2);
  });

  it('reports 1, not 0, when every consumed row collapses into one slot', async () => {
    const db = loadFreshDatabaseModule();
    await db.initDatabase();

    const result = await db.restoreFromPayload({
      weekly_meal_plan: [
        legacyPlanRow(10, 'breakfast', 1),
        legacyPlanRow(11, 'breakfast', 1),
      ],
    }, 38);

    expect(result.consumedMealsWithoutRefund).toBe(1);
  });

  it('restores those rows with a NULL pointer, so unticking really does not refund', async () => {
    const db = loadFreshDatabaseModule();
    await db.initDatabase();

    await db.restoreFromPayload({
      meal_inventory: [
        { id: 1, recipe_id: RECIPE_ID, portions_available: 4, date_cooked: '2024-01-01' },
      ],
      weekly_meal_plan: [legacyPlanRow(10, 'breakfast', 1)],
    }, 38);

    const raw = db.getDatabase();
    const restored = await raw.getFirstAsync<{ consumed_from_inventory_id: number | null }>(
      'SELECT consumed_from_inventory_id FROM weekly_meal_plan WHERE id = 10'
    );
    expect(restored?.consumed_from_inventory_id).toBeNull();

    // Untick it: the warning is honest, the portion does not come back.
    await db.toggleMealConsumed(10, false);
    const batch = await raw.getFirstAsync<{ portions_available: number }>(
      'SELECT portions_available FROM meal_inventory WHERE id = 1'
    );
    expect(batch?.portions_available).toBe(4);
  });

  it('does not warn for a current-schema backup that carries the column', async () => {
    const db = loadFreshDatabaseModule();
    await db.initDatabase();

    const result = await db.restoreFromPayload({
      meal_inventory: [
        { id: 1, recipe_id: RECIPE_ID, portions_available: 4, date_cooked: '2024-01-01' },
      ],
      weekly_meal_plan: [
        {
          id: 10,
          date: '2024-06-01',
          meal_type: 'breakfast',
          recipe_id: RECIPE_ID,
          is_consumed: 1,
          consumed_from_inventory_id: 1,
        },
      ],
    }, 38);

    expect(result.consumedMealsWithoutRefund).toBeUndefined();
  });

  it('does not warn when a legacy backup has no consumed meals at all', async () => {
    const db = loadFreshDatabaseModule();
    await db.initDatabase();

    const result = await db.restoreFromPayload({
      weekly_meal_plan: [legacyPlanRow(10, 'breakfast', 0), legacyPlanRow(11, 'lunch', 0)],
    }, 38);

    expect(result.consumedMealsWithoutRefund).toBeUndefined();
  });
});
