import { addDays, todayKey } from '../../utils/dates';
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

const V43_SQL = `ALTER TABLE food_product ADD COLUMN unit TEXT NOT NULL DEFAULT 'g';
ALTER TABLE food_log ADD COLUMN unit TEXT;
ALTER TABLE cooked_dish_item ADD COLUMN unit TEXT NOT NULL DEFAULT 'g';`;

const normalise = (sql: string) => sql.replace(/\s+/g, ' ').trim();

const BEER = {
  barcode: '5000159407236' as string | null,
  name: 'Lager',
  kcal100g: 43,
  protein100g: 0.4,
  carbs100g: 3,
  fat100g: 0,
  packageG: 500 as number | null,
  source: 'off' as const,
};

const MILK = { name: 'Milk', grams: 200, kcal100g: 50, protein100g: 3, carbs100g: 5, fat100g: 2, productId: null };
const LOG = { label: 'Lager', calories: 215, protein: 2, carbs: 15, fat: 0 };

describe('migration v43', () => {
  it('is the decided SQL and the newest entry', () => {
    const v43 = MIGRATIONS.find((m) => m.version === 43);
    expect(v43).toBeDefined();
    expect(normalise(v43!.sql)).toBe(normalise(V43_SQL));
    expect(Math.max(...MIGRATIONS.map((m) => m.version))).toBe(43);
  });

  it('keeps rows from a v42 database as g and NULL', async () => {
    const raw = await createSqljsDb();
    await raw.execAsync('CREATE TABLE schema_version (version INTEGER PRIMARY KEY NOT NULL);');
    for (const m of MIGRATIONS.filter((x) => x.version <= 42)) {
      await raw.execAsync(m.sql);
      await raw.runAsync('INSERT INTO schema_version (version) VALUES (?)', [m.version]);
    }
    await raw.runAsync(
      "INSERT INTO food_product (barcode, name, kcal_100g, protein_100g, carbs_100g, fat_100g, package_g, source, updated_at) VALUES ('5000159407236', 'Old', 1, 1, 1, 1, 500, 'off', '2026-03-01T08:00:00.000Z')"
    );
    await raw.runAsync("INSERT INTO food_log (date, label, calories, grams, product_id, created_at) VALUES ('2026-03-01', 'Old', 100, 50, 1, '2026-03-01T08:00:00.000Z')");
    await raw.runAsync("INSERT INTO cooked_dish (name, cooked_on, done, created_at) VALUES ('D', '2026-03-01', 0, '2026-03-01T08:00:00.000Z')");
    await raw.runAsync("INSERT INTO cooked_dish_item (dish_id, name, grams, kcal_100g, protein_100g, carbs_100g, fat_100g) VALUES (1, 'I', 100, 1, 1, 1, 1)");

    await loadOn(raw);

    expect(await raw.getFirstAsync('SELECT unit FROM food_product')).toEqual({ unit: 'g' });
    expect(await raw.getFirstAsync('SELECT unit FROM food_log')).toEqual({ unit: null });
    expect(await raw.getFirstAsync('SELECT unit FROM cooked_dish_item')).toEqual({ unit: 'g' });
    const version = await raw.getFirstAsync<{ v: number }>('SELECT MAX(version) AS v FROM schema_version');
    expect(version?.v).toBe(43);
  });
});

describe('food product unit', () => {
  it('reads g when no unit is given', async () => {
    const { mod } = await loadDb();
    expect((await mod.upsertFoodProduct(BEER)).unit).toBe('g');
  });

  it('round-trips ml by barcode and by id', async () => {
    const { mod } = await loadDb();
    const saved = await mod.upsertFoodProduct({ ...BEER, unit: 'ml' });
    expect(saved.unit).toBe('ml');
    expect((await mod.getFoodProductByBarcode(BEER.barcode!))?.unit).toBe('ml');
    expect((await mod.getFoodProduct(saved.id))?.unit).toBe('ml');
  });

  it('switches the unit on an existing row and leaves the values alone', async () => {
    const { mod } = await loadDb();
    const saved = await mod.upsertFoodProduct(BEER);
    const switched = await mod.upsertFoodProduct({ ...BEER, id: saved.id, unit: 'ml' });
    expect(switched).toMatchObject({
      id: saved.id,
      unit: 'ml',
      kcal_100g: 43,
      protein_100g: 0.4,
      carbs_100g: 3,
      fat_100g: 0,
      package_g: 500,
    });
    const byBarcode = await mod.upsertFoodProduct({ ...BEER, unit: 'g' });
    expect(byBarcode).toMatchObject({ id: saved.id, unit: 'g' });
  });

  it.each(['l', 'kg', '', 'G'])('rejects the unit %p', async (unit) => {
    const { mod } = await loadDb();
    await expect(mod.upsertFoodProduct({ ...BEER, unit: unit as 'g' })).rejects.toThrow();
  });
});

