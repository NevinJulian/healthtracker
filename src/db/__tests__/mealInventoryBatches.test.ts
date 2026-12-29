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

const RECIPE_ID = 'r001';
const OLD = '2024-01-01';

type Batch = { id: number; portions_available: number; date_cooked: string };

async function batches(db: DatabaseModule): Promise<Batch[]> {
  return db
    .getDatabase()
    .getAllAsync<Batch>(
      'SELECT id, portions_available, date_cooked FROM meal_inventory WHERE recipe_id = ? ORDER BY id',
      [RECIPE_ID]
    );
}

async function seedOldBatch(db: DatabaseModule, portions: number, date = OLD): Promise<void> {
  await db
    .getDatabase()
    .runAsync('INSERT INTO meal_inventory (recipe_id, portions_available, date_cooked) VALUES (?, ?, ?)', [
      RECIPE_ID,
      portions,
      date,
    ]);
}

async function planRowId(db: DatabaseModule, date: string, mealType: string): Promise<number> {
  const row = await db
    .getDatabase()
    .getFirstAsync<{ id: number }>('SELECT id FROM weekly_meal_plan WHERE date = ? AND meal_type = ?', [
      date,
      mealType,
    ]);
  return row!.id;
}

describe('meal_inventory batches', () => {
  afterEach(() => {
    jest.dontMock('expo-sqlite');
  });

  it('logCookedMeal adds a new batch and leaves the older one untouched', async () => {
    const db = loadFreshDatabaseModule();
    await db.initDatabase();
    await seedOldBatch(db, 3);

    await db.logCookedMeal(RECIPE_ID, 2);

    const rows = await batches(db);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ portions_available: 3, date_cooked: OLD });
    expect(rows[1].portions_available).toBe(2);
    expect(rows[1].date_cooked).not.toBe(OLD);
  });

  it('finishCooking adds a new batch and leaves the older one untouched', async () => {
    const db = loadFreshDatabaseModule();
    await db.initDatabase();
    await seedOldBatch(db, 3);
    const raw = db.getDatabase();
    const task = await raw.runAsync('INSERT INTO cooking_tasks (recipe_id, servings_to_cook) VALUES (?, ?)', [
      RECIPE_ID,
      4,
    ]);

    await db.finishCooking(task.lastInsertRowId, RECIPE_ID, 4);

    const rows = await batches(db);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ portions_available: 3, date_cooked: OLD });
    expect(rows[1].portions_available).toBe(4);
    expect(rows[1].date_cooked).not.toBe(OLD);
  });

  it('tick debits the older batch even when a newer one has more stock', async () => {
    const db = loadFreshDatabaseModule();
    await db.initDatabase();
    await db.logCookedMeal(RECIPE_ID, 5);
    await seedOldBatch(db, 2);
    await db.assignMealToPlan('2024-06-01', 'dinner', RECIPE_ID);

    await db.toggleMealConsumed(await planRowId(db, '2024-06-01', 'dinner'), true);

    const rows = await batches(db);
    expect(rows.find((r) => r.date_cooked === OLD)!.portions_available).toBe(1);
    expect(rows.find((r) => r.date_cooked !== OLD)!.portions_available).toBe(5);
  });

  it('two same-day batches: tick debits the lower id', async () => {
    const db = loadFreshDatabaseModule();
    await db.initDatabase();
    await seedOldBatch(db, 2, '2024-03-01');
    await seedOldBatch(db, 2, '2024-03-01');
    await db.assignMealToPlan('2024-06-01', 'dinner', RECIPE_ID);

    await db.toggleMealConsumed(await planRowId(db, '2024-06-01', 'dinner'), true);

    const rows = await batches(db);
    expect(rows.map((r) => r.portions_available)).toEqual([1, 2]);
  });

  it('two same-day batches: the lower id wins when an index orders the tie the other way', async () => {
    const db = loadFreshDatabaseModule();
    await db.initDatabase();
    await seedOldBatch(db, 3, '2024-03-01');
    await seedOldBatch(db, 2, '2024-03-01');
    await db.assignMealToPlan('2024-06-01', 'dinner', RECIPE_ID);
    await db
      .getDatabase()
      .execAsync('CREATE INDEX test_batch_scan ON meal_inventory (recipe_id, date_cooked, portions_available)');

    await db.toggleMealConsumed(await planRowId(db, '2024-06-01', 'dinner'), true);

    const rows = await batches(db);
    expect(rows.map((r) => r.portions_available)).toEqual([2, 2]);
  });

  it('getMealInventory lists same-day batches newest id first', async () => {
    const db = loadFreshDatabaseModule();
    await db.initDatabase();
    await seedOldBatch(db, 2, '2024-03-01');
    await seedOldBatch(db, 3, '2024-03-01');

    const list = await db.getMealInventory();

    expect(list.map((r) => r.portions_available)).toEqual([3, 2]);
  });

  it('untick credits the debited older batch, not the newest', async () => {
    const db = loadFreshDatabaseModule();
    await db.initDatabase();
    await seedOldBatch(db, 2);
    await db.logCookedMeal(RECIPE_ID, 5);
    await db.assignMealToPlan('2024-06-01', 'dinner', RECIPE_ID);
    const id = await planRowId(db, '2024-06-01', 'dinner');

    await db.toggleMealConsumed(id, true);
    await db.toggleMealConsumed(id, false);

    const rows = await batches(db);
    expect(rows.map((r) => r.portions_available)).toEqual([2, 5]);
  });

  it('getInventorySnapshot groups batches of one recipe', async () => {
    const db = loadFreshDatabaseModule();
    await db.initDatabase();
    await seedOldBatch(db, 2);
    await db.logCookedMeal(RECIPE_ID, 5);

    const snap = await db.getInventorySnapshot();

    expect(snap.recipesInStock).toBe(1);
    expect(snap.totalPortions).toBe(7);
    expect(snap.items).toHaveLength(1);
    expect(snap.items[0]).toMatchObject({ recipe_id: RECIPE_ID, portionsAvailable: 7 });
  });
});
