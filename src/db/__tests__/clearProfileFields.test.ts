/**
 * Clearing a profile height/age field deletes the setting. Storing '' would not
 * do: Number('') is 0, so it would read back as a height of 0.
 */

import { createSqljsDb } from '../testHelpers/sqljsExpoAdapter';

type DatabaseModule = typeof import('../database');

// Mirrors database.ts's unexported SETTING_PROFILE_HEIGHT_CM /
// SETTING_PROFILE_AGE keys — keep in sync if they ever change.
const PROFILE_HEIGHT_KEY = 'profileHeightCm';
const PROFILE_AGE_KEY = 'profileAge';

function loadFreshDatabaseModule(): DatabaseModule {
  jest.resetModules();
  jest.doMock('expo-sqlite', () => ({
    openDatabaseAsync: async () => createSqljsDb(),
    deleteDatabaseAsync: async () => {},
    SQLiteDatabase: class {},
  }));
  return require('../database') as DatabaseModule;
}

describe('clearProfileHeightCm / clearProfileAge (#323 part 2)', () => {
  afterEach(() => {
    jest.dontMock('expo-sqlite');
  });

  it('clears a saved height and age so getUserProfile() returns null, not 0', async () => {
    const db = loadFreshDatabaseModule();
    await db.initDatabase();

    await db.setProfileHeightCm(180);
    await db.setProfileAge(30);
    expect(await db.getUserProfile()).toMatchObject({ heightCm: 180, age: 30 });

    expect(typeof db.clearProfileHeightCm).toBe('function');
    expect(typeof db.clearProfileAge).toBe('function');

    await db.clearProfileHeightCm();
    await db.clearProfileAge();

    const profile = await db.getUserProfile();
    expect(profile.heightCm).toBeNull();
    expect(profile.age).toBeNull();
  });

  it('clearing a field that was never saved does not throw', async () => {
    const db = loadFreshDatabaseModule();
    await db.initDatabase();

    expect(typeof db.clearProfileHeightCm).toBe('function');
    expect(typeof db.clearProfileAge).toBe('function');

    await expect(db.clearProfileHeightCm()).resolves.toBeUndefined();
    await expect(db.clearProfileAge()).resolves.toBeUndefined();

    const profile = await db.getUserProfile();
    expect(profile.heightCm).toBeNull();
    expect(profile.age).toBeNull();
  });

  it('clearing height/age leaves the other profile fields untouched', async () => {
    const db = loadFreshDatabaseModule();
    await db.initDatabase();

    await db.setProfileHeightCm(165);
    await db.setProfileAge(45);
    await db.setProfileSex('female');
    await db.setProfileActivityLevel('active');
    await db.setProfileGoalType('cut');

    expect(typeof db.clearProfileHeightCm).toBe('function');
    expect(typeof db.clearProfileAge).toBe('function');

    await db.clearProfileHeightCm();
    await db.clearProfileAge();

    const profile = await db.getUserProfile();
    expect(profile.heightCm).toBeNull();
    expect(profile.age).toBeNull();
    expect(profile.sex).toBe('female');
    expect(profile.activityLevel).toBe('active');
    expect(profile.goalType).toBe('cut');
  });
});

describe('deleteSetting (#323 part 2)', () => {
  afterEach(() => {
    jest.dontMock('expo-sqlite');
  });

  it('removes a previously-set key so getSetting() returns null', async () => {
    const db = loadFreshDatabaseModule();
    await db.initDatabase();

    await db.setSetting(PROFILE_HEIGHT_KEY, '180');
    expect(await db.getSetting(PROFILE_HEIGHT_KEY)).toBe('180');

    expect(typeof db.deleteSetting).toBe('function');
    await db.deleteSetting(PROFILE_HEIGHT_KEY);

    expect(await db.getSetting(PROFILE_HEIGHT_KEY)).toBeNull();
  });

  it('deleting a key that was never set is a harmless no-op', async () => {
    const db = loadFreshDatabaseModule();
    await db.initDatabase();

    expect(typeof db.deleteSetting).toBe('function');
    await expect(db.deleteSetting(PROFILE_AGE_KEY)).resolves.toBeUndefined();
    expect(await db.getSetting(PROFILE_AGE_KEY)).toBeNull();
  });

  it('deleting one key leaves other keys in app_state untouched', async () => {
    const db = loadFreshDatabaseModule();
    await db.initDatabase();

    await db.setSetting(PROFILE_HEIGHT_KEY, '180');
    await db.setSetting(PROFILE_AGE_KEY, '30');

    expect(typeof db.deleteSetting).toBe('function');
    await db.deleteSetting(PROFILE_HEIGHT_KEY);

    expect(await db.getSetting(PROFILE_HEIGHT_KEY)).toBeNull();
    expect(await db.getSetting(PROFILE_AGE_KEY)).toBe('30');
  });
});

describe('blank stored profile values', () => {
  afterEach(() => {
    jest.dontMock('expo-sqlite');
  });

  it('setSetting(key, "") reads as unset (null)', async () => {
    const db = loadFreshDatabaseModule();
    await db.initDatabase();

    await db.setProfileHeightCm(180);
    await db.setProfileAge(30);

    await db.setSetting(PROFILE_HEIGHT_KEY, '');
    await db.setSetting(PROFILE_AGE_KEY, '');

    const profile = await db.getUserProfile();
    expect(profile.heightCm).toBeNull();
    expect(profile.age).toBeNull();
  });
});
