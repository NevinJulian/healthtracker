import { createSqljsDb } from '../testHelpers/sqljsExpoAdapter';

type DatabaseModule = typeof import('../database');

function loadFreshDb(): DatabaseModule {
  jest.resetModules();
  jest.doMock('expo-sqlite', () => ({
    openDatabaseAsync: async () => createSqljsDb(),
    deleteDatabaseAsync: async () => {},
    SQLiteDatabase: class {},
  }));
  return require('../database') as DatabaseModule;
}

describe('gym tracking mode', () => {
  afterEach(() => {
    jest.dontMock('expo-sqlite');
  });

  it('defaults to full', async () => {
    const db = loadFreshDb();
    await db.initDatabase();
    expect(await db.getGymTrackingMode()).toBe('full');
  });

  it('round-trips attendance and full', async () => {
    const db = loadFreshDb();
    await db.initDatabase();
    await db.setGymTrackingMode('attendance');
    expect(await db.getGymTrackingMode()).toBe('attendance');
    await db.setGymTrackingMode('full');
    expect(await db.getGymTrackingMode()).toBe('full');
  });

  it.each(['', 'Attendance', 'ATTENDANCE', 'garbled', ' attendance'])(
    'reads %p as full',
    async (stored) => {
      const db = loadFreshDb();
      await db.initDatabase();
      await db.setSetting('gymTrackingMode', stored);
      expect(await db.getGymTrackingMode()).toBe('full');
    }
  );

  it('rejects any other value without writing', async () => {
    const db = loadFreshDb();
    await db.initDatabase();
    await db.setGymTrackingMode('attendance');
    await expect(db.setGymTrackingMode('nope' as never)).rejects.toThrow(RangeError);
    expect(await db.getGymTrackingMode()).toBe('attendance');
  });

  it('survives a dump and restore', async () => {
    const db = loadFreshDb();
    await db.initDatabase();
    await db.setGymTrackingMode('attendance');
    const dump = await db.dumpAllTables();
    await db.setGymTrackingMode('full');
    await db.restoreFromPayload(dump.tables, dump.schemaVersion);
    expect(await db.getGymTrackingMode()).toBe('attendance');
  });

  it('leaves sets and the weekly template untouched when switching', async () => {
    const db = loadFreshDb();
    await db.initDatabase();
    await db.logWorkoutSet('2024-03-01', 'Bench Press', { reps: 8, weightKg: 60 });
    const snapshot = async () => ({
      sets: await db.getWorkoutSetsBetween('2024-01-01', '2024-12-31'),
      template: await db.getWeeklyTemplate(),
    });
    const before = await snapshot();
    await db.setGymTrackingMode('attendance');
    expect(await snapshot()).toEqual(before);
    await db.setGymTrackingMode('full');
    expect(await snapshot()).toEqual(before);
  });
});
