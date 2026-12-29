/**
 * getWaterHistory() stops at today: the sync pre-creates rows for today+1..+7
 * with water_ml = 0, which would halve a 7-day average.
 */

import { addDays, todayKey } from '../../utils/dates';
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

describe('getWaterHistory() (#306)', () => {
  afterEach(() => {
    jest.dontMock('expo-sqlite');
  });

  it('excludes future daily_log rows created by the rolling-window sync', async () => {
    const db = loadFreshDatabaseModule();
    await db.initDatabase();

    const today = todayKey();
    const sinceKey = addDays(today, -6);

    // Seed a full past week (today-6..today) with a known water total so
    // the rows are unambiguous.
    for (let i = -6; i <= 0; i++) {
      await db.setWaterForDay(addDays(today, i), 2000);
    }

    // initDatabase() already ran _syncRollingSchedule(), which pre-creates
    // today+1..+7 as daily_log rows with water_ml = 0 (unset). Without an
    // upper bound, getWaterHistory would include those too.
    const rows = await db.getWaterHistory(sinceKey);

    expect(rows).toHaveLength(7);
    for (const row of rows) {
      expect(row.date <= today).toBe(true);
    }
    // The true 7-day average should reflect only the seeded past week.
    const avg = rows.reduce((sum, r) => sum + r.water_ml, 0) / rows.length;
    expect(avg).toBe(2000);
  });
});
