/**
 * getHydrationGoal() returns the stored value only when it is within the
 * stepper's bounds (250-6000 ml), else 2000. Number('') is 0, so blank text is
 * rejected explicitly.
 *
 * Values are written with setSetting() under the unexported key
 * 'hydrationGoalMl' (keep in sync), as the typed setter cannot store garbage.
 */

import { createSqljsDb } from '../testHelpers/sqljsExpoAdapter';

type DatabaseModule = typeof import('../database');

const HYDRATION_GOAL_KEY = 'hydrationGoalMl';
const DEFAULT_HYDRATION_GOAL_ML = 2000;

function loadFreshDatabaseModule(): DatabaseModule {
  jest.resetModules();
  jest.doMock('expo-sqlite', () => ({
    openDatabaseAsync: async () => createSqljsDb(),
    deleteDatabaseAsync: async () => {},
    SQLiteDatabase: class {},
  }));
  return require('../database') as DatabaseModule;
}

describe('getHydrationGoal falls back to the default for invalid/out-of-range stored values (#326)', () => {
  afterEach(() => {
    jest.dontMock('expo-sqlite');
  });

  it.each(['', '  ', 'abc', '0', '-5', '999999'])(
    'returns the 2000 ml default for stored %j',
    async (stored) => {
      const db = loadFreshDatabaseModule();
      await db.initDatabase();

      await db.setSetting(HYDRATION_GOAL_KEY, stored);

      expect(await db.getHydrationGoal()).toBe(DEFAULT_HYDRATION_GOAL_ML);
    }
  );

  it('returns the stored value when it is a valid number within bounds (2500)', async () => {
    const db = loadFreshDatabaseModule();
    await db.initDatabase();

    await db.setSetting(HYDRATION_GOAL_KEY, '2500');

    expect(await db.getHydrationGoal()).toBe(2500);
  });

  it('accepts the lower boundary (250)', async () => {
    const db = loadFreshDatabaseModule();
    await db.initDatabase();

    await db.setSetting(HYDRATION_GOAL_KEY, '250');

    expect(await db.getHydrationGoal()).toBe(250);
  });

  it('accepts the upper boundary (6000)', async () => {
    const db = loadFreshDatabaseModule();
    await db.initDatabase();

    await db.setSetting(HYDRATION_GOAL_KEY, '6000');

    expect(await db.getHydrationGoal()).toBe(6000);
  });

  it('rejects one below the lower boundary (249) and falls back to the default', async () => {
    const db = loadFreshDatabaseModule();
    await db.initDatabase();

    await db.setSetting(HYDRATION_GOAL_KEY, '249');

    expect(await db.getHydrationGoal()).toBe(DEFAULT_HYDRATION_GOAL_ML);
  });

  it('rejects one above the upper boundary (6001) and falls back to the default', async () => {
    const db = loadFreshDatabaseModule();
    await db.initDatabase();

    await db.setSetting(HYDRATION_GOAL_KEY, '6001');

    expect(await db.getHydrationGoal()).toBe(DEFAULT_HYDRATION_GOAL_ML);
  });

  it('returns the default when no setting row exists at all', async () => {
    const db = loadFreshDatabaseModule();
    await db.initDatabase();

    expect(await db.getHydrationGoal()).toBe(DEFAULT_HYDRATION_GOAL_ML);
  });
});
