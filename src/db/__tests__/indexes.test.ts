/**
 * The v36 indexes are used by the workout_set_log and meal_inventory queries.
 * Runs on sql.js so EXPLAIN QUERY PLAN reflects the real planner.
 */

import path from 'path';
import initSqlJs, { Database, SqlJsStatic } from 'sql.js';
import { MIGRATIONS } from '../schema';
import {
  WORKOUT_SETS_FOR_DAY_SQL,
  WORKOUT_HISTORY_SQL,
  WORKOUT_HISTORY_SINCE_SQL,
  WORKOUT_LAST_SET_SQL,
} from '../database';

let SQL: SqlJsStatic;

beforeAll(async () => {
  SQL = await initSqlJs({
    locateFile: (file: string) =>
      path.join(
        path.dirname(require.resolve('sql.js/dist/sql-wasm.js')),
        file
      ),
  });
}, 30_000);

/** Builds a fresh in-memory DB with every migration applied, in order. */
function buildMigratedDb(): Database {
  const db = new SQL.Database();
  db.run(
    'CREATE TABLE IF NOT EXISTS schema_version (version INTEGER PRIMARY KEY NOT NULL);'
  );
  for (const migration of MIGRATIONS) {
    db.run(migration.sql);
    db.run('INSERT OR IGNORE INTO schema_version (version) VALUES (?)', [migration.version]);
  }
  return db;
}

/** Returns the `detail` column of every EXPLAIN QUERY PLAN row, joined. */
function planDetail(db: Database, sql: string, params: string[] = []): string {
  const res = db.exec(`EXPLAIN QUERY PLAN ${sql}`, params);
  expect(res.length).toBeGreaterThan(0);
  const detailIdx = res[0].columns.indexOf('detail');
  return (res[0].values as unknown[][]).map((row) => String(row[detailIdx])).join(' | ');
}

function usesIndex(detail: string, indexName: string): boolean {
  return (
    detail.includes(`USING INDEX ${indexName}`) ||
    detail.includes(`USING COVERING INDEX ${indexName}`)
  );
}

describe('v36 indexes (#331)', () => {
  let db: Database;

  beforeAll(() => {
    db = buildMigratedDb();
  });

  afterAll(() => {
    db.close();
  });

  // No "v36 is the latest" check: later migrations get appended.
  it('v36 exists exactly once and immediately follows v35', () => {
    const v35Entries = MIGRATIONS.filter((m) => m.version === 35);
    const v36Entries = MIGRATIONS.filter((m) => m.version === 36);
    expect(v35Entries).toHaveLength(1);
    expect(v36Entries).toHaveLength(1);
    expect(v36Entries[0].version).toBe(v35Entries[0].version + 1);
  });

  it('sqlite_master has all three v36 index names after all migrations', () => {
    const res = db.exec("SELECT name FROM sqlite_master WHERE type = 'index'");
    const names = (res[0].values as [string][]).map(([n]) => n);
    expect(names).toContain('idx_workout_set_log_date');
    expect(names).toContain('idx_workout_set_log_exercise_date');
    expect(names).toContain('idx_meal_inventory_recipe');
  });

  it("getWorkoutSetsForDay's query uses idx_workout_set_log_date_exercise_set_index with no sort", () => {
    const detail = planDetail(db, WORKOUT_SETS_FOR_DAY_SQL, ['2024-01-01']);
    expect(usesIndex(detail, 'idx_workout_set_log_date_exercise_set_index')).toBe(true);
    expect(detail).not.toContain('TEMP B-TREE');
  });

  // A partial sort (TEMP B-TREE FOR RIGHT PART OF ORDER BY) is accepted here:
  // the index yields rows by date, only set_index needs sorting within a date.
  it("getWorkoutHistory's queries use idx_workout_set_log_exercise_date", () => {
    const since = planDetail(db, WORKOUT_HISTORY_SINCE_SQL, ['Bench Press', '2024-01-01']);
    const all = planDetail(db, WORKOUT_HISTORY_SQL, ['Bench Press']);
    expect(usesIndex(since, 'idx_workout_set_log_exercise_date')).toBe(true);
    expect(usesIndex(all, 'idx_workout_set_log_exercise_date')).toBe(true);
  });

  it("getLastSetForExercise's query uses idx_workout_set_log_exercise_date", () => {
    const detail = planDetail(db, WORKOUT_LAST_SET_SQL, ['Bench Press', '2024-01-01']);
    expect(usesIndex(detail, 'idx_workout_set_log_exercise_date')).toBe(true);
  });

  it("the meal_inventory active-stock query (WHERE recipe_id = ? AND portions_available > 0) uses idx_meal_inventory_recipe", () => {
    const detail = planDetail(
      db,
      "SELECT * FROM meal_inventory WHERE recipe_id = 'rTest' AND portions_available > 0"
    );
    expect(usesIndex(detail, 'idx_meal_inventory_recipe')).toBe(true);
  });

  it("re-running v36's SQL is a no-op", () => {
    const v36 = MIGRATIONS.find((m) => m.version === 36)!;
    expect(() => db.run(v36.sql)).not.toThrow();

    const res = db.exec("SELECT name FROM sqlite_master WHERE type = 'index'");
    const names = (res[0].values as [string][]).map(([n]) => n);
    const countOf = (n: string) => names.filter((x) => x === n).length;
    expect(countOf('idx_workout_set_log_date')).toBe(1);
    expect(countOf('idx_workout_set_log_exercise_date')).toBe(1);
    expect(countOf('idx_meal_inventory_recipe')).toBe(1);
  });
});
