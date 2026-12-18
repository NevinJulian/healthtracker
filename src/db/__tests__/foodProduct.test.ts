import { addDays, todayKey } from '../../utils/dates';
import { isValidBarcode } from '../database';
import { MIGRATIONS } from '../schema';
import { createSqljsDb, SqljsExpoDb } from '../testHelpers/sqljsExpoAdapter';

type DatabaseModule = typeof import('../database');

async function loadOn(raw: SqljsExpoDb): Promise<DatabaseModule> {
  jest.resetModules();
  jest.doMock('expo-sqlite', () => ({
    openDatabaseAsync: async () => raw,
    deleteDatabaseAsync: async () => {},
    SQLiteDatabase: class {},
  }));
  const mod = require('../database') as DatabaseModule;
  await mod.initDatabase();
  return mod;
}

async function loadDb(): Promise<{ mod: DatabaseModule; raw: SqljsExpoDb }> {
  const raw = await createSqljsDb();
  const mod = await loadOn(raw);
  await raw.execAsync('DELETE FROM weekly_meal_plan; DELETE FROM recipe_library;');
  return { mod, raw };
}

afterEach(() => {
  jest.dontMock('expo-sqlite');
});

const TODAY = todayKey();
const YESTERDAY = addDays(TODAY, -1);

const V41_SQL = `CREATE TABLE IF NOT EXISTS food_product (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  barcode TEXT UNIQUE,
  name TEXT NOT NULL,
  kcal_100g REAL NOT NULL,
  protein_100g REAL NOT NULL,
  carbs_100g REAL NOT NULL,
  fat_100g REAL NOT NULL,
  package_g REAL,
  source TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
ALTER TABLE food_log ADD COLUMN grams REAL;
ALTER TABLE food_log ADD COLUMN product_id INTEGER;`;

const normalise = (sql: string) => sql.replace(/\s+/g, ' ').trim();

const BARCODE = '5000159407236';

const input = {
  barcode: BARCODE as string | null,
  name: 'Greek yoghurt',
  kcal100g: 97,
  protein100g: 9,
  carbs100g: 4,
  fat100g: 5,
  packageG: 500 as number | null,
  source: 'manual' as const,
};

describe('migration v41', () => {
  it('is the last entry and has exactly the decided SQL', () => {
    const last = MIGRATIONS[MIGRATIONS.length - 1];
    expect(last.version).toBe(41);
    expect(normalise(last.sql)).toBe(normalise(V41_SQL));
  });

  it('adds food_product and both food_log columns to a v40 database and records version 41', async () => {
    const raw = await createSqljsDb();
    await raw.execAsync('CREATE TABLE schema_version (version INTEGER PRIMARY KEY NOT NULL);');
    for (const m of MIGRATIONS.filter((x) => x.version <= 40)) {
      await raw.execAsync(m.sql);
      await raw.runAsync('INSERT INTO schema_version (version) VALUES (?)', [m.version]);
    }
    await raw.runAsync(
      "INSERT INTO food_log (date, label, calories, created_at) VALUES ('2026-03-01', 'Old', 100, '2026-03-01T08:00:00.000Z')"
    );
    await loadOn(raw);

    const product = await raw.getAllAsync<{ name: string }>("SELECT name FROM pragma_table_info('food_product')");
    expect(product.map((c) => c.name)).toEqual(
      expect.arrayContaining(['id', 'barcode', 'name', 'kcal_100g', 'protein_100g', 'carbs_100g', 'fat_100g', 'package_g', 'source', 'updated_at'])
    );
    const log = await raw.getAllAsync<{ name: string }>("SELECT name FROM pragma_table_info('food_log')");
    expect(log.map((c) => c.name)).toEqual(expect.arrayContaining(['grams', 'product_id']));
    const old = await raw.getFirstAsync<{ grams: number | null; product_id: number | null }>(
      'SELECT grams, product_id FROM food_log'
    );
    expect(old).toEqual({ grams: null, product_id: null });
    const version = await raw.getFirstAsync<{ v: number }>('SELECT MAX(version) AS v FROM schema_version');
    expect(version?.v).toBe(42);
  });
});

