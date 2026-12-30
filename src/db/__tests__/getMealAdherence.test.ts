/**
 * getMealAdherence() stops at today: meals planned ahead cannot have been eaten
 * yet, so they must not count as planned.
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

const RECIPE_ID = 'r001'; // seeded by seedRecipeLibrary()

describe('getMealAdherence() (#307)', () => {
  afterEach(() => {
    jest.dontMock('expo-sqlite');
  });

  it('excludes future planned meals from both planned and consumed counts', async () => {
    const db = loadFreshDatabaseModule();
    await db.initDatabase();

    const today = todayKey();
    const pastDates = [addDays(today, -2), addDays(today, -1)];
    const futureDates = [addDays(today, 1), addDays(today, 2)];

    // Two past meals, both consumed. One row per (date, meal_type), so each date
    // uses 'dinner'.
    for (const date of pastDates) {
      await db.assignMealToPlan(date, 'dinner', RECIPE_ID);
      const row = await db
        .getDatabase()
        .getFirstAsync<{ id: number }>(
          'SELECT id FROM weekly_meal_plan WHERE date = ? AND meal_type = ?',
          [date, 'dinner']
        );
      await db.toggleMealConsumed(row!.id, true);
    }

    // Two future meals, planned but (necessarily) not yet consumed.
    for (const date of futureDates) {
      await db.assignMealToPlan(date, 'dinner', RECIPE_ID);
    }

    const summary = await db.getMealAdherence(30);

    expect(summary.planned).toBe(2);
    expect(summary.consumed).toBe(2);
    expect(summary.adherenceRatio).toBe(1);
  });
});
