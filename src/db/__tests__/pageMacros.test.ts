import { MIGRATIONS } from '../schema';
import { createSqljsDb, SqljsExpoDb } from '../testHelpers/sqljsExpoAdapter';
import type { Recipe } from '../database';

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

async function loadDb() {
  const raw = await createSqljsDb();
  const mod = await loadOn(raw);
  const source = async () =>
    (await raw.getFirstAsync<Record<string, unknown>>(
      "SELECT * FROM recipe_library WHERE id = 'custom-1'",
    ))?.macros_source;
  return { mod, source };
}

afterEach(() => {
  jest.dontMock('expo-sqlite');
});

const RECIPE: Recipe = {
  id: 'custom-1',
  title: 'Stew',
  category: 'Imported',
  calories: 610,
  protein: 34,
  carbs: 47,
  fat: 31,
  prepTimeMinutes: 20,
  defaultServings: 2,
  ingredients: [{ name: 'Rice', baseQuantity: 200, unit: 'g' }],
  instructions: '',
  freezerTips: '',
};

const PAGE: Recipe = { ...RECIPE, macros_source: 'page' };

describe('migration v44', () => {
  it('upgrades a v43 database and leaves existing recipes NULL', async () => {
    const raw = await createSqljsDb();
    await raw.execAsync('CREATE TABLE schema_version (version INTEGER PRIMARY KEY NOT NULL);');
    for (const m of MIGRATIONS.filter((x) => x.version <= 43)) {
      await raw.execAsync(m.sql);
      await raw.runAsync('INSERT INTO schema_version (version) VALUES (?)', [m.version]);
    }
    await raw.runAsync(
      "INSERT INTO recipe_library (id, title, category, calories, protein, carbs, fat, prepTimeMinutes, defaultServings, ingredients, instructions, freezerTips) VALUES ('custom-1', 'Old', 'Imported', 1, 1, 1, 1, 1, 1, '[]', '', '')",
    );

    await loadOn(raw);

    const row = await raw.getFirstAsync("SELECT * FROM recipe_library WHERE id = 'custom-1'");
    expect(row).toHaveProperty('macros_source', null);
    const version = await raw.getFirstAsync<{ v: number }>('SELECT MAX(version) AS v FROM schema_version');
    expect(version?.v).toBe(44);
  });
});

describe('recipe macro source', () => {
  it('stores page on create and clears it on an update without it', async () => {
    const { mod, source } = await loadDb();
    await mod.createRecipe(PAGE);
    expect(await source()).toBe('page');
    expect((await mod.getRecipeById('custom-1'))?.macros_source).toBe('page');

    await mod.updateRecipe(RECIPE);
    expect(await source()).toBeNull();

    await mod.updateRecipe(PAGE);
    expect(await source()).toBe('page');
  });

  it('follows the imported recipe when an archived one is restored', async () => {
    const { mod, source } = await loadDb();
    await mod.createRecipe(PAGE);
    await mod.deleteRecipe('custom-1');
    await mod.importRecipe(RECIPE);
    expect(await source()).toBeNull();

    await mod.deleteRecipe('custom-1');
    await mod.importRecipe(PAGE);
    expect(await source()).toBe('page');
  });

  it('survives a backup round trip', async () => {
    const { mod, source } = await loadDb();
    await mod.createRecipe(PAGE);
    const { tables, schemaVersion } = await mod.dumpAllTables();
    await mod.updateRecipe(RECIPE);

    await mod.restoreFromPayload(tables, schemaVersion);
    expect(await source()).toBe('page');
  });

  it('restores a backup without the column as NULL', async () => {
    const { mod, source } = await loadDb();
    await mod.createRecipe(PAGE);
    const { tables } = await mod.dumpAllTables();
    for (const row of tables.recipe_library) delete row.macros_source;

    await mod.restoreFromPayload(tables, 43);
    expect(await source()).toBeNull();
  });
});