describe('food_log unit', () => {
  it('stores the unit with the amount and reads it back', async () => {
    const { mod } = await loadDb();
    const product = await mod.upsertFoodProduct({ ...BEER, unit: 'ml' });
    await mod.addFoodLogEntry({ ...LOG, date: TODAY, grams: 500, unit: 'ml', productId: product.id });
    expect((await mod.getFoodLogForDate(TODAY))[0]).toMatchObject({ grams: 500, unit: 'ml' });
  });

  it('reads NULL for an entry without a unit', async () => {
    const { mod } = await loadDb();
    const product = await mod.upsertFoodProduct(BEER);
    await mod.addFoodLogEntry({ ...LOG, date: TODAY, grams: 100, productId: product.id });
    await mod.addFoodLogEntry({ ...LOG, date: TODAY });
    const [withGrams, typed] = await mod.getFoodLogForDate(TODAY);
    expect(withGrams.unit).toBeNull();
    expect(typed.unit).toBeNull();
  });

  it('keeps the stored unit of an entry on update and can change it', async () => {
    const { mod } = await loadDb();
    const product = await mod.upsertFoodProduct({ ...BEER, unit: 'ml' });
    const id = await mod.addFoodLogEntry({ ...LOG, date: TODAY, grams: 500, unit: 'ml', productId: product.id });
    await mod.updateFoodLogEntry(id, { ...LOG, grams: 330, unit: 'ml', productId: product.id });
    expect((await mod.getFoodLogForDate(TODAY))[0]).toMatchObject({ grams: 330, unit: 'ml' });
    await mod.updateFoodLogEntry(id, { ...LOG, grams: 330, unit: 'g', productId: product.id });
    expect((await mod.getFoodLogForDate(TODAY))[0]).toMatchObject({ unit: 'g' });
  });

  it.each([
    ['an unknown unit', { grams: 100, productId: 1, unit: 'l' as 'g' }],
    ['a unit without an amount', { grams: null, productId: null, unit: 'ml' as const }],
  ])('rejects %s on add and on update', async (_name, patch) => {
    const { mod } = await loadDb();
    const id = await mod.addFoodLogEntry({ ...LOG, date: TODAY });
    await expect(mod.addFoodLogEntry({ ...LOG, date: TODAY, ...patch })).rejects.toThrow();
    await expect(mod.updateFoodLogEntry(id, { ...LOG, ...patch })).rejects.toThrow();
    expect(await mod.getFoodLogForDate(TODAY)).toHaveLength(1);
  });

  it('writes a dish portion with a NULL unit, also after an edit', async () => {
    const { mod } = await loadDb();
    const dishId = await mod.createCookedDish({ cookedOn: TODAY, item: { ...MILK, unit: 'ml' }, cookedWeightG: 400 });
    await mod.addDishPortion({ dishId, date: TODAY, grams: 100 });
    const [portion] = await mod.getFoodLogForDate(TODAY);
    await mod.updateDishPortion(portion.id, 150);
    expect((await mod.getFoodLogForDate(TODAY))[0]).toMatchObject({ grams: 150, unit: null });
  });
});

describe('cooked dish item unit', () => {
  it('stores an ml ingredient and reads it back with the same maths', async () => {
    const { mod } = await loadDb();
    const id = await mod.createCookedDish({ cookedOn: TODAY, item: { ...MILK, unit: 'ml' } });
    await mod.addCookedDishItem(id, { ...MILK, name: 'Flour', unit: 'g' });
    const dish = await mod.getCookedDish(id);
    expect(dish?.items.map((i) => i.unit)).toEqual(['ml', 'g']);
    expect(dish?.totals.calories).toBe(200);
  });

  it('defaults to g and can be changed on update', async () => {
    const { mod } = await loadDb();
    const id = await mod.createCookedDish({ cookedOn: TODAY });
    const itemId = await mod.addCookedDishItem(id, MILK);
    expect((await mod.getCookedDish(id))?.items[0].unit).toBe('g');
    await mod.updateCookedDishItem(itemId, { ...MILK, unit: 'ml' });
    expect((await mod.getCookedDish(id))?.items[0].unit).toBe('ml');
  });

  it('rejects an unknown unit', async () => {
    const { mod } = await loadDb();
    const id = await mod.createCookedDish({ cookedOn: TODAY });
    await expect(mod.addCookedDishItem(id, { ...MILK, unit: 'l' as 'g' })).rejects.toThrow();
  });
});

describe('backup and restore', () => {
  it('round-trips the unit on all three tables', async () => {
    const { mod } = await loadDb();
    const product = await mod.upsertFoodProduct({ ...BEER, unit: 'ml' });
    await mod.addFoodLogEntry({ ...LOG, date: TODAY, grams: 500, unit: 'ml', productId: product.id });
    const dishId = await mod.createCookedDish({ cookedOn: TODAY, item: { ...MILK, unit: 'ml' } });
    const dump = await mod.dumpAllTables();
    await mod.restoreFromPayload(dump.tables, dump.schemaVersion);
    expect((await mod.getFoodProduct(product.id))?.unit).toBe('ml');
    expect((await mod.getFoodLogForDate(TODAY))[0].unit).toBe('ml');
    expect((await mod.getCookedDish(dishId))?.items[0].unit).toBe('ml');
  });

  it('restores a backup without unit keys as g and NULL', async () => {
    const { mod } = await loadDb();
    await mod.restoreFromPayload(
      {
        food_product: [
          { id: 1, barcode: '5000159407236', name: 'Old', kcal_100g: 1, protein_100g: 1, carbs_100g: 1, fat_100g: 1, package_g: 500, source: 'off', updated_at: '2026-03-01T08:00:00.000Z' },
        ],
        food_log: [
          { id: 7, date: YESTERDAY, label: 'Old', calories: 120, protein: 3, carbs: 4, fat: 5, grams: 50, product_id: 1, created_at: `${YESTERDAY}T08:00:00.000Z` },
        ],
        cooked_dish: [{ id: 1, name: 'D', cooked_on: YESTERDAY, cooked_weight_g: null, done: 0, created_at: `${YESTERDAY}T08:00:00.000Z` }],
        cooked_dish_item: [
          { id: 1, dish_id: 1, name: 'I', grams: 100, kcal_100g: 1, protein_100g: 1, carbs_100g: 1, fat_100g: 1, product_id: null },
        ],
      },
      42
    );
    expect((await mod.getFoodProduct(1))?.unit).toBe('g');
    expect((await mod.getFoodLogForDate(YESTERDAY))[0].unit).toBeNull();
    expect((await mod.getCookedDish(1))?.items[0].unit).toBe('g');
  });
});
