import { addDays, todayKey } from '../../utils/dates';
import { MIGRATIONS } from '../schema';
import { createSqljsDb, SqljsExpoDb } from '../testHelpers/sqljsExpoAdapter';

type DatabaseModule = typeof import('../database');
type ItemInput = import('../database').CookedDishItemInput;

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
const TWO_DAYS = addDays(TODAY, -2);

const V42_SQL = `CREATE TABLE IF NOT EXISTS cooked_dish (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  cooked_on TEXT NOT NULL,
  cooked_weight_g REAL,
  done INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS cooked_dish_item (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  dish_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  grams REAL NOT NULL,
  kcal_100g REAL NOT NULL,
  protein_100g REAL NOT NULL,
  carbs_100g REAL NOT NULL,
  fat_100g REAL NOT NULL,
  product_id INTEGER
);
CREATE INDEX IF NOT EXISTS idx_cooked_dish_item_dish ON cooked_dish_item(dish_id);
ALTER TABLE food_log ADD COLUMN cooked_dish_id INTEGER;`;

const normalise = (sql: string) => sql.replace(/\s+/g, ' ').trim();

// 200 g x 100 kcal + 100 g x 200 kcal = 400 kcal, protein 40, carbs 30, fat 20.
const PASTA: ItemInput = { name: 'Pasta', grams: 200, kcal100g: 100, protein100g: 10, carbs100g: 10, fat100g: 5, productId: null };
const SAUCE: ItemInput = { name: 'Sauce', grams: 100, kcal100g: 200, protein100g: 20, carbs100g: 10, fat100g: 10, productId: null };

async function makeDish(mod: DatabaseModule, weight: number | null = 400): Promise<number> {
  const id = await mod.createCookedDish({ name: 'Test pasta', cookedOn: TODAY });
  await mod.addCookedDishItem(id, PASTA);
  await mod.addCookedDishItem(id, SAUCE);
  if (weight !== null) await mod.setCookedDishWeight(id, weight);
  return id;
}

describe('migration v42', () => {
  it('is the decided SQL', () => {
    const v42 = MIGRATIONS.find((m) => m.version === 42);
    expect(v42).toBeDefined();
    expect(normalise(v42!.sql)).toBe(normalise(V42_SQL));
  });

  it('adds both tables, the index and the food_log column to a v41 database and records version 42', async () => {
    const raw = await createSqljsDb();
    await raw.execAsync('CREATE TABLE schema_version (version INTEGER PRIMARY KEY NOT NULL);');
    for (const m of MIGRATIONS.filter((x) => x.version <= 41)) {
      await raw.execAsync(m.sql);
      await raw.runAsync('INSERT INTO schema_version (version) VALUES (?)', [m.version]);
    }
    await loadOn(raw);

    const objects = await raw.getAllAsync<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE name IN ('cooked_dish', 'cooked_dish_item', 'idx_cooked_dish_item_dish')"
    );
    expect(objects.map((o) => o.name).sort()).toEqual(['cooked_dish', 'cooked_dish_item', 'idx_cooked_dish_item_dish']);
    const cols = await raw.getAllAsync<{ name: string }>("SELECT name FROM pragma_table_info('food_log')");
    expect(cols.map((c) => c.name)).toContain('cooked_dish_id');
    const version = await raw.getFirstAsync<{ v: number }>('SELECT MAX(version) AS v FROM schema_version');
    expect(version?.v).toBe(42);
  });
});

