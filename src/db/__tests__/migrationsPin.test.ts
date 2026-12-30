import { MIGRATIONS } from '../schema';
import pin from './migrations.pin.json';

describe('MIGRATIONS is append-only', () => {
  it('keeps every shipped entry unchanged and in place', () => {
    const shipped = MIGRATIONS.slice(0, pin.length).map((m) => ({
      version: m.version,
      sql: m.sql,
      precondition: !!m.precondition,
    }));
    expect(shipped).toEqual(pin);
  });

  it('numbers every entry 1 to n', () => {
    expect(MIGRATIONS.map((m) => m.version)).toEqual(MIGRATIONS.map((_, i) => i + 1));
  });

  it('v37 still refuses to run once its index exists', async () => {
    const v37 = MIGRATIONS.find((m) => m.version === 37)!;
    const db = { getFirstAsync: async <T>() => ({ name: 'idx' }) as T };
    await expect(v37.precondition!(db)).rejects.toThrow(
      'Migration v37 precondition failed: idx_workout_set_log_date_exercise_set_index already exists. ' +
        "v37's renumber UPDATE must only run while that unique index does NOT exist, because a row-by-row " +
        'renumber over gapped data can transiently collide even though the finished result is unique. ' +
        'Drop the index before running v37 (restoreFromPayload does exactly that), or skip v37 if it has already been applied.'
    );
  });
});
