import { addDays, todayKey } from '../../utils/dates';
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

describe('readers of stored JSON with broken items', () => {
  let warn: jest.SpyInstance;

  beforeEach(() => {
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    warn.mockRestore();
    jest.dontMock('expo-sqlite');
  });

  it('a template item without a string id is left out of a new day, which can be ticked', async () => {
    const db = await freshDb();
    const template = JSON.stringify([null, { name: 'No id' }, { id: 'ok', name: 'Good', completed: false }]);
    await db.getDatabase().runAsync('UPDATE weekly_template SET exercises = ?', [template]);
    const date = addDays(todayKey(), -400);

    await db.upsertExerciseCompleted(date, 'ok', true);

    const entry = await db.getLogByDate(date);
    expect(entry?.exercises).toEqual([{ id: 'ok', name: 'Good', completed: true }]);
  });

  it('keeps only ingredient objects with a string name', async () => {
    const db = await freshDb();
    const valid = { name: 'Rice', baseQuantity: 100, unit: 'g' };
    await db
      .getDatabase()
      .runAsync('UPDATE recipe_library SET ingredients = ? WHERE id = ?', [
        JSON.stringify([null, 1, 'a', { name: 2 }, valid]),
        'r001',
      ]);

    expect((await db.getRecipeById('r001'))?.ingredients).toEqual([valid]);
  });

  it('skips a BioForce row that is not JSON', async () => {
    const db = await freshDb();
    const before = await db.getBioForceLibrary();
    await db
      .getDatabase()
      .runAsync('UPDATE bio_force_library SET data = ? WHERE rowid = (SELECT MIN(rowid) FROM bio_force_library)', [
        '{oops',
      ]);

    expect(await db.getBioForceLibrary()).toHaveLength(before.length - 1);
  });
});