describe('creating a dish and its items', () => {
  it('names a dish "Dish" by default and totals its items unrounded', async () => {
    const { mod } = await loadDb();
    const id = await mod.createCookedDish({ cookedOn: TODAY });
    await mod.addCookedDishItem(id, PASTA);
    await mod.addCookedDishItem(id, SAUCE);
    const dish = await mod.getCookedDish(id);
    expect(dish?.name).toBe('Dish');
    expect(dish?.cooked_on).toBe(TODAY);
    expect(dish?.items).toHaveLength(2);
    expect(dish?.totals).toEqual({ calories: 400, protein: 40, carbs: 30, fat: 20 });
    expect(dish?.left_g).toBeNull();
    expect(dish?.locked).toBe(false);
  });

  it('writes the dish and its first item together, or nothing', async () => {
    const { mod, raw } = await loadDb();
    const id = await mod.createCookedDish({ cookedOn: TODAY, item: PASTA, cookedWeightG: 300 });
    const dish = await mod.getCookedDish(id);
    expect(dish?.items).toHaveLength(1);
    expect(dish?.cooked_weight_g).toBe(300);

    await expect(mod.createCookedDish({ cookedOn: TODAY, item: { ...PASTA, grams: 0 } })).rejects.toThrow();
    await expect(mod.createCookedDish({ cookedOn: TODAY, cookedWeightG: 0 })).rejects.toThrow();
    await expect(mod.createCookedDish({ cookedOn: 'tomorrow' })).rejects.toThrow();
    const count = await raw.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM cooked_dish');
    expect(count?.n).toBe(1);
  });

  it.each<[string, Partial<ItemInput>]>([
    ['an empty name', { name: '  ' }],
    ['a name over 100 characters', { name: 'x'.repeat(101) }],
    ['zero grams', { grams: 0 }],
    ['grams over 10000', { grams: 10001 }],
    ['kcal over 900', { kcal100g: 901 }],
    ['negative kcal', { kcal100g: -1 }],
    ['protein over 100', { protein100g: 100.1 }],
    ['NaN carbs', { carbs100g: NaN }],
    ['a fractional product id', { productId: 1.5 }],
    ['a zero product id', { productId: 0 }],
  ])('refuses an item with %s and writes nothing', async (_label, patch) => {
    const { mod, raw } = await loadDb();
    const id = await mod.createCookedDish({ cookedOn: TODAY });
    await expect(mod.addCookedDishItem(id, { ...PASTA, ...patch })).rejects.toThrow();
    const count = await raw.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM cooked_dish_item');
    expect(count?.n).toBe(0);
  });

  it('allows 0 per 100 g values and the limits themselves', async () => {
    const { mod } = await loadDb();
    const id = await mod.createCookedDish({ cookedOn: TODAY });
    await mod.addCookedDishItem(id, { name: 'Water', grams: 10000, kcal100g: 0, protein100g: 0, carbs100g: 0, fat100g: 0, productId: null });
    await mod.addCookedDishItem(id, { name: 'Oil', grams: 1, kcal100g: 900, protein100g: 100, carbs100g: 100, fat100g: 100, productId: null });
    expect((await mod.getCookedDish(id))?.items).toHaveLength(2);
  });

  it('refuses a cooked weight of 0, negative or over 50000, and accepts null to clear it', async () => {
    const { mod } = await loadDb();
    const id = await makeDish(mod, 400);
    for (const bad of [0, -5, 50001, NaN]) {
      await expect(mod.setCookedDishWeight(id, bad)).rejects.toThrow();
    }
    await mod.setCookedDishWeight(id, 50000);
    expect((await mod.getCookedDish(id))?.cooked_weight_g).toBe(50000);
    await mod.setCookedDishWeight(id, null);
    expect((await mod.getCookedDish(id))?.cooked_weight_g).toBeNull();
  });

  it('edits and removes items while unlocked', async () => {
    const { mod } = await loadDb();
    const id = await makeDish(mod);
    const [first] = (await mod.getCookedDish(id))!.items;
    await mod.updateCookedDishItem(first.id, { ...PASTA, grams: 300 });
    expect((await mod.getCookedDish(id))?.totals.calories).toBe(500);
    await mod.removeCookedDishItem(first.id);
    expect((await mod.getCookedDish(id))?.items).toHaveLength(1);
  });

  it('keeps an item as it was when its product is edited later', async () => {
    const { mod } = await loadDb();
    const product = await mod.upsertFoodProduct({
      barcode: null, name: 'Penne', kcal100g: 350, protein100g: 12, carbs100g: 70, fat100g: 2, packageG: 500, source: 'manual',
    });
    const id = await mod.createCookedDish({ cookedOn: TODAY });
    await mod.addCookedDishItem(id, { name: 'Penne', grams: 500, kcal100g: 350, protein100g: 12, carbs100g: 70, fat100g: 2, productId: product.id });
    await mod.upsertFoodProduct({
      id: product.id, barcode: null, name: 'Penne', kcal100g: 100, protein100g: 1, carbs100g: 1, fat100g: 1, packageG: 500, source: 'manual',
    });
    const dish = await mod.getCookedDish(id);
    expect(dish?.items[0]).toMatchObject({ kcal_100g: 350, protein_100g: 12, product_id: product.id });
    expect(dish?.totals.calories).toBe(1750);
  });
});

