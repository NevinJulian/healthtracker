import { createSqljsDb } from '../testHelpers/sqljsExpoAdapter';

type DatabaseModule = typeof import('../database');

const DAY = '2024-03-01';

const EMPTIED_TABLES = [
  'body_measurements',
  'cook_log',
  'cooked_dish',
  'cooked_dish_item',
  'cooking_tasks',
  'daily_log',
  'food_log',
  'food_product',
  'meal_inventory',
  'shopping_list',
  'weekly_meal_plan',
  'workout_set_log',
];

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

async function insertRow(db: DatabaseModule, table: string): Promise<void> {
  const raw = db.getDatabase();
  const columns = await raw.getAllAsync<{ name: string; type: string; notnull: number; dflt_value: unknown; pk: number }>(
    `PRAGMA table_info(${table})`
  );
  const needed = columns.filter((c) => c.pk > 0 || (c.notnull === 1 && c.dflt_value === null));
  await raw.runAsync(
    `INSERT INTO ${table} (${needed.map((c) => c.name).join(', ')}) VALUES (${needed.map(() => '?').join(', ')})`,
    needed.map((c) => (c.type.toUpperCase() === 'TEXT' ? '1999-01-01' : 1))
  );
}

async function count(db: DatabaseModule, table: string): Promise<number> {
  const row = await db.getDatabase().getFirstAsync<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`);
  return row!.n;
}

describe('restoring a backup that lacks tables', () => {
  afterEach(() => {
    jest.dontMock('expo-sqlite');
  });

  // A new table belongs in RESTORE_KEEP_TABLES or in EMPTIED_TABLES.
  it('has a decision for every user table', async () => {
    const db = await freshDb();
    expect(await db.listUserTables()).toEqual([...db.RESTORE_KEEP_TABLES, ...EMPTIED_TABLES].sort());
  });

  it.each(EMPTIED_TABLES)('empties %s when the backup has no key for it', async (table) => {
    const db = await freshDb();
    await insertRow(db, table);
    expect(await count(db, table)).toBeGreaterThan(0);
    const { tables, schemaVersion } = await db.dumpAllTables();
    delete tables[table];

    await db.restoreFromPayload(tables, schemaVersion);

    expect(await count(db, table)).toBe(0);
  });

  it('keeps the rows of the kept tables when the backup has no key for them', async () => {
    const db = await freshDb();
    await db.setSetting('gymTrackingMode', 'attendance');
    await insertRow(db, 'off_cache');
    const before = await db.dumpAllTables();
    const without = { ...before.tables };
    for (const table of db.RESTORE_KEEP_TABLES) delete without[table];

    await db.restoreFromPayload(without, before.schemaVersion);

    const after = await db.dumpAllTables();
    for (const table of db.RESTORE_KEEP_TABLES) {
      expect(before.tables[table].length).toBeGreaterThan(0);
      expect({ table, rows: after.tables[table] }).toEqual({ table, rows: before.tables[table] });
    }
    expect(await db.getGymTrackingMode()).toBe('attendance');
  });

  it('keeps everything on the device when the restore fails after emptying tables', async () => {
    const db = await freshDb();
    await db.logWorkoutSet(DAY, 'Bench Press', { reps: 5, weightKg: 80 });

    await expect(
      db.restoreFromPayload({ shopping_list: [{ id: 1 }, { id: 1 }] }, await db.getCurrentSchemaVersion())
    ).rejects.toThrow();

    expect(await db.getWorkoutSetsForDay(DAY)).toHaveLength(1);
  });
});
