/**
 * A future or invalid app_start_date must not stop the sync from generating
 * today's row. restoreFromPayload restores the value verbatim, so a backup from
 * a device with a wrong clock can carry one.
 *
 * 'not-a-date' sorts after today as a string, so clamping to today covers it.
 * Only a shape-valid overflow date ("2026-08-99") sorts before today yet lands
 * after it as a Date, which is what needs isValidDateKey.
 */

import { addDays, todayKey } from '../../utils/dates';
import { createSqljsDb } from '../testHelpers/sqljsExpoAdapter';

const START_DATE_KEY = 'app_start_date';
const DAYS_AHEAD = 7;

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

async function setStartDate(db: DatabaseModule, value: string): Promise<void> {
  const rawDb = db.getDatabase();
  await rawDb.runAsync('UPDATE app_state SET value = ? WHERE key = ?', [value, START_DATE_KEY]);
}

function expectedForwardWindow(today: string): string[] {
  const expected: string[] = [];
  for (let i = 0; i <= DAYS_AHEAD; i++) expected.push(addDays(today, i));
  return expected;
}

/**
 * Builds a shape-valid ("\d{4}-\d{2}-\d{2}") but calendar-invalid date key:
 * day 99 of the month before today. As a STRING this sorts BEFORE today
 * (year/month digits are <= today's), so it is not caught by clamping
 * floorISO to todayISO. But `new Date(y, m - 1, 99)` — the calculation
 * `isValidDateKey` round-trips through — overflows day 99 forward past the
 * end of that month, landing on a real Date well AFTER today. That's the
 * only input in this file that actually requires `isValidDateKey` (as
 * opposed to the todayISO clamp) to keep today's row from disappearing.
 */
function previousMonthOverflowDate(today: string): string {
  const [y, m] = today.split('-').map(Number);
  let py = y;
  let pm = m - 1;
  if (pm === 0) {
    pm = 12;
    py -= 1;
  }
  return `${py}-${String(pm).padStart(2, '0')}-99`;
}

describe('syncRollingSchedule() tolerates a bad app_start_date (#301 round 2)', () => {
  afterEach(() => {
    jest.dontMock('expo-sqlite');
  });

  it.each([1, 30])(
    'still generates today..today+DAYS_AHEAD when app_start_date is %i day(s) in the future',
    async (daysInFuture) => {
      const db = loadFreshDatabaseModule();
      await db.initDatabase();

      const today = todayKey();
      const futureStart = addDays(today, daysInFuture);
      await setStartDate(db, futureStart);

      const rawDb = db.getDatabase();
      await rawDb.runAsync('DELETE FROM daily_log');

      await db.syncRollingSchedule();

      const todayRow = await db.getLogByDate(today);
      expect(todayRow).not.toBeNull();

      const rows = await db.getDailyLogsBetween(today, addDays(today, DAYS_AHEAD));
      expect(rows.map((r) => r.date)).toEqual(expectedForwardWindow(today));
    }
  );

  it('does not throw and still fills today..today+DAYS_AHEAD when app_start_date is garbled', async () => {
    const db = loadFreshDatabaseModule();
    await db.initDatabase();

    const today = todayKey();
    await setStartDate(db, 'not-a-date');

    const rawDb = db.getDatabase();
    await rawDb.runAsync('DELETE FROM daily_log');

    await db.syncRollingSchedule(); // must not throw

    const rows = await db.getDailyLogsBetween(today, addDays(today, DAYS_AHEAD));
    expect(rows.map((r) => r.date)).toEqual(expectedForwardWindow(today));
  });

  it('does not throw and still fills today..today+DAYS_AHEAD when app_start_date is a shape-valid but calendar-overflow date (e.g. day 99 of last month)', async () => {
    const db = loadFreshDatabaseModule();
    await db.initDatabase();

    const today = todayKey();
    const garbled = previousMonthOverflowDate(today);
    await setStartDate(db, garbled);

    const rawDb = db.getDatabase();
    await rawDb.runAsync('DELETE FROM daily_log');

    await db.syncRollingSchedule(); // must not throw

    const todayRow = await db.getLogByDate(today);
    expect(todayRow).not.toBeNull();

    const rows = await db.getDailyLogsBetween(today, addDays(today, DAYS_AHEAD));
    expect(rows.map((r) => r.date)).toEqual(expectedForwardWindow(today));
  });

  it('does not throw and still fills today..today+DAYS_AHEAD when app_start_date is empty', async () => {
    const db = loadFreshDatabaseModule();
    await db.initDatabase();

    const today = todayKey();
    await setStartDate(db, '');

    const rawDb = db.getDatabase();
    await rawDb.runAsync('DELETE FROM daily_log');

    await db.syncRollingSchedule(); // must not throw

    const rows = await db.getDailyLogsBetween(today, addDays(today, DAYS_AHEAD));
    expect(rows.map((r) => r.date)).toEqual(expectedForwardWindow(today));
  });
});