describe('portions', () => {
  it('computes left across three portions on three days and writes a food_log row', async () => {
    const { mod } = await loadDb();
    const id = await makeDish(mod, 400);
    await mod.addDishPortion({ dishId: id, date: TWO_DAYS, grams: 100 });
    await mod.addDishPortion({ dishId: id, date: YESTERDAY, grams: 50 });
    await mod.addDishPortion({ dishId: id, date: TODAY, grams: 25.5 });
    const dish = await mod.getCookedDish(id);
    expect(dish?.left_g).toBe(224.5);
    expect(dish?.portionCount).toBe(3);
    expect(dish?.locked).toBe(true);

    const [row] = await mod.getFoodLogForDate(TWO_DAYS);
    expect(row).toMatchObject({ label: 'Test pasta', grams: 100, cooked_dish_id: id, product_id: null, calories: 100, protein: 10, carbs: 7.5, fat: 5 });
  });

  it('allows an over-portion, shows 0 left and drops the dish from the open list until a portion is deleted', async () => {
    const { mod } = await loadDb();
    const id = await makeDish(mod, 400);
    const first = await mod.addDishPortion({ dishId: id, date: TODAY, grams: 300 });
    await mod.addDishPortion({ dishId: id, date: TODAY, grams: 200 });
    expect((await mod.getCookedDish(id))?.left_g).toBe(0);
    expect(await mod.listOpenCookedDishes()).toEqual([]);

    await mod.deleteFoodLogEntry(first);
    const open = await mod.listOpenCookedDishes();
    expect(open.map((d) => [d.id, d.left_g])).toEqual([[id, 200]]);
  });

  it('refuses a done dish, a dish without a cooked weight, bad grams and an unknown dish', async () => {
    const { mod, raw } = await loadDb();
    const noWeight = await makeDish(mod, null);
    await expect(mod.addDishPortion({ dishId: noWeight, date: TODAY, grams: 100 })).rejects.toThrow();

    const done = await makeDish(mod, 400);
    await mod.markCookedDishDone(done);
    await expect(mod.addDishPortion({ dishId: done, date: TODAY, grams: 100 })).rejects.toThrow();

    const ok = await makeDish(mod, 400);
    for (const grams of [0, -1, 5001, NaN]) {
      await expect(mod.addDishPortion({ dishId: ok, date: TODAY, grams })).rejects.toThrow();
    }
    await expect(mod.addDishPortion({ dishId: ok, date: 'bad', grams: 10 })).rejects.toThrow();
    await expect(mod.addDishPortion({ dishId: 9999, date: TODAY, grams: 10 })).rejects.toThrow();
    const count = await raw.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM food_log');
    expect(count?.n).toBe(0);
  });

  it('logs a portion that rounds to 0 kcal', async () => {
    const { mod } = await loadDb();
    const id = await makeDish(mod, 50000);
    await mod.addDishPortion({ dishId: id, date: TODAY, grams: 1 });
    expect((await mod.getFoodLogForDate(TODAY))[0]).toMatchObject({ cooked_dish_id: id, grams: 1, calories: 0 });
  });

  it('refuses a portion of a dish without ingredients', async () => {
    const { mod } = await loadDb();
    const id = await mod.createCookedDish({ cookedOn: TODAY, cookedWeightG: 500 });
    await expect(mod.addDishPortion({ dishId: id, date: TODAY, grams: 200 })).rejects.toThrow('Dish has no ingredients');
    expect(await mod.getFoodLogForDate(TODAY)).toEqual([]);
  });

  it('recomputes a portion from the dish when its grams change, and only for portions', async () => {
    const { mod } = await loadDb();
    const id = await makeDish(mod, 400);
    const entry = await mod.addDishPortion({ dishId: id, date: TODAY, grams: 100 });
    await mod.updateDishPortion(entry, 200);
    const [row] = await mod.getFoodLogForDate(TODAY);
    expect(row).toMatchObject({ grams: 200, calories: 200, protein: 20, carbs: 15, fat: 10 });
    expect((await mod.getCookedDish(id))?.left_g).toBe(200);
    await expect(mod.updateDishPortion(entry, 0)).rejects.toThrow();

    const plain = await mod.addFoodLogEntry({ date: TODAY, label: 'Plain', calories: 100, protein: 0, carbs: 0, fat: 0 });
    await expect(mod.updateDishPortion(plain, 50)).rejects.toThrow();
  });

  it('recomputes a portion of a done dish and of a dish with nothing left', async () => {
    const { mod } = await loadDb();
    const id = await makeDish(mod, 400);
    const entry = await mod.addDishPortion({ dishId: id, date: TODAY, grams: 100 });
    await mod.markCookedDishDone(id);
    await mod.updateDishPortion(entry, 200);
    expect((await mod.getFoodLogForDate(TODAY))[0]).toMatchObject({ grams: 200, calories: 200, protein: 20, carbs: 15, fat: 10 });

    await mod.updateDishPortion(entry, 400);
    expect((await mod.getCookedDish(id))?.left_g).toBe(0);
    await mod.updateDishPortion(entry, 300);
    expect((await mod.getFoodLogForDate(TODAY))[0]).toMatchObject({ grams: 300, calories: 300 });
    await expect(mod.updateDishPortion(entry, 0)).rejects.toThrow();
  });

  it('refuses to update a portion through the plain food_log writer', async () => {
    const { mod } = await loadDb();
    const id = await makeDish(mod, 400);
    const entry = await mod.addDishPortion({ dishId: id, date: TODAY, grams: 100 });
    await expect(
      mod.updateFoodLogEntry(entry, { label: 'x', calories: 5, protein: 0, carbs: 0, fat: 0 })
    ).rejects.toThrow();
    const [row] = await mod.getFoodLogForDate(TODAY);
    expect(row.calories).toBe(100);
  });
});