describe('isValidBarcode', () => {
  it.each(['12345678', '123456789012', '5000159407236', '12345678901234'])('accepts %s', (code) => {
    expect(isValidBarcode(code)).toBe(true);
  });

  it.each(['1234567', '123456789012345', '', '1234567a', ' 12345678', '1234 5678'])('rejects %p', (code) => {
    expect(isValidBarcode(code)).toBe(false);
  });
});

describe('upsertFoodProduct and getters', () => {
  it('stores a product and reads it back by barcode and by id', async () => {
    const { mod } = await loadDb();
    const saved = await mod.upsertFoodProduct({ ...input, name: '  Greek yoghurt  ' });

    expect(saved).toMatchObject({
      barcode: BARCODE,
      name: 'Greek yoghurt',
      kcal_100g: 97,
      protein_100g: 9,
      carbs_100g: 4,
      fat_100g: 5,
      package_g: 500,
      source: 'manual',
    });
    expect(saved.updated_at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(await mod.getFoodProductByBarcode(BARCODE)).toEqual(saved);
    expect(await mod.getFoodProduct(saved.id)).toEqual(saved);
    expect(await mod.getFoodProductByBarcode('99999999')).toBeNull();
    expect(await mod.getFoodProduct(saved.id + 1)).toBeNull();
  });

  it('updates the row for a barcode it already knows and keeps its id', async () => {
    const { mod, raw } = await loadDb();
    const first = await mod.upsertFoodProduct(input);
    const second = await mod.upsertFoodProduct({ ...input, name: 'Skyr', kcal100g: 63, source: 'off' });

    expect(second.id).toBe(first.id);
    expect(second).toMatchObject({ name: 'Skyr', kcal_100g: 63, source: 'off' });
    expect(await raw.getAllAsync('SELECT id FROM food_product')).toHaveLength(1);
  });

  it('stores products without a barcode as separate rows', async () => {
    const { mod, raw } = await loadDb();
    const a = await mod.upsertFoodProduct({ ...input, barcode: null, name: 'Cheese' });
    const b = await mod.upsertFoodProduct({ ...input, barcode: null, name: 'Cheese' });

    expect(a.id).not.toBe(b.id);
    expect(a.barcode).toBeNull();
    expect(await raw.getAllAsync('SELECT id FROM food_product')).toHaveLength(2);
  });

  it('stores a missing package size as NULL', async () => {
    const { mod } = await loadDb();
    const saved = await mod.upsertFoodProduct({ ...input, packageG: null });
    expect(saved.package_g).toBeNull();
  });

  it('accepts zero for every nutrition value', async () => {
    const { mod } = await loadDb();
    const saved = await mod.upsertFoodProduct({ ...input, kcal100g: 0, protein100g: 0, carbs100g: 0, fat100g: 0 });
    expect(saved).toMatchObject({ kcal_100g: 0, protein_100g: 0, carbs_100g: 0, fat_100g: 0 });
  });

  it('accepts the boundary values', async () => {
    const { mod } = await loadDb();
    const saved = await mod.upsertFoodProduct({
      ...input,
      name: 'a'.repeat(100),
      kcal100g: 900,
      protein100g: 100,
      carbs100g: 100,
      fat100g: 100,
      packageG: 10000,
      barcode: '12345678',
    });
    expect(saved.kcal_100g).toBe(900);
  });

  it.each([
    ['a 7 digit barcode', { barcode: '1234567' }],
    ['a 15 digit barcode', { barcode: '123456789012345' }],
    ['a barcode with a letter', { barcode: '1234567a' }],
    ['an empty name', { name: '   ' }],
    ['a 101 character name', { name: 'a'.repeat(101) }],
    ['negative calories', { kcal100g: -1 }],
    ['calories above 900', { kcal100g: 900.01 }],
    ['NaN calories', { kcal100g: Number.NaN }],
    ['negative protein', { protein100g: -0.1 }],
    ['protein above 100', { protein100g: 100.01 }],
    ['carbs above 100', { carbs100g: 101 }],
    ['fat above 100', { fat100g: 101 }],
    ['a negative package size', { packageG: -1 }],
    ['a package size above 10000', { packageG: 10000.01 }],
    ['an unknown source', { source: 'scan' as unknown as 'off' }],
  ])('rejects %s and writes nothing', async (_name, patch) => {
    const { mod, raw } = await loadDb();
    await expect(mod.upsertFoodProduct({ ...input, ...patch })).rejects.toThrow();
    expect(await raw.getAllAsync('SELECT id FROM food_product')).toEqual([]);
  });
});

describe('upsertFoodProduct with an id', () => {
  it('updates a product that has no barcode in place and leaves one row', async () => {
    const { mod, raw } = await loadDb();
    const saved = await mod.upsertFoodProduct({ ...input, barcode: null });

    const edited = await mod.upsertFoodProduct({ ...input, id: saved.id, barcode: null, name: 'Edited', kcal100g: 120 });

    expect(edited).toMatchObject({ id: saved.id, barcode: null, name: 'Edited', kcal_100g: 120 });
    expect(await raw.getAllAsync('SELECT id FROM food_product')).toHaveLength(1);
  });

  it('keeps the id of a product with a barcode', async () => {
    const { mod, raw } = await loadDb();
    const saved = await mod.upsertFoodProduct(input);

    const edited = await mod.upsertFoodProduct({ ...input, id: saved.id, name: 'Edited' });

    expect(edited.id).toBe(saved.id);
    expect(edited.barcode).toBe(BARCODE);
    expect(await raw.getAllAsync('SELECT id FROM food_product')).toHaveLength(1);
  });

  it('refreshes updated_at', async () => {
    const { mod, raw } = await loadDb();
    const saved = await mod.upsertFoodProduct(input);
    await raw.runAsync("UPDATE food_product SET updated_at = '2020-01-01T00:00:00.000Z' WHERE id = ?", [saved.id]);

    const edited = await mod.upsertFoodProduct({ ...input, id: saved.id });

    expect(edited.updated_at > '2020-01-01T00:00:00.000Z').toBe(true);
  });

  it('throws when no row has that id', async () => {
    const { mod, raw } = await loadDb();
    await expect(mod.upsertFoodProduct({ ...input, id: 42 })).rejects.toThrow();
    expect(await raw.getAllAsync('SELECT id FROM food_product')).toEqual([]);
  });

  it('throws when the barcode belongs to another row and changes nothing', async () => {
    const { mod } = await loadDb();
    const a = await mod.upsertFoodProduct(input);
    const b = await mod.upsertFoodProduct({ ...input, barcode: '12345678', name: 'B' });

    await expect(mod.upsertFoodProduct({ ...input, id: b.id, barcode: BARCODE, name: 'B2' })).rejects.toThrow();

    expect(await mod.getFoodProduct(b.id)).toEqual(b);
    expect(await mod.getFoodProduct(a.id)).toEqual(a);
  });

  it('still validates the fields', async () => {
    const { mod } = await loadDb();
    const saved = await mod.upsertFoodProduct(input);
    await expect(mod.upsertFoodProduct({ ...input, id: saved.id, kcal100g: 901 })).rejects.toThrow();
    expect(await mod.getFoodProduct(saved.id)).toEqual(saved);
  });
});

describe('food_log grams and product', () => {
  const base = { date: TODAY, label: 'Yoghurt', calories: 146, protein: 13.5, carbs: 6, fat: 7.5 };

  it('stores grams and product id and reads them back', async () => {
    const { mod } = await loadDb();
    const product = await mod.upsertFoodProduct(input);
    const id = await mod.addFoodLogEntry({ ...base, grams: 150, productId: product.id });

    const [entry] = await mod.getFoodLogForDate(TODAY);

    expect(entry).toMatchObject({ id, grams: 150, product_id: product.id });
  });

  it('reads NULL grams and product for a plain entry', async () => {
    const { mod } = await loadDb();
    await mod.addFoodLogEntry(base);
    const [entry] = await mod.getFoodLogForDate(TODAY);
    expect(entry).toMatchObject({ grams: null, product_id: null });
  });

  it('updates grams and product and can clear them', async () => {
    const { mod } = await loadDb();
    const product = await mod.upsertFoodProduct(input);
    const id = await mod.addFoodLogEntry({ ...base, grams: 150, productId: product.id });

    await mod.updateFoodLogEntry(id, { ...base, grams: 200, productId: product.id });
    expect((await mod.getFoodLogForDate(TODAY))[0]).toMatchObject({ grams: 200, product_id: product.id });

    await mod.updateFoodLogEntry(id, { ...base, grams: null, productId: null });
    expect((await mod.getFoodLogForDate(TODAY))[0]).toMatchObject({ grams: null, product_id: null });
  });

  it('accepts 5000 grams', async () => {
    const { mod } = await loadDb();
    const product = await mod.upsertFoodProduct(input);
    await mod.addFoodLogEntry({ ...base, calories: 100, grams: 5000, productId: product.id });
    expect(await mod.getFoodLogForDate(TODAY)).toHaveLength(1);
  });

  it.each([
    ['zero grams', { grams: 0, productId: 1 }],
    ['negative grams', { grams: -5, productId: 1 }],
    ['grams above 5000', { grams: 5000.01, productId: 1 }],
    ['NaN grams', { grams: Number.NaN, productId: 1 }],
    ['grams without a product', { grams: 100, productId: null }],
    ['a product without grams', { grams: null, productId: 1 }],
    ['a fractional product id', { grams: 100, productId: 1.5 }],
  ])('rejects %s on add and on update', async (_name, patch) => {
    const { mod } = await loadDb();
    const id = await mod.addFoodLogEntry(base);
    const { date: _date, ...fields } = { ...base, ...patch };

    await expect(mod.addFoodLogEntry({ ...base, ...patch })).rejects.toThrow();
    await expect(mod.updateFoodLogEntry(id, fields)).rejects.toThrow();
    expect(await mod.getFoodLogForDate(TODAY)).toHaveLength(1);
  });
});

describe('backup and restore of food_product', () => {
  it('dumps food_product and restores it with its ids', async () => {
    const { mod, raw } = await loadDb();
    const a = await mod.upsertFoodProduct(input);
    const b = await mod.upsertFoodProduct({ ...input, barcode: null, name: 'Cheese' });
    await mod.addFoodLogEntry({ date: TODAY, label: 'Cheese', calories: 100, protein: 5, carbs: 0, fat: 8, grams: 30, productId: b.id });

    const dump = await mod.dumpAllTables();
    expect(dump.tables.food_product.map((r) => r.id)).toEqual([a.id, b.id]);

    await raw.execAsync('DELETE FROM food_product; DELETE FROM food_log');
    await mod.restoreFromPayload(dump.tables, dump.schemaVersion);

    const after = await mod.dumpAllTables();
    expect(after.tables.food_product).toEqual(dump.tables.food_product);
    expect(after.tables.food_log).toEqual(dump.tables.food_log);
    expect((await mod.getFoodLogForDate(TODAY))[0]).toMatchObject({ grams: 30, product_id: b.id });
  });

  it('empties food_product when the backup has no food_product key', async () => {
    const { mod, raw } = await loadDb();
    await mod.upsertFoodProduct(input);

    await mod.restoreFromPayload({ app_state: [] }, 40);

    expect(await raw.getAllAsync('SELECT * FROM food_product')).toEqual([]);
  });

  it('restores a v40 food_log row with NULL grams and product', async () => {
    const { mod } = await loadDb();
    await mod.restoreFromPayload(
      {
        food_log: [
          { id: 7, date: YESTERDAY, label: 'Old', calories: 120, protein: 3, carbs: 4, fat: 5, created_at: `${YESTERDAY}T08:00:00.000Z` },
        ],
      },
      40
    );

    const [entry] = await mod.getFoodLogForDate(YESTERDAY);
    expect(entry).toMatchObject({ id: 7, label: 'Old', calories: 120, grams: null, product_id: null });
  });
});