describe('locking', () => {
  it('refuses every item and weight writer once a portion exists, and allows them after the portions are deleted', async () => {
    const { mod } = await loadDb();
    const id = await makeDish(mod, 400);
    const [first] = (await mod.getCookedDish(id))!.items;
    const entry = await mod.addDishPortion({ dishId: id, date: TODAY, grams: 100 });

    await expect(mod.setCookedDishWeight(id, 500)).rejects.toThrow(mod.DISH_LOCKED_MESSAGE);
    await expect(mod.addCookedDishItem(id, PASTA)).rejects.toThrow(mod.DISH_LOCKED_MESSAGE);
    await expect(mod.updateCookedDishItem(first.id, PASTA)).rejects.toThrow(mod.DISH_LOCKED_MESSAGE);
    await expect(mod.removeCookedDishItem(first.id)).rejects.toThrow(mod.DISH_LOCKED_MESSAGE);
    const locked = await mod.getCookedDish(id);
    expect(locked?.items).toHaveLength(2);
    expect(locked?.cooked_weight_g).toBe(400);

    await mod.deleteFoodLogEntry(entry);
    expect((await mod.getCookedDish(id))?.locked).toBe(false);
    await mod.setCookedDishWeight(id, 500);
    await mod.addCookedDishItem(id, PASTA);
    await mod.updateCookedDishItem(first.id, PASTA);
    await mod.removeCookedDishItem(first.id);
    expect((await mod.getCookedDish(id))?.cooked_weight_g).toBe(500);
  });

  it('lets a dish with portions be renamed, and the portions keep their label', async () => {
    const { mod } = await loadDb();
    const id = await makeDish(mod, 400);
    await mod.addDishPortion({ dishId: id, date: TODAY, grams: 100 });
    await mod.updateCookedDish(id, { name: 'Renamed', cookedOn: YESTERDAY });
    const dish = await mod.getCookedDish(id);
    expect(dish).toMatchObject({ name: 'Renamed', cooked_on: YESTERDAY });
    const [row] = await mod.getFoodLogForDate(TODAY);
    expect(row.label).toBe('Test pasta');
  });

  it('validates the name and date on update', async () => {
    const { mod } = await loadDb();
    const id = await makeDish(mod, 400);
    await expect(mod.updateCookedDish(id, { name: ' ', cookedOn: TODAY })).rejects.toThrow();
    await expect(mod.updateCookedDish(id, { name: 'x'.repeat(61), cookedOn: TODAY })).rejects.toThrow();
    await expect(mod.updateCookedDish(id, { name: 'ok', cookedOn: '2026-13-40' })).rejects.toThrow();
  });
});

describe('listOpenCookedDishes', () => {
  it('leaves out done dishes but keeps their portions in the log', async () => {
    const { mod } = await loadDb();
    const id = await makeDish(mod, 400);
    await mod.addDishPortion({ dishId: id, date: TODAY, grams: 100 });
    const other = await makeDish(mod, null);
    expect((await mod.listOpenCookedDishes()).map((d) => d.id).sort()).toEqual([id, other].sort());

    await mod.markCookedDishDone(id);
    expect((await mod.listOpenCookedDishes()).map((d) => d.id)).toEqual([other]);
    expect(await mod.getFoodLogForDate(TODAY)).toHaveLength(1);
  });

  it('keeps dishes without ingredients and counts the ingredients of each', async () => {
    const { mod } = await loadDb();
    const id = await makeDish(mod, 400);
    const empty = await mod.createCookedDish({ cookedOn: TODAY, cookedWeightG: 500 });
    const counts = Object.fromEntries((await mod.listOpenCookedDishes()).map((d) => [d.id, d.itemCount]));
    expect(counts).toEqual({ [id]: 2, [empty]: 0 });
  });
});

describe('backup and restore', () => {
  it('empties both tables and clears orphan cooked_dish_id when the backup has no keys for them', async () => {
    const { mod, raw } = await loadDb();
    const id = await makeDish(mod, 400);
    await mod.addDishPortion({ dishId: id, date: TODAY, grams: 100 });
    const dump = await mod.dumpAllTables();
    expect(dump.tables.cooked_dish).toHaveLength(1);

    const { cooked_dish: _d, cooked_dish_item: _i, ...withoutKeys } = dump.tables;
    await mod.restoreFromPayload(withoutKeys, dump.schemaVersion);
    const dishes = await raw.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM cooked_dish');
    const items = await raw.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM cooked_dish_item');
    expect([dishes?.n, items?.n]).toEqual([0, 0]);
    const [row] = await mod.getFoodLogForDate(TODAY);
    expect(row.cooked_dish_id).toBeNull();
    expect(row.grams).toBe(100);
  });

  it('round-trips dishes, items and portions when the keys are present', async () => {
    const { mod } = await loadDb();
    const id = await makeDish(mod, 400);
    await mod.addDishPortion({ dishId: id, date: TODAY, grams: 100 });
    const dump = await mod.dumpAllTables();
    await mod.restoreFromPayload(dump.tables, dump.schemaVersion);
    const dish = await mod.getCookedDish(id);
    expect(dish).toMatchObject({ name: 'Test pasta', portionCount: 1, left_g: 300, locked: true });
    expect(dish?.items).toHaveLength(2);
    expect((await mod.getFoodLogForDate(TODAY))[0].cooked_dish_id).toBe(id);
  });

  it('removes items whose dish is missing from the backup', async () => {
    const { mod, raw } = await loadDb();
    const id = await makeDish(mod, 400);
    const dump = await mod.dumpAllTables();
    await mod.restoreFromPayload({ ...dump.tables, cooked_dish: [] }, dump.schemaVersion);
    const items = await raw.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM cooked_dish_item WHERE dish_id = ?', [id]);
    expect(items?.n).toBe(0);
  });
});
