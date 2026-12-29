/**
 * Database layer for the 7-Day Rolling Window architecture.
 *
 * Fixes applied previously:
 *   - #34  Better error propagation
 *   - #35  Multi-row INSERT replaced by versioned individual statements
 *   - #36  _db singleton only assigned after full successful init
 *   - #37  SELECT moved outside withTransactionAsync
 *   - #38  _db reset to null on failure
 *   - #39  Versioned migration runner using schema_version table
 *   - Old-schema check: refuses to start on an incompatible daily_log
 *
 * Feature additions (issue #40):
 *   - Exercise[] JSON column on weekly_template and daily_log
 *   - upsertExerciseCompleted() — toggles a single exercise in the JSON array
 *   - updateTemplateExercises() — replaces the full exercise list for a weekday
 */

import * as SQLite from 'expo-sqlite';
import { CREATE_SCHEMA_VERSION_TABLE, MIGRATIONS, RESTORE_SLOT_DEDUPE_SQL, RESTORE_SET_INDEX_SQL, Exercise } from './schema';
import { bioForceExercises } from '../../bioForceExercises';
import { recipes } from '../data/recipes';
import { shoppingKey, mergedQuantity } from '../data/shoppingMerge';
import { CALORIE_GOAL_MAX, CALORIE_GOAL_MIN, NUTRITION_GOALS, NutritionGoals } from '../nutrition/goals';
import { dishTotals, dishPortionMacros, leftGrams, type DishTotals } from './dishMath';
import type { Sex, ActivityLevel, GoalType } from '../nutrition/tdee';
import {
  localDateKey,
  addDays as _addDaysKey,
  daysBetween as _daysBetweenKey,
  dateKeyToLocalDate,
  TIME_PATTERN,
} from '../utils/dates';

// Re-export NutritionGoals so screens only need to import from database.ts
export type { NutritionGoals };
export type { DishTotals };
export { dishPortionMacros };

// Re-export profile types from tdee.ts so callers only ever import from database.ts
export type { Sex, ActivityLevel, GoalType };

export interface RecipeIngredient {
  name: string;
  baseQuantity: number;
  unit: string;
}

export interface Recipe {
  id: string;
  title: string;
  category: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  prepTimeMinutes: number;
  defaultServings: number;
  ingredients: RecipeIngredient[];
  instructions: string;
  freezerTips: string;
  macros_source?: 'page' | null;
}

export interface ShoppingListItem {
  id: number;
  ingredient_name: string;
  total_quantity: number;
  unit: string;
  is_checked: boolean;
}

export interface BioForceExercise {
  id: number;
  title: string;
  muscleGroup: string;
  primaryMuscles: string[];
  secondaryMuscles: string[];
  difficulty: string;
  cablePosition: string;
  attachment: string;
  seat: string;
  sets: string;
  reps: string;
  description: string;
  tips: string[];
  videoId: string;
  videoTitle: string;
}

export interface MealInventoryItem {
  id: number;
  recipe_id: string;
  portions_available: number;
  date_cooked: string;
}

export interface WeeklyMealPlanItem {
  id: number;
  date: string;
  meal_type: string;
  recipe_id: string;
  is_consumed: boolean;
  /**
   * meal_inventory.id this row's tick debited (v34, #302). Set when a tick
   * finds stock to debit; NULL when ticked with no stock, when never
   * consumed, or on legacy rows ticked before this column existed. Untick
   * credits back exactly this batch (never "most recent") and never an
   * INSERT fallback — see toggleMealConsumed.
   */
  consumed_from_inventory_id: number | null;
}

// Re-export Exercise so screens only import from database.ts
export type { Exercise };

// ─────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────

const DB_NAME = 'healthtracker.db';
const START_DATE_KEY = 'app_start_date';

const KG_PER_CYCLE = 5;
const CYCLE_DAYS = 21;
const DAYS_AHEAD = 7;
const DAYS_HISTORY = 7;
const BACKFILL_CAP_DAYS = 90;

let _db: SQLite.SQLiteDatabase | null = null;

// ─────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────

export interface WeeklyTemplateDay {
  day_of_week: number;
  walking_task: string;
  hammer_task: string;
  is_rest_day: boolean;
  is_meal_prep_day: boolean;
  exercises: Exercise[];
}

export interface AdditionalWorkout {
  id: string;
  name: string;
  muscle_group?: string;
  sets?: string;
  reps?: string;
  completed: boolean;
}

export interface DailyLogEntry {
  date: string;
  walking_task: string;
  hammer_task: string;
  walk_completed: boolean;
  hammer_completed: boolean;
  fasting_completed: boolean;
  is_rest_day: boolean;
  is_meal_prep_day: boolean;
  exercises: Exercise[];
  body_weight: number | null;
  additional_workouts: AdditionalWorkout[];
  /** Columns whose stored text the writers would refuse; absent when all are readable. */
  unreadable?: CorruptJsonColumn[];
}

// ─────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────

/**
 * Return a YYYY-MM-DD string for `date` using LOCAL calendar getters.
 * Re-exported from src/utils/dates so that screens importing toISODate from
 * database.ts continue to work without changes.
 *
 * Issue #279: previously this was defined inline here using local getters,
 * which was already correct.  Now delegated to the canonical utility so there
 * is exactly one implementation.
 */
export function toISODate(date: Date = new Date()): string {
  return localDateKey(date);
}

function buildHammerTask(base: string, isRestDay: boolean, daysDiff: number): string {
  if (isRestDay) return `${base} @ Light Weight`;
  const cycle = Math.max(0, Math.floor(daysDiff / CYCLE_DAYS));
  if (cycle === 0) return `${base} @ Baseline`;
  return `${base} @ Baseline + ${cycle * KG_PER_CYCLE}kg`;
}

/**
 * True when `value` is a syntactically valid YYYY-MM-DD date key that
 * round-trips through the Date constructor to the same calendar day
 * (rejects both the wrong shape and overflow like "2026-13-40").
 */
function isValidDateKey(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
}

/**
 * The start date the schedule should use: the stored `app_start_date` when it
 * is a valid date not after today, otherwise today. `garbled` is true only
 * when the stored value is present but not a valid date key.
 */
async function _readEffectiveStartDate(
  db: SQLite.SQLiteDatabase
): Promise<{ date: string; garbled: boolean }> {
  const row = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM app_state WHERE key = ?',
    [START_DATE_KEY]
  );
  const todayISO = toISODate();
  if (!row) return { date: todayISO, garbled: false };
  if (!isValidDateKey(row.value)) return { date: todayISO, garbled: true };
  return { date: row.value > todayISO ? todayISO : row.value, garbled: false };
}

/** Safely parse a JSON string as Exercise[]; returns [] on any error. */
function parseExercises(raw: string | null | undefined): Exercise[] {
  try {
    const parsed = JSON.parse(raw ?? '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export type CorruptJsonColumn = 'exercises' | 'additional_workouts';

export class CorruptJsonError extends Error {
  readonly column: CorruptJsonColumn;
  readonly date: string;

  constructor(caller: string, column: CorruptJsonColumn, date: string) {
    super(`[DB] ${caller}: malformed ${column} JSON for date=${date}`);
    this.name = 'CorruptJsonError';
    this.column = column;
    this.date = date;
  }
}

function _isStoredItem(item: unknown): boolean {
  return (
    typeof item === 'object' &&
    item !== null &&
    !Array.isArray(item) &&
    typeof (item as { id?: unknown }).id === 'string'
  );
}

/**
 * Strict parse for the write path: a stored array is valid only when every item
 * is a non-array object with a string id. Anything else is refused rather than
 * coerced to [] and persisted, which would destroy the stored text.
 */
function _parseStoredArray(
  raw: string | null | undefined
): { ok: true; value: unknown[] } | { ok: false } {
  try {
    const parsed: unknown = JSON.parse(raw ?? '[]');
    return Array.isArray(parsed) && parsed.every(_isStoredItem)
      ? { ok: true, value: parsed }
      : { ok: false };
  } catch {
    return { ok: false };
  }
}

function _tryParseExercisesForWrite(
  raw: string | null | undefined
): { ok: true; value: Exercise[] } | { ok: false } {
  const result = _parseStoredArray(raw);
  return result.ok ? { ok: true, value: result.value as Exercise[] } : { ok: false };
}

function _isValidStoredArray(raw: string | null | undefined): boolean {
  return _parseStoredArray(raw).ok;
}

function parseAdditionalWorkouts(raw: string | null | undefined): AdditionalWorkout[] {
  try {
    const parsed = JSON.parse(raw ?? '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

// ─────────────────────────────────────────────
// Write serialisation (#369)
// ─────────────────────────────────────────────

/**
 * One app-wide queue that every unit of work that writes runs through.
 *
 * Why (#369): the app has one expo-sqlite connection, and expo-sqlite's
 * withTransactionAsync is a bare BEGIN / task / COMMIT with ROLLBACK in the
 * catch, and nothing queues. If transaction B's BEGIN lands while A's is
 * open, the BEGIN fails and B's catch runs ROLLBACK, which rolls back A.
 * A then carries on autocommitting whatever statements it has left, so it
 * ends up TORN: half undone, half persisted. Separately, any plain statement
 * issued while a transaction is open joins that transaction and shares its
 * fate.
 *
 * The queue is a promise chain (the same idiom #319 used for one writer).
 * Each unit starts only after the previous one has settled, so no two units
 * ever overlap on the connection.
 *
 * The boundary is the whole unit of work (read, compute, BEGIN…COMMIT), not
 * just the transaction. _syncRollingSchedule() deliberately reads outside
 * its transaction (#37). If only the transaction were queued, a sync that
 * pre-read mid-restore would run its exercises backfill afterwards from a
 * stale snapshot, overwriting restored rows.
 *
 * Rules:
 *   - Queue at the public entry point only. A queued unit must never call
 *     another queued function: it would wait for itself and wedge every
 *     write in the app. Internal helpers (_…Impl, _creditPortion, …) are
 *     never queued, and a queued unit calls those instead of the exports.
 *   - A unit is DB work only. Never await user input or the network inside
 *     one, or every write in the app waits for it.
 */
let _writeQueue: Promise<void> = Promise.resolve();

/** Name of the unit currently running on the write queue, or null when idle. */
let _writeQueueHolder: string | null = null;

/**
 * Reentrancy detection, __DEV__ only.
 *
 * A queued unit that calls another queued function waits for itself
 * forever, and every write in the app queues up behind it. The primary
 * guard is static: writeQueueRules.test.ts fails if anything in this module
 * calls a queued export. This is the runtime backstop, for whatever gets
 * past that (a helper passed in from outside, say).
 *
 * It can't simply check "is the caller inside the unit holding the queue?".
 * Hermes has no async context, so after the holder's first await a nested
 * call and an ordinary concurrent call from another screen look identical.
 * What does tell them apart is DB activity. A holder that is deadlocked on a
 * nested call is awaiting that call, so it has no DB statement in flight
 * and issues no new ones. A long but healthy unit, such as a restore, always
 * has one in flight or has just finished one. So when a call is waiting and
 * the holder has had no DB call in flight for WRITE_QUEUE_STALL_MS, the
 * WAITING call is rejected with an error naming both functions. That breaks
 * the cycle: the holder's await rejects, its transaction rolls back, and the
 * queue moves on. The failure surfaces at the call site instead of the app
 * silently freezing.
 *
 * Activity is counted on the connection's statement methods (see
 * _trackDbActivity). A unit that awaits something other than the DB for
 * that long breaks the "DB work only" rule above, so it is reported too.
 * Statements run through prepareAsync()'s executeAsync aren't counted.
 * Only the init-time library seeds use those, and nothing can be waiting
 * behind them.
 */
const WRITE_QUEUE_STALL_MS = 2000;
let _dbCallsInFlight = 0;
let _lastDbActivityAt = 0;

function _isDev(): boolean {
  return typeof __DEV__ !== 'undefined' && __DEV__;
}

const _TRACKED_DB_METHODS = ['execAsync', 'runAsync', 'getFirstAsync', 'getAllAsync', 'prepareAsync'] as const;

/**
 * Wraps the connection's statement methods (as own properties, so identity
 * is unchanged) to keep _dbCallsInFlight / _lastDbActivityAt current.
 * withTransactionAsync is deliberately NOT wrapped. It stays "in flight"
 * for the whole task, including while a deadlocked task awaits a nested
 * call, which would hide exactly the stall this detects. Its own BEGIN,
 * COMMIT and ROLLBACK go through execAsync and are counted there.
 */
function _trackDbActivity(db: SQLite.SQLiteDatabase): void {
  const target = db as unknown as Record<string, unknown>;
  for (const method of _TRACKED_DB_METHODS) {
    const original = target[method];
    if (typeof original !== 'function') continue;
    target[method] = function (this: unknown, ...args: unknown[]) {
      _dbCallsInFlight++;
      _lastDbActivityAt = Date.now();
      const settle = () => {
        _dbCallsInFlight--;
        _lastDbActivityAt = Date.now();
      };
      let result: unknown;
      try {
        result = original.apply(this, args);
      } catch (err) {
        settle();
        throw err;
      }
      const thenable = result as { then?: unknown } | null | undefined;
      if (thenable && typeof thenable.then === 'function') {
        (result as Promise<unknown>).then(settle, settle);
      } else {
        settle();
      }
      return result;
    };
  }
}

function _enqueueWrite<T>(name: string, unit: () => Promise<T>): Promise<T> {
  let started = false;
  let abandoned = false;
  const run = _writeQueue.then(async () => {
    if (abandoned) {
      // Rejected by the stall detector below; the caller already has that
      // error and must not have this unit run behind its back afterwards.
      throw new Error(`[DB] ${name}: abandoned after a write-queue stall`);
    }
    started = true;
    _writeQueueHolder = name;
    _lastDbActivityAt = Date.now();
    try {
      return await unit();
    } finally {
      _writeQueueHolder = null;
    }
  });
  // Swallow the rejection on the CHAIN link only (not on `run`, which the
  // caller still sees) so a failed unit doesn't wedge the ones behind it.
  _writeQueue = run.then(
    () => undefined,
    () => undefined
  );

  if (!_isDev() || _writeQueueHolder === null) return run;

  // Something holds the queue, so this call waits. Watch for the holder
  // stalling (see WRITE_QUEUE_STALL_MS above).
  return new Promise<T>((resolve, reject) => {
    const timer = setInterval(() => {
      if (started) {
        clearInterval(timer);
        return;
      }
      const holder = _writeQueueHolder;
      if (
        holder !== null &&
        _dbCallsInFlight === 0 &&
        Date.now() - _lastDbActivityAt >= WRITE_QUEUE_STALL_MS
      ) {
        clearInterval(timer);
        abandoned = true;
        reject(
          new Error(
            `[DB] Write-queue reentrancy (#369): ${name}() is waiting behind ${holder}(), ` +
              `which has made no DB call for ${WRITE_QUEUE_STALL_MS}ms. Almost certainly ` +
              `${holder}() (or a helper it calls) calls ${name}() from inside its own queued ` +
              `unit, which would wait for itself forever. Call the internal _…Impl function ` +
              `instead of the queued export.`
          )
        );
      }
    }, WRITE_QUEUE_STALL_MS / 4);
    run.then(
      (value) => {
        clearInterval(timer);
        resolve(value);
      },
      (err) => {
        clearInterval(timer);
        reject(err);
      }
    );
  });
}

// ─────────────────────────────────────────────
// Versioned migration runner
// ─────────────────────────────────────────────

async function runMigrations(db: SQLite.SQLiteDatabase): Promise<void> {
  await db.execAsync(CREATE_SCHEMA_VERSION_TABLE);

  const appliedRows = await db.getAllAsync<{ version: number }>(
    'SELECT version FROM schema_version ORDER BY version ASC'
  );
  const applied = new Set(appliedRows.map((r) => r.version));

  for (const migration of MIGRATIONS) {
    if (applied.has(migration.version)) continue;
    console.log(`[DB] Applying migration v${migration.version}…`);
    // Each migration's SQL and its schema_version bookkeeping row commit or
    // roll back together (#314). A per-migration transaction — not one
    // transaction around the whole loop — so a kill/throw partway through
    // this migration can't leave its schema/data change applied without a
    // recorded version (which would re-apply it forever on relaunch, or
    // double-apply a data migration like v35), while migrations that already
    // committed on an earlier run stay committed.
    await db.withTransactionAsync(async () => {
      // Invariants this migration's SQL depends on are checked here, inside
      // its transaction: a throw rolls back both the SQL and the version row
      // and surfaces a message naming the invariant, instead of a bare
      // constraint error from the middle of the statement (#317).
      if (migration.precondition) await migration.precondition(db);
      await db.execAsync(migration.sql);
      await db.runAsync('INSERT INTO schema_version (version) VALUES (?)', [migration.version]);
    });
    console.log(`[DB] Migration v${migration.version} applied ✓`);
  }
}

async function seedBioForceLibrary(db: SQLite.SQLiteDatabase): Promise<void> {
  // Check if we already have exercises
  const countRow = await db.getFirstAsync<{ count: number }>(
    'SELECT COUNT(*) as count FROM bio_force_library'
  );
  if (countRow && countRow.count > 0) return;

  console.log('[DB] Seeding Bio Force Library...');
  const insertStmt = await db.prepareAsync(
    'INSERT INTO bio_force_library (id, name, muscle_group, description, video_url, data) VALUES (?, ?, ?, ?, ?, ?)'
  );
  
  try {
    await db.withTransactionAsync(async () => {
      for (const ex of bioForceExercises) {
        await insertStmt.executeAsync([
          ex.id,
          ex.title,
          ex.muscleGroup,
          ex.description,
          ex.videoId ? `https://www.youtube.com/watch?v=${ex.videoId}` : '',
          JSON.stringify(ex),
        ]);
      }
    });
  } finally {
    await insertStmt.finalizeAsync().catch((e) => console.warn('[DB] finalize failed:', e));
  }
  console.log('[DB] Bio Force Library seeded ✓');
}

async function seedRecipeLibrary(db: SQLite.SQLiteDatabase): Promise<void> {
  const countRow = await db.getFirstAsync<{ count: number }>(
    'SELECT COUNT(*) as count FROM recipe_library'
  );
  if (countRow && countRow.count > 0) return;

  console.log('[DB] Seeding Recipe Library...');
  const insertStmt = await db.prepareAsync(
    `INSERT OR IGNORE INTO recipe_library 
      (id, title, category, calories, protein, carbs, fat, prepTimeMinutes, defaultServings, ingredients, instructions, freezerTips)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  
  try {
    await db.withTransactionAsync(async () => {
      for (const r of recipes) {
        await insertStmt.executeAsync([
          r.id,
          r.title,
          r.category,
          r.calories,
          r.protein,
          r.carbs,
          r.fat,
          r.prepTimeMinutes,
          r.defaultServings,
          JSON.stringify(r.ingredients),
          r.instructions,
          r.freezerTips || '',
        ]);
      }
    });
  } finally {
    await insertStmt.finalizeAsync().catch((e) => console.warn('[DB] finalize failed:', e));
  }
  console.log('[DB] Recipe Library seeded ✓');
}

// ─────────────────────────────────────────────
// Old-schema check
// ─────────────────────────────────────────────

async function assertCompatibleSchema(db: SQLite.SQLiteDatabase): Promise<void> {
  const columns = await db.getAllAsync<{ name: string }>(
    'PRAGMA table_info(daily_log)'
  );

  if (columns.length === 0) return;
  if (columns.some((c) => c.name === 'date')) return;

  throw new Error(
    'Your saved data uses an old format that this version cannot read: ' +
    'the daily_log table has no date column. Nothing was changed or deleted. ' +
    'Tap Save data to export a copy of your data.'
  );
}

// ─────────────────────────────────────────────
// Rolling schedule sync — internal impl
// ─────────────────────────────────────────────

type WeeklyTemplateRow = {
  day_of_week: number;
  walking_task: string;
  hammer_task: string;
  is_rest_day: number;
  is_meal_prep_day: number;
  exercises: string;
};

/** The daily_log column values a freshly-generated row for a date should have. */
interface DailyLogRowValues {
  date: string;
  walking_task: string;
  hammer_task: string;
  is_rest_day: number;
  is_meal_prep_day: number;
  exercises: string;
}

/**
 * Pure per-date row-value computation — the weekly_template lookup by
 * day_of_week, exercises reset, and buildHammerTask progression that used to
 * live inline in _syncRollingSchedule()'s loop. Extracted (#305) so
 * _syncRollingSchedule() and _ensureDailyLogRow() share exactly one
 * implementation and can never drift apart.
 *
 * `startDateISO` must come from _readEffectiveStartDate().
 *
 * Returns null when weekly_template has no row for `targetISO`'s weekday —
 * shouldn't happen given the 7-row invariant (CLAUDE.md), but
 * weekly_template is user-editable data, not a compile-time guarantee, so
 * both callers must handle it rather than assume it.
 */
function _buildDailyLogRowValues(
  targetISO: string,
  templateMap: Map<number, WeeklyTemplateRow>,
  startDateISO: string
): DailyLogRowValues | null {
  const dow = dateKeyToLocalDate(targetISO).getDay();
  const template = templateMap.get(dow);
  if (!template) return null;

  // Parse template exercises (reset completed → false)
  const templateExercises = parseExercises(template.exercises).filter(_isStoredItem);
  const baseExercises = templateExercises.map((ex) => ({ ...ex, completed: false }));
  const baseExercisesJson = JSON.stringify(baseExercises);

  const daysDiff = _daysBetweenKey(startDateISO, targetISO);
  const hammerWithWeight = buildHammerTask(
    template.hammer_task,
    template.is_rest_day === 1,
    daysDiff
  );

  return {
    date: targetISO,
    walking_task: template.walking_task,
    hammer_task: hammerWithWeight,
    is_rest_day: template.is_rest_day,
    is_meal_prep_day: template.is_meal_prep_day,
    exercises: baseExercisesJson,
  };
}

async function _syncRollingSchedule(db: SQLite.SQLiteDatabase): Promise<void> {
  const { date: startDateISO, garbled: startDateGarbled } = await _readEffectiveStartDate(db);

  const templateRows = await db.getAllAsync<WeeklyTemplateRow>('SELECT * FROM weekly_template');

  const templateMap = new Map<number, WeeklyTemplateRow>();
  for (const row of templateRows) {
    templateMap.set(row.day_of_week, row);
  }

  const todayISO = toISODate();
  // Gates the existing-row exercises backfill. Deliberately narrower than the
  // insert range: retro-filling old rows would invent history.
  const cutoffISO = _addDaysKey(todayISO, -DAYS_HISTORY);
  // MISSING rows are inserted up to BACKFILL_CAP_DAYS back, never before the start date.
  const backfillFloorISO = _addDaysKey(todayISO, -BACKFILL_CAP_DAYS);
  const floorISO = startDateISO > backfillFloorISO ? startDateISO : backfillFloorISO;

  // Pre-fetch existing rows with their exercises OUTSIDE the transaction (#37)
  const existingRows = await db.getAllAsync<{ date: string; exercises: string }>(
    'SELECT date, exercises FROM daily_log WHERE date >= ?',
    [floorISO]
  );
  const existingDates = new Set(existingRows.map((r) => r.date));

  type InsertParams = [string, string, string, number, number, string];
  const inserts: InsertParams[] = [];

  // Backfill: existing entries whose exercises are empty but template now has them
  type BackfillParams = [string, string]; // [exercisesJson, date]
  const backfills: BackfillParams[] = [];

  const startOffset = _daysBetweenKey(todayISO, floorISO);
  for (let offset = startOffset; offset <= DAYS_AHEAD; offset++) {
    const targetISO = _addDaysKey(todayISO, offset);
    const rowValues = _buildDailyLogRowValues(targetISO, templateMap, startDateISO);
    if (!rowValues) continue;

    if (existingDates.has(targetISO)) {
      // Row exists — check if exercises need to be backfilled. Restricted to
      // the pre-#301 range (cutoffISO..today+DAYS_AHEAD): dates further back
      // than that were never visited by this pass before #301 widened the
      // insert range below, and must stay untouched (see cutoffISO comment).
      if (targetISO >= cutoffISO) {
        const existing = existingRows.find((r) => r.date === targetISO);
        const current = _tryParseExercisesForWrite(existing?.exercises);
        if (!current.ok) {
          console.warn(`[DB] syncRollingSchedule: skipping backfill, malformed exercises for ${targetISO}`);
          continue;
        }
        const templateExerciseCount = parseExercises(rowValues.exercises).length;
        if (current.value.length === 0 && templateExerciseCount > 0) {
          backfills.push([rowValues.exercises, targetISO]);
        }
      }
      continue;
    }

    inserts.push([
      rowValues.date,
      rowValues.walking_task,
      rowValues.hammer_task,
      rowValues.is_rest_day,
      rowValues.is_meal_prep_day,
      rowValues.exercises,
    ]);
  }

  if (!startDateGarbled && inserts.length === 0 && backfills.length === 0) return;

  await db.withTransactionAsync(async () => {
    if (startDateGarbled) {
      await db.runAsync('UPDATE app_state SET value = ? WHERE key = ?', [
        startDateISO,
        START_DATE_KEY,
      ]);
    }
    for (const params of inserts) {
      await db.runAsync(
        `INSERT OR IGNORE INTO daily_log
           (date, walking_task, hammer_task, is_rest_day, is_meal_prep_day, exercises)
         VALUES (?, ?, ?, ?, ?, ?)`,
        params
      );
    }
    // Backfill exercises into rows that currently have an empty array
    for (const [exercisesJson, date] of backfills) {
      await db.runAsync(
        'UPDATE daily_log SET exercises = ? WHERE date = ?',
        [exercisesJson, date]
      );
    }
  });
}

// ─────────────────────────────────────────────
// Ensure-row helper for daily_log writers (#305)
// ─────────────────────────────────────────────

/**
 * Ensure a daily_log row exists for `date`. If missing, inserts one using
 * exactly the column values _syncRollingSchedule() would generate for that
 * date — same weekly_template lookup, same effective start date, same
 * exercises reset — via the shared _buildDailyLogRowValues()
 * builder, so an on-demand row can never drift from what the next sync
 * would have produced for it. `INSERT OR IGNORE` makes this safe to call
 * unconditionally before every daily_log UPDATE: a no-op when the row is
 * already there.
 *
 * Throws for a malformed date key or one beyond today + DAYS_AHEAD. There is
 * no lower bound: history is permanent.
 *
 * Every column outside the builder's set (walk_completed, hammer_completed,
 * fasting_completed, body_weight, water_ml, additional_workouts) takes its
 * schema DEFAULT — identical to a row _syncRollingSchedule() itself inserts.
 *
 * Silently inserts nothing if weekly_template has no row for `date`'s
 * weekday — shouldn't happen given the 7-row invariant (CLAUDE.md), but
 * this helper must not throw over user-editable template data. The caller's
 * own UPDATE then simply won't find the row, and _assertWrote() surfaces
 * that loudly.
 */
async function _ensureDailyLogRow(db: SQLite.SQLiteDatabase, date: string): Promise<void> {
  if (!isValidDateKey(date)) {
    throw new Error(`Invalid date key: "${date}"`);
  }
  if (date > _addDaysKey(toISODate(), DAYS_AHEAD)) {
    throw new Error(`Date ${date} is out of range: more than ${DAYS_AHEAD} days ahead`);
  }

  const { date: startDateISO } = await _readEffectiveStartDate(db);

  const templateRows = await db.getAllAsync<WeeklyTemplateRow>('SELECT * FROM weekly_template');
  const templateMap = new Map<number, WeeklyTemplateRow>();
  for (const row of templateRows) {
    templateMap.set(row.day_of_week, row);
  }

  const rowValues = _buildDailyLogRowValues(date, templateMap, startDateISO);
  if (!rowValues) return;

  await db.runAsync(
    `INSERT OR IGNORE INTO daily_log
       (date, walking_task, hammer_task, is_rest_day, is_meal_prep_day, exercises)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      rowValues.date,
      rowValues.walking_task,
      rowValues.hammer_task,
      rowValues.is_rest_day,
      rowValues.is_meal_prep_day,
      rowValues.exercises,
    ]
  );
}

/**
 * Throws a clear error when a daily_log writer's UPDATE didn't touch exactly
 * one row. Called immediately after each writer's UPDATE, once
 * _ensureDailyLogRow() has guaranteed the row exists for any date whose
 * weekday has a weekly_template row — so `changes !== 1` here means
 * something is actually wrong (e.g. weekly_template is missing a row for
 * that weekday), surfaced loudly instead of the previous silent no-op (#305).
 */
function _assertWrote(result: SQLite.SQLiteRunResult, fnName: string, date: string): void {
  if (result.changes !== 1) {
    throw new Error(
      `[DB] ${fnName}: expected to update exactly 1 daily_log row for date=${date}, but ${result.changes} row(s) changed`
    );
  }
}

// ─────────────────────────────────────────────
// Database Init
// ─────────────────────────────────────────────

export async function initDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (_db) return _db;

  console.log('[DB] Opening database…');
  const db = await SQLite.openDatabaseAsync(DB_NAME);

  try {
    await assertCompatibleSchema(db);

    await db.execAsync('PRAGMA journal_mode = WAL;');
    if (_isDev()) _trackDbActivity(db);
    // Test-only tripwire (#369): the sql.js test adapter exposes this hook
    // and then throws if withTransactionAsync is ever called while the
    // write queue isn't held. expo-sqlite's real connection has no such
    // method, so in the app this line does nothing.
    const tripwireHost = db as unknown as {
      __installTransactionTripwire?: (isHeld: () => boolean) => void;
    };
    tripwireHost.__installTransactionTripwire?.(() => _writeQueueHolder !== null);

    // Nothing else can reach the DB yet (App.tsx blocks render on this, and
    // getDatabase() throws until _db is set below), so these can't really
    // overlap. They still go through the write queue so that EVERY
    // transaction in the app does, with no exceptions to remember (#369).
    await _enqueueWrite('runMigrations', () => runMigrations(db));
    await _enqueueWrite('seedBioForceLibrary', () => seedBioForceLibrary(db));
    await _enqueueWrite('seedRecipeLibrary', () => seedRecipeLibrary(db));

    const existing = await db.getFirstAsync<{ value: string }>(
      'SELECT value FROM app_state WHERE key = ?',
      [START_DATE_KEY]
    );
    if (!existing) {
      const today = toISODate();
      console.log(`[DB] First launch — recording start date: ${today}`);
      await db.runAsync('INSERT INTO app_state (key, value) VALUES (?, ?)', [START_DATE_KEY, today]);
    }

    await _enqueueWrite('syncRollingSchedule', () => _syncRollingSchedule(db));

    _db = db;
    console.log('[DB] Initialisation complete ✓');
  } catch (err) {
    console.error('[DB] Initialisation failed — closing connection:', err);
    await db.closeAsync().catch((e) => console.warn('[DB] Cleanup close failed:', e));
    throw err;
  }

  return _db!;
}

export function getDatabase(): SQLite.SQLiteDatabase {
  if (!_db) throw new Error('Database not initialised. Call initDatabase() first.');
  return _db;
}

// ─────────────────────────────────────────────
// Rolling Schedule Sync (public API)
// ─────────────────────────────────────────────

/**
 * Runs the rolling-schedule sync as one unit on the write queue (#369).
 *
 * It runs on every Dashboard focus and on every AppState 'active', so it is
 * the writer most likely to coincide with another one, a restore included.
 * Queued, it waits for that unit to finish and then syncs against what it
 * left behind. It used to be skipped during a restore via a
 * _restoreInProgress flag, which guarded only that one pair; the queue
 * covers every pair.
 */
export async function syncRollingSchedule(): Promise<void> {
  // The whole sync, including its pre-read, is one queued unit (#369). See
  // _enqueueWrite for why the boundary is not just the transaction.
  return _enqueueWrite('syncRollingSchedule', () => _syncRollingSchedule(getDatabase()));
}

// ─────────────────────────────────────────────
// Daily Log CRUD
// ─────────────────────────────────────────────

export async function getLogByDate(date: string): Promise<DailyLogEntry | null> {
  const db = getDatabase();
  const row = await db.getFirstAsync<{
    date: string;
    walking_task: string;
    hammer_task: string;
    walk_completed: number;
    hammer_completed: number;
    fasting_completed: number;
    is_rest_day: number;
    is_meal_prep_day: number;
    exercises: string;
    body_weight: number | null;
    additional_workouts: string;
  }>('SELECT * FROM daily_log WHERE date = ?', [date]);

  if (!row) return null;
  return mapLogRow(row);
}

/**
 * Returns daily_log rows for the current 7-day rolling window only
 * (today - DAYS_HISTORY .. today + DAYS_AHEAD, inclusive), using the same
 * todayISO/_addDaysKey arithmetic _syncRollingSchedule() uses to generate
 * that window — so this always matches what sync just produced.
 *
 * Before #300's amendment this was an unbounded `SELECT * FROM daily_log`;
 * it only ever *looked* windowed because _syncRollingSchedule() used to
 * delete everything outside the window on every sync. Now that history is
 * retained, this query does the bounding itself instead.
 */
export async function getRollingWindow(): Promise<DailyLogEntry[]> {
  const todayISO = toISODate();
  const fromISO = _addDaysKey(todayISO, -DAYS_HISTORY);
  const toISO = _addDaysKey(todayISO, DAYS_AHEAD);
  return getDailyLogsBetween(fromISO, toISO);
}

/**
 * Returns daily_log rows with date in [fromKey, toKey], inclusive on both
 * ends, ordered ascending by date. Row shape matches getRollingWindow().
 */
export async function getDailyLogsBetween(
  fromKey: string,
  toKey: string
): Promise<DailyLogEntry[]> {
  const db = getDatabase();
  const rows = await db.getAllAsync<{
    date: string;
    walking_task: string;
    hammer_task: string;
    walk_completed: number;
    hammer_completed: number;
    fasting_completed: number;
    is_rest_day: number;
    is_meal_prep_day: number;
    exercises: string;
    body_weight: number | null;
    additional_workouts: string;
  }>(
    'SELECT * FROM daily_log WHERE date >= ? AND date <= ? ORDER BY date ASC',
    [fromKey, toKey]
  );

  return rows.map(mapLogRow);
}

export function upsertLogField(
  date: string,
  field: 'walk_completed' | 'hammer_completed' | 'fasting_completed',
  value: boolean
): Promise<void> {
  return _enqueueWrite('upsertLogField', () => _upsertLogFieldImpl(date, field, value));
}

async function _upsertLogFieldImpl(
  date: string,
  field: 'walk_completed' | 'hammer_completed' | 'fasting_completed',
  value: boolean
): Promise<void> {
  const db = getDatabase();
  await _ensureDailyLogRow(db, date);
  const result = await db.runAsync(
    `UPDATE daily_log SET ${field} = ? WHERE date = ?`,
    [value ? 1 : 0, date]
  );
  _assertWrote(result, 'upsertLogField', date);
}

/**
 * Toggles the `completed` flag on a single exercise within daily_log.exercises
 * for the given date. Reads the current JSON, patches it, then writes back.
 *
 * Malformed stored JSON is refused rather than coerced to [] and persisted
 * (which would destroy the original) — see _tryParseExercisesForWrite().
 *
 * It's a read-modify-write, so two overlapping calls for the same date could
 * both read the pre-toggle array, and the second write would clobber the
 * first toggle (#319). The whole read-modify-write is one unit on the write
 * queue, so calls can't interleave with each other or with any other writer
 * (#369). This call used to have its own promise queue, which serialised it
 * only against itself; the write queue replaced it.
 */
export function upsertExerciseCompleted(
  date: string,
  exerciseId: string,
  value: boolean
): Promise<void> {
  return _enqueueWrite('upsertExerciseCompleted', () =>
    _upsertExerciseCompletedImpl(date, exerciseId, value)
  );
}

async function _upsertExerciseCompletedImpl(
  date: string,
  exerciseId: string,
  value: boolean
): Promise<void> {
  const db = getDatabase();
  await _ensureDailyLogRow(db, date);
  const row = await db.getFirstAsync<{ exercises: string }>(
    'SELECT exercises FROM daily_log WHERE date = ?',
    [date]
  );
  const parsed = _tryParseExercisesForWrite(row?.exercises);
  if (!parsed.ok) {
    console.error(
      `[DB] upsertExerciseCompleted: malformed exercises JSON for date=${date} — refusing to write, stored value left unchanged`
    );
    throw new CorruptJsonError('upsertExerciseCompleted', 'exercises', date);
  }
  const updated = parsed.value.map((ex) =>
    ex.id === exerciseId ? { ...ex, completed: value } : ex
  );
  const result = await db.runAsync(
    'UPDATE daily_log SET exercises = ? WHERE date = ?',
    [JSON.stringify(updated), date]
  );
  _assertWrote(result, 'upsertExerciseCompleted', date);
}

export function upsertBodyWeight(date: string, weight: number): Promise<void> {
  return _enqueueWrite('upsertBodyWeight', () => _upsertBodyWeightImpl(date, weight));
}

async function _upsertBodyWeightImpl(date: string, weight: number): Promise<void> {
  const db = getDatabase();
  await _ensureDailyLogRow(db, date);
  const result = await db.runAsync(
    'UPDATE daily_log SET body_weight = ? WHERE date = ?',
    [weight, date]
  );
  _assertWrote(result, 'upsertBodyWeight', date);
}

async function _readAdditionalWorkoutsForWrite(
  db: SQLite.SQLiteDatabase,
  date: string,
  caller: string
): Promise<AdditionalWorkout[]> {
  await _ensureDailyLogRow(db, date);
  const row = await db.getFirstAsync<{ additional_workouts: string }>(
    'SELECT additional_workouts FROM daily_log WHERE date = ?',
    [date]
  );
  if (!_isValidStoredArray(row?.additional_workouts)) {
    console.error(
      `[DB] ${caller}: malformed additional_workouts JSON for date=${date} — refusing to write, stored value left unchanged`
    );
    throw new CorruptJsonError(caller, 'additional_workouts', date);
  }
  return parseAdditionalWorkouts(row?.additional_workouts);
}

async function _writeAdditionalWorkouts(
  db: SQLite.SQLiteDatabase,
  date: string,
  workouts: AdditionalWorkout[],
  caller: string
): Promise<void> {
  const result = await db.runAsync('UPDATE daily_log SET additional_workouts = ? WHERE date = ?', [
    JSON.stringify(workouts),
    date,
  ]);
  _assertWrote(result, caller, date);
}

export function addAdditionalWorkout(date: string, workout: AdditionalWorkout): Promise<void> {
  return _enqueueWrite('addAdditionalWorkout', async () => {
    const db = getDatabase();
    const current = await _readAdditionalWorkoutsForWrite(db, date, 'addAdditionalWorkout');
    await _writeAdditionalWorkouts(db, date, [...current, workout], 'addAdditionalWorkout');
  });
}

export function toggleAdditionalWorkout(date: string, id: string): Promise<void> {
  return _enqueueWrite('toggleAdditionalWorkout', async () => {
    const db = getDatabase();
    const current = await _readAdditionalWorkoutsForWrite(db, date, 'toggleAdditionalWorkout');
    if (!current.some((w) => w.id === id)) {
      throw new Error(`[DB] toggleAdditionalWorkout: no additional workout ${id} for date=${date}`);
    }
    const updated = current.map((w) => (w.id === id ? { ...w, completed: !w.completed } : w));
    await _writeAdditionalWorkouts(db, date, updated, 'toggleAdditionalWorkout');
  });
}

const CORRUPT_JSON_SELECT: Record<CorruptJsonColumn, string> = {
  exercises: 'SELECT exercises AS raw FROM daily_log WHERE date = ?',
  additional_workouts: 'SELECT additional_workouts AS raw FROM daily_log WHERE date = ?',
};

const CORRUPT_JSON_UPDATE: Record<CorruptJsonColumn, string> = {
  exercises: 'UPDATE daily_log SET exercises = ? WHERE date = ?',
  additional_workouts: 'UPDATE daily_log SET additional_workouts = ? WHERE date = ?',
};

/**
 * Replaces one unreadable JSON column of a day with a fresh value, after
 * keeping the unreadable text in app_state under `corrupt_json:<column>:<date>`
 * (`:2`, `:3`, … when that key already holds different text). Refuses when
 * the stored JSON is readable. The kept text and the new value commit together.
 */
export function resetCorruptDayColumn(date: string, column: CorruptJsonColumn): Promise<void> {
  return _enqueueWrite('resetCorruptDayColumn', () => _resetCorruptDayColumnImpl(date, column));
}

async function _resetCorruptDayColumnImpl(date: string, column: CorruptJsonColumn): Promise<void> {
  if (!Object.hasOwn(CORRUPT_JSON_SELECT, column)) {
    throw new Error(`[DB] resetCorruptDayColumn: unsupported column "${column}"`);
  }
  if (!isValidDateKey(date)) {
    throw new Error(`Invalid date key: "${date}"`);
  }
  const db = getDatabase();
  const row = await db.getFirstAsync<{ raw: string | null }>(CORRUPT_JSON_SELECT[column], [date]);
  if (!row || _isValidStoredArray(row.raw)) {
    throw new Error(`[DB] resetCorruptDayColumn: ${column} for date=${date} is not corrupt, nothing reset`);
  }
  const raw = row.raw as string;

  let fresh = '[]';
  if (column === 'exercises') {
    const { date: startDateISO } = await _readEffectiveStartDate(db);
    const templateRows = await db.getAllAsync<WeeklyTemplateRow>('SELECT * FROM weekly_template');
    const templateMap = new Map<number, WeeklyTemplateRow>(templateRows.map((r) => [r.day_of_week, r]));
    const rowValues = _buildDailyLogRowValues(date, templateMap, startDateISO);
    if (!rowValues) {
      throw new Error(`[DB] resetCorruptDayColumn: no weekly_template row for date=${date}`);
    }
    fresh = rowValues.exercises;
  }

  const baseKey = `corrupt_json:${column}:${date}`;
  await db.withTransactionAsync(async () => {
    for (let n = 1; ; n++) {
      const key = n === 1 ? baseKey : `${baseKey}:${n}`;
      const existing = await db.getFirstAsync<{ value: string }>(
        'SELECT value FROM app_state WHERE key = ?',
        [key]
      );
      if (existing === null || existing === undefined) {
        await db.runAsync('INSERT INTO app_state (key, value) VALUES (?, ?)', [key, raw]);
        break;
      }
      if (existing.value === raw) break;
    }
    const result = await db.runAsync(CORRUPT_JSON_UPDATE[column], [fresh, date]);
    _assertWrote(result, 'resetCorruptDayColumn', date);
  });
}

export async function getWeightHistory(days: number): Promise<{ date: string; weight: number }[]> {
  const db = getDatabase();
  const cutoffISO = _addDaysKey(toISODate(), -days);

  const rows = await db.getAllAsync<{ date: string; body_weight: number }>(
    'SELECT date, body_weight FROM daily_log WHERE date >= ? AND body_weight IS NOT NULL ORDER BY date ASC',
    [cutoffISO]
  );

  return rows.map((r) => ({ date: r.date, weight: r.body_weight }));
}

export interface DailyLogExportRow {
  date: string;
  body_weight: number | null;
  water_ml: number | null;
  walk_completed: number | null;
  hammer_completed: number | null;
  fasting_completed: number | null;
}

export async function getAllDailyLogForExport(): Promise<DailyLogExportRow[]> {
  const db = getDatabase();
  return db.getAllAsync<DailyLogExportRow>(
    `SELECT date, body_weight, water_ml, walk_completed, hammer_completed, fasting_completed
     FROM daily_log
     WHERE date <= ?
     ORDER BY date`,
    [toISODate()]
  );
}

// ─────────────────────────────────────────────
// Weekly Template CRUD
// ─────────────────────────────────────────────

export async function getBioForceLibrary(): Promise<BioForceExercise[]> {
  const db = getDatabase();
  const rows = await db.getAllAsync<{ data: string }>('SELECT data FROM bio_force_library');
  return rows.flatMap((r) => {
    try {
      return [JSON.parse(r.data) as BioForceExercise];
    } catch {
      console.warn('[DB] Skipping an unreadable BioForce library row');
      return [];
    }
  });
}

export async function getWeeklyTemplate(): Promise<WeeklyTemplateDay[]> {
  const db = getDatabase();
  const rows = await db.getAllAsync<{
    day_of_week: number;
    walking_task: string;
    hammer_task: string;
    is_rest_day: number;
    is_meal_prep_day: number;
    exercises: string;
  }>(
    `SELECT * FROM weekly_template
     ORDER BY CASE day_of_week WHEN 0 THEN 7 ELSE day_of_week END ASC`
  );

  return rows.map((r) => ({
    day_of_week: r.day_of_week,
    walking_task: r.walking_task,
    hammer_task: r.hammer_task,
    is_rest_day: r.is_rest_day === 1,
    is_meal_prep_day: r.is_meal_prep_day === 1,
    exercises: parseExercises(r.exercises),
  }));
}

/** Updates the walking_task, hammer_task for a given day_of_week. */
export function updateTemplateDay(
  dayOfWeek: number,
  walkingTask: string,
  hammerTask: string
): Promise<void> {
  return _enqueueWrite('updateTemplateDay', () => _updateTemplateDayImpl(dayOfWeek, walkingTask, hammerTask));
}

async function _updateTemplateDayImpl(
  dayOfWeek: number,
  walkingTask: string,
  hammerTask: string
): Promise<void> {
  const db = getDatabase();
  await db.runAsync(
    'UPDATE weekly_template SET walking_task = ?, hammer_task = ? WHERE day_of_week = ?',
    [walkingTask, hammerTask, dayOfWeek]
  );
}

/**
 * Replaces the full exercise list for a given weekday in weekly_template.
 * The UI calls this when the user adds, edits, or deletes exercises in the
 * Template Editor.
 */
export function updateTemplateExercises(
  dayOfWeek: number,
  exercises: Exercise[]
): Promise<void> {
  return _enqueueWrite('updateTemplateExercises', () => _updateTemplateExercisesImpl(dayOfWeek, exercises));
}

async function _updateTemplateExercisesImpl(
  dayOfWeek: number,
  exercises: Exercise[]
): Promise<void> {
  const db = getDatabase();
  await db.runAsync(
    'UPDATE weekly_template SET exercises = ? WHERE day_of_week = ?',
    [JSON.stringify(exercises), dayOfWeek]
  );
}

// ─────────────────────────────────────────────
// App State helpers
// ─────────────────────────────────────────────

export async function getStartDate(): Promise<string> {
  const { date } = await _readEffectiveStartDate(getDatabase());
  return date;
}

export async function getCycleForDate(dateISO: string): Promise<number> {
  const startISO = await getStartDate();
  const diff = _daysBetweenKey(startISO, dateISO);
  return Math.max(0, Math.floor(diff / CYCLE_DAYS));
}

// ─────────────────────────────────────────────
// Internal row mapper
// ─────────────────────────────────────────────

function mapLogRow(row: {
  date: string;
  walking_task: string;
  hammer_task: string;
  walk_completed: number;
  hammer_completed: number;
  fasting_completed: number;
  is_rest_day: number;
  is_meal_prep_day: number;
  exercises: string;
  body_weight?: number | null;
  additional_workouts?: string;
}): DailyLogEntry {
  const unreadable: CorruptJsonColumn[] = [];
  if (!_isValidStoredArray(row.exercises)) unreadable.push('exercises');
  if (!_isValidStoredArray(row.additional_workouts)) unreadable.push('additional_workouts');
  return {
    date: row.date,
    walking_task: row.walking_task,
    hammer_task: row.hammer_task,
    walk_completed: row.walk_completed === 1,
    hammer_completed: row.hammer_completed === 1,
    fasting_completed: row.fasting_completed === 1,
    is_rest_day: row.is_rest_day === 1,
    is_meal_prep_day: row.is_meal_prep_day === 1,
    exercises: parseExercises(row.exercises).filter(_isStoredItem),
    body_weight: row.body_weight ?? null,
    additional_workouts: parseAdditionalWorkouts(row.additional_workouts).filter(_isStoredItem),
    ...(unreadable.length > 0 && { unreadable }),
  };
}

// ─────────────────────────────────────────────
// Recipes CRUD
// ─────────────────────────────────────────────

function parseIngredients(raw: unknown, recipeId: string): Recipe['ingredients'] {
  try {
    const parsed = JSON.parse(raw as string);
    if (Array.isArray(parsed)) return parsed.filter((item) => typeof item?.name === 'string');
  } catch {}
  console.warn('[DB] Unreadable ingredients for recipe, returning none:', recipeId);
  return [];
}

export async function getRecipes(category?: string): Promise<Recipe[]> {
  const db = getDatabase();
  let rows: any[];
  if (category && category !== 'All') {
    rows = await db.getAllAsync(
      'SELECT * FROM recipe_library WHERE archived_at IS NULL AND category = ?',
      [category],
    );
  } else {
    rows = await db.getAllAsync('SELECT * FROM recipe_library WHERE archived_at IS NULL');
  }

  return rows.map((r) => ({
    ...r,
    ingredients: parseIngredients(r.ingredients, r.id),
  }));
}

export async function getRecipesIncludingArchived(): Promise<Recipe[]> {
  const db = getDatabase();
  const rows = await db.getAllAsync<any>('SELECT * FROM recipe_library');
  return rows.map((r) => ({
    ...r,
    ingredients: parseIngredients(r.ingredients, r.id),
  }));
}

export async function getRecipeById(id: string): Promise<Recipe | null> {
  const db = getDatabase();
  const row = await db.getFirstAsync<any>(
    'SELECT * FROM recipe_library WHERE id = ? AND archived_at IS NULL',
    [id],
  );
  if (!row) return null;
  return {
    ...row,
    ingredients: parseIngredients(row.ingredients, row.id),
  };
}

// ─── Private insert helper ────────────────────────────────────────────────────

/**
 * Shared INSERT helper used by both importRecipe and createRecipe.
 * Callers choose the conflict strategy: IGNORE (import) or REPLACE (create).
 */
async function _insertRecipe(
  db: SQLite.SQLiteDatabase,
  recipe: Recipe,
  conflict: 'IGNORE' | 'REPLACE',
): Promise<SQLite.SQLiteRunResult> {
  return db.runAsync(
    `INSERT OR ${conflict} INTO recipe_library
       (id, title, category, calories, protein, carbs, fat, prepTimeMinutes,
        defaultServings, ingredients, instructions, freezerTips, macros_source)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      recipe.id,
      recipe.title,
      recipe.category,
      recipe.calories,
      recipe.protein,
      recipe.carbs,
      recipe.fat,
      recipe.prepTimeMinutes,
      recipe.defaultServings,
      JSON.stringify(recipe.ingredients),
      recipe.instructions,
      recipe.freezerTips ?? '',
      recipe.macros_source ?? null,
    ],
  );
}

/**
 * Import a recipe into the library.  Uses INSERT OR IGNORE so calling it
 * twice with the same id is safe (duplicate guard returns false).
 *
 * An archived id is restored with the imported recipe's content.
 *
 * @returns true when the recipe was newly inserted or restored from the archive, false when it was already active.
 */
export function importRecipe(recipe: Recipe): Promise<boolean> {
  return _enqueueWrite('importRecipe', () => _importRecipeImpl(recipe));
}

async function _importRecipeImpl(recipe: Recipe): Promise<boolean> {
  const db = getDatabase();
  const restored = await db.runAsync(
    `UPDATE recipe_library
     SET title = ?, category = ?, calories = ?, protein = ?, carbs = ?, fat = ?,
         prepTimeMinutes = ?, defaultServings = ?, ingredients = ?,
         instructions = ?, freezerTips = ?, macros_source = ?, archived_at = NULL
     WHERE id = ? AND archived_at IS NOT NULL`,
    [
      recipe.title,
      recipe.category,
      recipe.calories,
      recipe.protein,
      recipe.carbs,
      recipe.fat,
      recipe.prepTimeMinutes,
      recipe.defaultServings,
      JSON.stringify(recipe.ingredients),
      recipe.instructions,
      recipe.freezerTips ?? '',
      recipe.macros_source ?? null,
      recipe.id,
    ],
  );
  if ((restored.changes ?? 0) > 0) return true;
  const result = await _insertRecipe(db, recipe, 'IGNORE');
  return (result.changes ?? 0) > 0;
}

/**
 * Returns true when the recipe id belongs to the 100 seeded ground-stock
 * recipes (ids matching /^r\d{3}$/, i.e. r001–r100).  These recipes are
 * protected from deletion — derive the guard from the id pattern so no
 * schema migration or extra column is needed.
 */
export function isSeededRecipe(id: string): boolean {
  return /^r\d{3}$/.test(id);
}

/**
 * Insert a user-created recipe into recipe_library.
 * Assigns a stable `custom-<timestamp>` id so the recipe participates in
 * the shopping/cooking/meal-plan pipeline identically to seeded recipes.
 * Caller should set recipe.id = `custom-${Date.now()}` before passing in,
 * OR pass the recipe without an id and let this function generate one.
 *
 * If recipe.id is already set (e.g. to a custom-* value from a prior call),
 * it is used as-is (INSERT OR REPLACE so re-saves are idempotent).
 */
export function createRecipe(recipe: Recipe): Promise<void> {
  return _enqueueWrite('createRecipe', () => _createRecipeImpl(recipe));
}

async function _createRecipeImpl(recipe: Recipe): Promise<void> {
  const db = getDatabase();
  const recipeWithId: Recipe = recipe.id
    ? recipe
    : { ...recipe, id: `custom-${Date.now()}` };
  await _insertRecipe(db, recipeWithId, 'REPLACE');
}

/**
 * Update an existing recipe_library row by id.
 * All fields including macros, macros_source and the ingredients JSON are replaced.
 */
export function updateRecipe(recipe: Recipe): Promise<void> {
  return _enqueueWrite('updateRecipe', () => _updateRecipeImpl(recipe));
}

async function _updateRecipeImpl(recipe: Recipe): Promise<void> {
  const db = getDatabase();
  await db.runAsync(
    `UPDATE recipe_library
     SET title = ?, category = ?, calories = ?, protein = ?, carbs = ?, fat = ?,
         prepTimeMinutes = ?, defaultServings = ?, ingredients = ?,
         instructions = ?, freezerTips = ?, macros_source = ?
     WHERE id = ?`,
    [
      recipe.title,
      recipe.category,
      recipe.calories,
      recipe.protein,
      recipe.carbs,
      recipe.fat,
      recipe.prepTimeMinutes,
      recipe.defaultServings,
      JSON.stringify(recipe.ingredients),
      recipe.instructions,
      recipe.freezerTips ?? '',
      recipe.macros_source ?? null,
      recipe.id,
    ],
  );
}

/**
 * Archive a recipe by id. The row stays so joins keep resolving its history.
 * Callers should check isSeededRecipe(id) before calling this and refuse
 * to delete protected seed recipes (r001–r100).
 */
export function deleteRecipe(id: string): Promise<void> {
  return _enqueueWrite('deleteRecipe', () => _deleteRecipeImpl(id));
}

async function _deleteRecipeImpl(id: string): Promise<void> {
  const db = getDatabase();
  await db.runAsync('UPDATE recipe_library SET archived_at = ? WHERE id = ?', [
    new Date().toISOString(),
    id,
  ]);
}

/**
 * Return all distinct category strings present in recipe_library,
 * sorted alphabetically.  Used by the editor to populate the category picker.
 */
export async function getRecipeCategories(): Promise<string[]> {
  const db = getDatabase();
  const rows = await db.getAllAsync<{ category: string }>(
    'SELECT DISTINCT category FROM recipe_library WHERE archived_at IS NULL ORDER BY category ASC',
  );
  return rows.map((r) => r.category);
}

// ─────────────────────────────────────────────
// Open Food Facts cache CRUD
// ─────────────────────────────────────────────

export interface OFFCacheEntry {
  ingredient_name: string;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  fetched_at: string;
}

/** Read a cached OFF entry by normalised ingredient name. */
export async function getOFFCache(name: string): Promise<OFFCacheEntry | null> {
  const db = getDatabase();
  const row = await db.getFirstAsync<OFFCacheEntry>(
    'SELECT * FROM off_cache WHERE ingredient_name = ?',
    [name.toLowerCase()],
  );
  return row ?? null;
}

/** Write (or overwrite) a cached OFF entry. */
export function putOFFCache(
  name: string,
  kcal: number,
  protein: number,
  carbs: number,
  fat: number,
): Promise<void> {
  return _enqueueWrite('putOFFCache', () => _putOFFCacheImpl(name, kcal, protein, carbs, fat));
}

async function _putOFFCacheImpl(
  name: string,
  kcal: number,
  protein: number,
  carbs: number,
  fat: number,
): Promise<void> {
  const db = getDatabase();
  await db.runAsync(
    `INSERT OR REPLACE INTO off_cache
       (ingredient_name, kcal, protein, carbs, fat, fetched_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [name.toLowerCase(), kcal, protein, carbs, fat, new Date().toISOString()],
  );
}

// ─────────────────────────────────────────────
// Shopping List CRUD
// ─────────────────────────────────────────────

export async function getShoppingListItems(): Promise<ShoppingListItem[]> {
  const db = getDatabase();
  const rows = await db.getAllAsync<any>('SELECT * FROM shopping_list ORDER BY is_checked ASC, id DESC');
  return rows.map((r) => ({
    ...r,
    is_checked: r.is_checked === 1,
  }));
}

export function addShoppingListItem(name: string, total_quantity: number, unit: string): Promise<void> {
  return _enqueueWrite('addShoppingListItem', () => _addShoppingListItemImpl(name, total_quantity, unit));
}

async function _addShoppingListItemImpl(name: string, total_quantity: number, unit: string): Promise<void> {
  const db = getDatabase();
  const key = shoppingKey(name);
  if (key !== '' && Number.isFinite(total_quantity)) {
    const open = await db.getAllAsync<{ id: number; ingredient_name: string; total_quantity: number; unit: string }>(
      'SELECT id, ingredient_name, total_quantity, unit FROM shopping_list WHERE is_checked = 0 ORDER BY id ASC'
    );
    for (const line of open) {
      if (shoppingKey(line.ingredient_name) !== key) continue;
      if (total_quantity === 0) return;
      if (line.total_quantity === 0) {
        await db.runAsync('UPDATE shopping_list SET total_quantity = ?, unit = ? WHERE id = ?', [
          total_quantity,
          unit,
          line.id,
        ]);
        return;
      }
      const merged = mergedQuantity(line.total_quantity, line.unit, total_quantity, unit);
      if (merged === null) continue;
      if (!Number.isFinite(merged)) break;
      await db.runAsync('UPDATE shopping_list SET total_quantity = ? WHERE id = ?', [merged, line.id]);
      return;
    }
  }
  await db.runAsync(
    'INSERT INTO shopping_list (ingredient_name, total_quantity, unit, is_checked) VALUES (?, ?, ?, 0)',
    [name, total_quantity, unit]
  );
}

export function toggleShoppingListItem(id: number, is_checked: boolean): Promise<void> {
  return _enqueueWrite('toggleShoppingListItem', () => _toggleShoppingListItemImpl(id, is_checked));
}

async function _toggleShoppingListItemImpl(id: number, is_checked: boolean): Promise<void> {
  const db = getDatabase();
  await db.runAsync('UPDATE shopping_list SET is_checked = ? WHERE id = ?', [is_checked ? 1 : 0, id]);
}

export function clearCompletedShoppingList(): Promise<void> {
  return _enqueueWrite('clearCompletedShoppingList', () => _clearCompletedShoppingListImpl());
}

async function _clearCompletedShoppingListImpl(): Promise<void> {
  const db = getDatabase();
  await db.runAsync('DELETE FROM shopping_list WHERE is_checked = 1');
}

// ─────────────────────────────────────────────
// Meal Inventory & Planner CRUD
// ─────────────────────────────────────────────

export interface MealInventoryWithRecipe extends MealInventoryItem {
  recipe: Recipe;
}

export async function getMealInventory(): Promise<MealInventoryWithRecipe[]> {
  const db = getDatabase();
  const rows = await db.getAllAsync<any>(`
    SELECT m.*, r.title, r.calories, r.protein, r.carbs, r.fat 
    FROM meal_inventory m
    JOIN recipe_library r ON m.recipe_id = r.id
    WHERE m.portions_available > 0
    ORDER BY m.date_cooked DESC, m.id DESC
  `);
  
  return rows.map((r) => ({
    id: r.id,
    recipe_id: r.recipe_id,
    portions_available: r.portions_available,
    date_cooked: r.date_cooked,
    recipe: {
      id: r.recipe_id,
      title: r.title,
      calories: r.calories,
      protein: r.protein,
      carbs: r.carbs,
      fat: r.fat,
    } as Recipe
  }));
}

export function logCookedMeal(recipe_id: string, portions: number): Promise<void> {
  return _enqueueWrite('logCookedMeal', () => _logCookedMealImpl(recipe_id, portions));
}

async function _logCookedMealImpl(recipe_id: string, portions: number): Promise<void> {
  const db = getDatabase();
  const date_cooked = toISODate();

  await db.withTransactionAsync(async () => {
    await db.runAsync(
      'INSERT INTO meal_inventory (recipe_id, portions_available, date_cooked) VALUES (?, ?, ?)',
      [recipe_id, portions, date_cooked]
    );

    await db.runAsync(
      'INSERT INTO cook_log (recipe_id, portions, date) VALUES (?, ?, ?)',
      [recipe_id, portions, date_cooked]
    );
  });
}

export async function getWeeklyMealPlan(): Promise<WeeklyMealPlanItem[]> {
  const db = getDatabase();
  const rows = await db.getAllAsync<WeeklyMealPlanItem>('SELECT * FROM weekly_meal_plan');
  return rows.map((r) => ({ ...r, is_consumed: Boolean(r.is_consumed) }));
}

export interface MealExportRow {
  date: string;
  meal_type: string;
  recipe_title: string | null;
  calories: number | null;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
  is_consumed: number | null;
}

export async function getAllMealsForExport(): Promise<MealExportRow[]> {
  const db = getDatabase();
  return db.getAllAsync<MealExportRow>(
    `SELECT p.date AS date, p.meal_type AS meal_type, r.title AS recipe_title,
            r.calories AS calories, r.protein AS protein, r.carbs AS carbs, r.fat AS fat,
            p.is_consumed AS is_consumed
     FROM weekly_meal_plan p
     LEFT JOIN recipe_library r ON r.id = p.recipe_id
     ORDER BY p.date,
              CASE lower(p.meal_type)
                WHEN 'breakfast' THEN 0 WHEN 'lunch' THEN 1 WHEN 'dinner' THEN 2 WHEN 'snack' THEN 3 ELSE 4
              END,
              p.id`
  );
}

export interface FoodLogExportRow {
  date: string;
  label: string | null;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
}

export async function getAllFoodLogForExport(): Promise<FoodLogExportRow[]> {
  return getDatabase().getAllAsync<FoodLogExportRow>(
    'SELECT date, label, calories, protein, carbs, fat FROM food_log WHERE date <= ? ORDER BY date, id',
    [toISODate()]
  );
}

export interface MealPlanWithRecipe extends WeeklyMealPlanItem {
  recipe?: Recipe;
}

export async function getTodaysMealsWithRecipe(date: string): Promise<MealPlanWithRecipe[]> {
  const db = getDatabase();
  const rows = await db.getAllAsync<any>(`
    SELECT p.*, r.id AS recipe_join_id, r.title, r.calories, r.protein, r.carbs, r.fat
    FROM weekly_meal_plan p
    LEFT JOIN recipe_library r ON p.recipe_id = r.id
    WHERE p.date = ?
    ORDER BY p.meal_type DESC
  `, [date]);
  
  return rows.map(({ recipe_join_id, ...r }) => ({
    ...r,
    is_consumed: Boolean(r.is_consumed),
    recipe: recipe_join_id != null ? {
      id: r.recipe_id,
      title: r.title,
      calories: r.calories,
      protein: r.protein,
      carbs: r.carbs,
      fat: r.fat,
    } : undefined
  }));
}

export type FoodUnit = 'g' | 'ml';

export interface FoodLogEntry {
  id: number;
  date: string;
  label: string | null;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  created_at: string;
  grams?: number | null;
  unit?: FoodUnit | null;
  product_id?: number | null;
  cooked_dish_id?: number | null;
}

export interface FoodLogInput {
  label: string | null;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  grams?: number | null;
  unit?: FoodUnit | null;
  productId?: number | null;
}

export const FOOD_LOG_LABEL_MAX = 60;
export const FOOD_LOG_CALORIES_MAX = 5000;
export const FOOD_LOG_MACRO_MAX = 500;
export const FOOD_LOG_GRAMS_MAX = 5000;
export const FOOD_PRODUCT_NAME_MAX = 100;
export const FOOD_PRODUCT_KCAL_MAX = 900;
export const FOOD_PRODUCT_MACRO_MAX = 100;
export const FOOD_PRODUCT_PACKAGE_MAX = 10000;

export type FoodProductSource = 'off' | 'manual';

export interface FoodProduct {
  id: number;
  barcode: string | null;
  name: string;
  kcal_100g: number;
  protein_100g: number;
  carbs_100g: number;
  fat_100g: number;
  package_g: number | null;
  unit: FoodUnit;
  source: FoodProductSource;
  updated_at: string;
}

export interface FoodProductInput {
  id?: number;
  barcode: string | null;
  name: string;
  kcal100g: number;
  protein100g: number;
  carbs100g: number;
  fat100g: number;
  packageG: number | null;
  unit?: FoodUnit;
  source: FoodProductSource;
}

export function isValidBarcode(barcode: string): boolean {
  return /^\d{8,14}$/.test(barcode);
}

function assertFoodUnit(unit: unknown): FoodUnit {
  if (unit !== 'g' && unit !== 'ml') throw new Error('Unit must be g or ml');
  return unit;
}

function isInRange(value: number, max: number): boolean {
  return Number.isFinite(value) && value >= 0 && value <= max;
}

function assertFoodProductInput(input: FoodProductInput): string {
  if (input.barcode !== null && !isValidBarcode(input.barcode)) {
    throw new Error('Food product barcode must be 8 to 14 digits');
  }
  if (input.id !== undefined && !Number.isInteger(input.id)) {
    throw new Error('Food product id must be an integer');
  }
  const name = input.name.trim();
  if (name === '' || name.length > FOOD_PRODUCT_NAME_MAX) {
    throw new Error(`Food product name must be 1 to ${FOOD_PRODUCT_NAME_MAX} characters`);
  }
  if (!isInRange(input.kcal100g, FOOD_PRODUCT_KCAL_MAX)) {
    throw new Error(`Food product calories must be between 0 and ${FOOD_PRODUCT_KCAL_MAX}`);
  }
  for (const [label, value] of [
    ['protein', input.protein100g],
    ['carbs', input.carbs100g],
    ['fat', input.fat100g],
  ] as const) {
    if (!isInRange(value, FOOD_PRODUCT_MACRO_MAX)) {
      throw new Error(`Food product ${label} must be between 0 and ${FOOD_PRODUCT_MACRO_MAX}`);
    }
  }
  if (input.packageG !== null && !isInRange(input.packageG, FOOD_PRODUCT_PACKAGE_MAX)) {
    throw new Error(`Food product package size must be between 0 and ${FOOD_PRODUCT_PACKAGE_MAX}`);
  }
  if (input.source !== 'off' && input.source !== 'manual') {
    throw new Error('Food product source must be off or manual');
  }
  assertFoodUnit(input.unit ?? 'g');
  return name;
}

const FOOD_PRODUCT_SELECT =
  'SELECT id, barcode, name, kcal_100g, protein_100g, carbs_100g, fat_100g, package_g, unit, source, updated_at FROM food_product';

/**
 * Saves a product. With an `id` that row is updated in place (and must exist);
 * without one a known barcode is updated and anything else is inserted.
 */
export function upsertFoodProduct(input: FoodProductInput): Promise<FoodProduct> {
  return _enqueueWrite('upsertFoodProduct', async () => {
    const name = assertFoodProductInput(input);
    const db = getDatabase();
    const values = [
      input.barcode,
      name,
      input.kcal100g,
      input.protein100g,
      input.carbs100g,
      input.fat100g,
      input.packageG,
      input.unit ?? 'g',
      input.source,
      new Date().toISOString(),
    ];
    let id: number;
    if (input.id !== undefined) {
      const result = await db.runAsync(
        `UPDATE food_product SET barcode = ?, name = ?, kcal_100g = ?, protein_100g = ?, carbs_100g = ?,
           fat_100g = ?, package_g = ?, unit = ?, source = ?, updated_at = ? WHERE id = ?`,
        [...values, input.id]
      );
      if (result.changes !== 1) throw new Error('Food product not found');
      id = input.id;
    } else {
      const result = await db.runAsync(
        `INSERT INTO food_product
           (barcode, name, kcal_100g, protein_100g, carbs_100g, fat_100g, package_g, unit, source, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(barcode) DO UPDATE SET
           name = excluded.name, kcal_100g = excluded.kcal_100g, protein_100g = excluded.protein_100g,
           carbs_100g = excluded.carbs_100g, fat_100g = excluded.fat_100g, package_g = excluded.package_g,
           unit = excluded.unit, source = excluded.source, updated_at = excluded.updated_at`,
        values
      );
      const known =
        input.barcode === null
          ? null
          : await db.getFirstAsync<{ id: number }>('SELECT id FROM food_product WHERE barcode = ?', [input.barcode]);
      id = known?.id ?? result.lastInsertRowId;
    }
    const saved = await db.getFirstAsync<FoodProduct>(`${FOOD_PRODUCT_SELECT} WHERE id = ?`, [id]);
    if (!saved) throw new Error('Food product was not saved');
    return saved;
  });
}

export async function getFoodProductByBarcode(barcode: string): Promise<FoodProduct | null> {
  return getDatabase().getFirstAsync<FoodProduct>(`${FOOD_PRODUCT_SELECT} WHERE barcode = ?`, [barcode]);
}

export async function getFoodProduct(id: number): Promise<FoodProduct | null> {
  return getDatabase().getFirstAsync<FoodProduct>(`${FOOD_PRODUCT_SELECT} WHERE id = ?`, [id]);
}

function assertFoodLogInput(input: FoodLogInput): string | null {
  const label = input.label === null ? null : input.label.trim();
  if (label !== null && label.length > FOOD_LOG_LABEL_MAX) {
    throw new Error(`Food log label is longer than ${FOOD_LOG_LABEL_MAX} characters`);
  }
  const { calories } = input;
  if (input.grams != null) {
    if (!isInRange(calories, FOOD_LOG_CALORIES_MAX)) {
      throw new Error(`Food log calories must be between 0 and ${FOOD_LOG_CALORIES_MAX}`);
    }
  } else if (!Number.isFinite(calories) || calories <= 0 || calories > FOOD_LOG_CALORIES_MAX) {
    throw new Error(`Food log calories must be above 0 and at most ${FOOD_LOG_CALORIES_MAX}`);
  }
  for (const [name, value] of [
    ['protein', input.protein],
    ['carbs', input.carbs],
    ['fat', input.fat],
  ] as const) {
    if (!Number.isFinite(value) || value < 0 || value > FOOD_LOG_MACRO_MAX) {
      throw new Error(`Food log ${name} must be between 0 and ${FOOD_LOG_MACRO_MAX}`);
    }
  }
  return label === '' ? null : label;
}

function foodLogGramsAndProduct(input: FoodLogInput): [number | null, number | null, FoodUnit | null] {
  const unit = input.unit == null ? null : assertFoodUnit(input.unit);
  const grams = input.grams ?? null;
  const productId = input.productId ?? null;
  if ((grams === null) !== (productId === null)) {
    throw new Error('Food log grams and product must be set together');
  }
  if (unit !== null && grams === null) throw new Error('Food log unit needs an amount');
  if (grams !== null && !(Number.isFinite(grams) && grams > 0 && grams <= FOOD_LOG_GRAMS_MAX)) {
    throw new Error(`Food log grams must be above 0 and at most ${FOOD_LOG_GRAMS_MAX}`);
  }
  if (productId !== null && !(Number.isInteger(productId) && productId > 0)) {
    throw new Error('Food log product must be a positive integer id');
  }
  return [grams, productId, unit];
}

export function addFoodLogEntry(input: FoodLogInput & { date: string }): Promise<number> {
  return _enqueueWrite('addFoodLogEntry', async () => {
    if (!isValidDateKey(input.date)) {
      throw new Error(`Food log date is not a valid YYYY-MM-DD key: ${input.date}`);
    }
    const label = assertFoodLogInput(input);
    const [grams, productId, unit] = foodLogGramsAndProduct(input);
    const result = await getDatabase().runAsync(
      `INSERT INTO food_log (date, label, calories, protein, carbs, fat, grams, unit, product_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [input.date, label, input.calories, input.protein, input.carbs, input.fat, grams, unit, productId, new Date().toISOString()]
    );
    return result.lastInsertRowId;
  });
}

export function updateFoodLogEntry(id: number, input: FoodLogInput): Promise<void> {
  return _enqueueWrite('updateFoodLogEntry', async () => {
    const label = assertFoodLogInput(input);
    const [grams, productId, unit] = foodLogGramsAndProduct(input);
    const dishPortion = await getDatabase().getFirstAsync<{ id: number }>(
      'SELECT id FROM food_log WHERE id = ? AND cooked_dish_id IS NOT NULL',
      [id]
    );
    if (dishPortion) throw new Error('A dish portion is changed through its dish');
    const result = await getDatabase().runAsync(
      'UPDATE food_log SET label = ?, calories = ?, protein = ?, carbs = ?, fat = ?, grams = ?, unit = ?, product_id = ? WHERE id = ?',
      [label, input.calories, input.protein, input.carbs, input.fat, grams, unit, productId, id]
    );
    if (result.changes !== 1) throw new Error('Food log entry not found');
  });
}

export function deleteFoodLogEntry(id: number): Promise<void> {
  return _enqueueWrite('deleteFoodLogEntry', async () => {
    await getDatabase().runAsync('DELETE FROM food_log WHERE id = ?', [id]);
  });
}

export async function getFoodLogForDate(date: string): Promise<FoodLogEntry[]> {
  return getDatabase().getAllAsync<FoodLogEntry>(
    'SELECT id, date, label, calories, protein, carbs, fat, grams, unit, product_id, cooked_dish_id, created_at FROM food_log WHERE date = ? ORDER BY id',
    [date]
  );
}

/** Per-date calorie and protein sums of the entries from `from` to `to`, both inclusive. */
export async function getFoodLogTotalsByDate(
  from: string,
  to: string
): Promise<Record<string, { calories: number; protein: number }>> {
  const rows = await getDatabase().getAllAsync<{ date: string; calories: number; protein: number }>(
    `SELECT date, SUM(calories) AS calories, SUM(protein) AS protein
     FROM food_log
     WHERE date >= ? AND date <= ?
     GROUP BY date`,
    [from, to]
  );
  const totals: Record<string, { calories: number; protein: number }> = {};
  for (const r of rows) totals[r.date] = { calories: r.calories ?? 0, protein: r.protein ?? 0 };
  return totals;
}

export const COOKED_WEIGHT_MAX = 50000;
export const DISH_ITEM_GRAMS_MAX = 10000;
export const DISH_NAME_MAX = 60;
export const DISH_LOCKED_MESSAGE = 'This dish has portions. Delete them on Today to change it.';

export interface CookedDish {
  id: number;
  name: string;
  cooked_on: string;
  cooked_weight_g: number | null;
  done: boolean;
  created_at: string;
}

export interface CookedDishItem {
  id: number;
  dish_id: number;
  name: string;
  grams: number;
  unit: FoodUnit;
  kcal_100g: number;
  protein_100g: number;
  carbs_100g: number;
  fat_100g: number;
  product_id: number | null;
}

export interface CookedDishItemInput {
  name: string;
  grams: number;
  unit?: FoodUnit;
  kcal100g: number;
  protein100g: number;
  carbs100g: number;
  fat100g: number;
  productId: number | null;
}

export type CookedDishSummary = CookedDish & {
  totals: DishTotals;
  portionCount: number;
  itemCount: number;
  locked: boolean;
  left_g: number | null;
};

export type CookedDishDetail = CookedDishSummary & { items: CookedDishItem[] };

export interface CreateCookedDishInput {
  name?: string;
  cookedOn: string;
  /** Written in the same unit as the dish, so a draft never leaves an empty dish behind. */
  item?: CookedDishItemInput;
  cookedWeightG?: number | null;
}

const DISH_SELECT = 'SELECT id, name, cooked_on, cooked_weight_g, done, created_at FROM cooked_dish';
const DISH_ITEM_SELECT =
  'SELECT id, dish_id, name, grams, unit, kcal_100g, protein_100g, carbs_100g, fat_100g, product_id FROM cooked_dish_item';

type CookedDishRow = Omit<CookedDish, 'done'> & { done: number };

function assertDishName(name: string | undefined): string {
  const trimmed = (name ?? 'Dish').trim();
  if (trimmed === '' || trimmed.length > DISH_NAME_MAX) {
    throw new Error(`Dish name must be 1 to ${DISH_NAME_MAX} characters`);
  }
  return trimmed;
}

function assertDishDate(date: string): void {
  if (!isValidDateKey(date)) throw new Error(`Dish date is not a valid YYYY-MM-DD key: ${date}`);
}

function assertCookedWeight(grams: number | null): void {
  if (grams !== null && !(Number.isFinite(grams) && grams > 0 && grams <= COOKED_WEIGHT_MAX)) {
    throw new Error(`Cooked weight must be above 0 and at most ${COOKED_WEIGHT_MAX}`);
  }
}

function assertDishItem(item: CookedDishItemInput): string {
  const name = item.name.trim();
  if (name === '' || name.length > FOOD_PRODUCT_NAME_MAX) {
    throw new Error(`Dish ingredient name must be 1 to ${FOOD_PRODUCT_NAME_MAX} characters`);
  }
  if (!(Number.isFinite(item.grams) && item.grams > 0 && item.grams <= DISH_ITEM_GRAMS_MAX)) {
    throw new Error(`Dish ingredient grams must be above 0 and at most ${DISH_ITEM_GRAMS_MAX}`);
  }
  if (!isInRange(item.kcal100g, FOOD_PRODUCT_KCAL_MAX)) {
    throw new Error(`Dish ingredient calories must be between 0 and ${FOOD_PRODUCT_KCAL_MAX}`);
  }
  for (const [label, value] of [
    ['protein', item.protein100g],
    ['carbs', item.carbs100g],
    ['fat', item.fat100g],
  ] as const) {
    if (!isInRange(value, FOOD_PRODUCT_MACRO_MAX)) {
      throw new Error(`Dish ingredient ${label} must be between 0 and ${FOOD_PRODUCT_MACRO_MAX}`);
    }
  }
  if (item.productId !== null && !(Number.isInteger(item.productId) && item.productId > 0)) {
    throw new Error('Dish ingredient product must be a positive integer id');
  }
  assertFoodUnit(item.unit ?? 'g');
  return name;
}

async function assertDishUnlocked(db: SQLite.SQLiteDatabase, dishId: number): Promise<void> {
  const dish = await db.getFirstAsync<{ id: number }>('SELECT id FROM cooked_dish WHERE id = ?', [dishId]);
  if (!dish) throw new Error('Dish not found');
  const portions = await db.getFirstAsync<{ n: number }>(
    'SELECT COUNT(*) AS n FROM food_log WHERE cooked_dish_id = ?',
    [dishId]
  );
  if ((portions?.n ?? 0) > 0) throw new Error(DISH_LOCKED_MESSAGE);
}

function itemParams(name: string, item: CookedDishItemInput): (string | number | null)[] {
  return [name, item.grams, item.unit ?? 'g', item.kcal100g, item.protein100g, item.carbs100g, item.fat100g, item.productId];
}

const INSERT_DISH_ITEM =
  'INSERT INTO cooked_dish_item (dish_id, name, grams, unit, kcal_100g, protein_100g, carbs_100g, fat_100g, product_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)';

export function createCookedDish(input: CreateCookedDishInput): Promise<number> {
  return _enqueueWrite('createCookedDish', async () => {
    const name = assertDishName(input.name);
    assertDishDate(input.cookedOn);
    const weight = input.cookedWeightG ?? null;
    assertCookedWeight(weight);
    const itemName = input.item ? assertDishItem(input.item) : null;
    const db = getDatabase();
    let id = 0;
    await db.withTransactionAsync(async () => {
      const result = await db.runAsync(
        'INSERT INTO cooked_dish (name, cooked_on, cooked_weight_g, done, created_at) VALUES (?, ?, ?, 0, ?)',
        [name, input.cookedOn, weight, new Date().toISOString()]
      );
      id = result.lastInsertRowId;
      if (input.item && itemName !== null) {
        await db.runAsync(INSERT_DISH_ITEM, [id, ...itemParams(itemName, input.item)]);
      }
    });
    return id;
  });
}

export function updateCookedDish(id: number, input: { name: string; cookedOn: string }): Promise<void> {
  return _enqueueWrite('updateCookedDish', async () => {
    const name = assertDishName(input.name);
    assertDishDate(input.cookedOn);
    const result = await getDatabase().runAsync('UPDATE cooked_dish SET name = ?, cooked_on = ? WHERE id = ?', [
      name,
      input.cookedOn,
      id,
    ]);
    if (result.changes !== 1) throw new Error('Dish not found');
  });
}

export function setCookedDishWeight(id: number, grams: number | null): Promise<void> {
  return _enqueueWrite('setCookedDishWeight', async () => {
    assertCookedWeight(grams);
    const db = getDatabase();
    await assertDishUnlocked(db, id);
    await db.runAsync('UPDATE cooked_dish SET cooked_weight_g = ? WHERE id = ?', [grams, id]);
  });
}

export function addCookedDishItem(dishId: number, item: CookedDishItemInput): Promise<number> {
  return _enqueueWrite('addCookedDishItem', async () => {
    const name = assertDishItem(item);
    const db = getDatabase();
    await assertDishUnlocked(db, dishId);
    const result = await db.runAsync(INSERT_DISH_ITEM, [dishId, ...itemParams(name, item)]);
    return result.lastInsertRowId;
  });
}

async function dishIdOfItem(db: SQLite.SQLiteDatabase, itemId: number): Promise<number> {
  const row = await db.getFirstAsync<{ dish_id: number }>('SELECT dish_id FROM cooked_dish_item WHERE id = ?', [itemId]);
  if (!row) throw new Error('Dish ingredient not found');
  return row.dish_id;
}

export function updateCookedDishItem(itemId: number, item: CookedDishItemInput): Promise<void> {
  return _enqueueWrite('updateCookedDishItem', async () => {
    const name = assertDishItem(item);
    const db = getDatabase();
    await assertDishUnlocked(db, await dishIdOfItem(db, itemId));
    await db.runAsync(
      `UPDATE cooked_dish_item
       SET name = ?, grams = ?, unit = ?, kcal_100g = ?, protein_100g = ?, carbs_100g = ?, fat_100g = ?, product_id = ?
       WHERE id = ?`,
      [...itemParams(name, item), itemId]
    );
  });
}

export function removeCookedDishItem(itemId: number): Promise<void> {
  return _enqueueWrite('removeCookedDishItem', async () => {
    const db = getDatabase();
    await assertDishUnlocked(db, await dishIdOfItem(db, itemId));
    await db.runAsync('DELETE FROM cooked_dish_item WHERE id = ?', [itemId]);
  });
}

export function markCookedDishDone(id: number): Promise<void> {
  return _enqueueWrite('markCookedDishDone', async () => {
    const result = await getDatabase().runAsync('UPDATE cooked_dish SET done = 1 WHERE id = ?', [id]);
    if (result.changes !== 1) throw new Error('Dish not found');
  });
}

async function readDishes(db: SQLite.SQLiteDatabase, where: string, params: number[]): Promise<CookedDishDetail[]> {
  const dishes = await db.getAllAsync<CookedDishRow>(`${DISH_SELECT} ${where}`, params);
  if (dishes.length === 0) return [];
  const items = await db.getAllAsync<CookedDishItem>(`${DISH_ITEM_SELECT} ORDER BY id`);
  const portions = await db.getAllAsync<{ cooked_dish_id: number; n: number; grams: number | null }>(
    `SELECT cooked_dish_id, COUNT(*) AS n, SUM(grams) AS grams
     FROM food_log WHERE cooked_dish_id IS NOT NULL GROUP BY cooked_dish_id`
  );
  return dishes.map((row) => {
    const own = items.filter((i) => i.dish_id === row.id);
    const portion = portions.find((p) => p.cooked_dish_id === row.id);
    const portionCount = portion?.n ?? 0;
    return {
      ...row,
      done: row.done === 1,
      items: own,
      totals: dishTotals(own),
      portionCount,
      itemCount: own.length,
      locked: portionCount > 0,
      left_g: leftGrams(row.cooked_weight_g, portion?.grams ?? 0),
    };
  });
}

export async function getCookedDish(id: number): Promise<CookedDishDetail | null> {
  const [dish] = await readDishes(getDatabase(), 'WHERE id = ?', [id]);
  return dish ?? null;
}

/** Dishes that are not done and, once they have a cooked weight, still have something left. */
export async function listOpenCookedDishes(): Promise<CookedDishSummary[]> {
  const dishes = await readDishes(getDatabase(), 'WHERE done = 0 ORDER BY cooked_on DESC, id DESC', []);
  return dishes
    .filter((d) => d.left_g === null || d.left_g > 0)
    .map(({ items: _items, ...summary }) => summary);
}

export async function listFoodProducts(): Promise<FoodProduct[]> {
  return getDatabase().getAllAsync<FoodProduct>(`${FOOD_PRODUCT_SELECT} ORDER BY name COLLATE NOCASE, id`);
}

interface DishPortionBasis {
  name: string;
  macros: DishTotals;
}

async function dishPortionBasis(
  db: SQLite.SQLiteDatabase,
  dishId: number,
  grams: number,
  allowDone: boolean
): Promise<DishPortionBasis> {
  if (!(Number.isFinite(grams) && grams > 0 && grams <= FOOD_LOG_GRAMS_MAX)) {
    throw new Error(`Food log grams must be above 0 and at most ${FOOD_LOG_GRAMS_MAX}`);
  }
  const [dish] = await readDishes(db, 'WHERE id = ?', [dishId]);
  if (!dish) throw new Error('Dish not found');
  if (dish.done && !allowDone) throw new Error('Dish is done');
  if (dish.cooked_weight_g === null) throw new Error('Dish has no cooked weight');
  if (dish.items.length === 0) throw new Error('Dish has no ingredients');
  const macros = dishPortionMacros(dish.totals, dish.cooked_weight_g, grams);
  assertFoodLogInput({ label: dish.name.slice(0, FOOD_LOG_LABEL_MAX), ...macros, grams });
  return { name: dish.name.slice(0, FOOD_LOG_LABEL_MAX), macros };
}

export function addDishPortion(input: { dishId: number; date: string; grams: number }): Promise<number> {
  return _enqueueWrite('addDishPortion', async () => {
    if (!isValidDateKey(input.date)) {
      throw new Error(`Food log date is not a valid YYYY-MM-DD key: ${input.date}`);
    }
    const db = getDatabase();
    const { name, macros } = await dishPortionBasis(db, input.dishId, input.grams, false);
    const result = await db.runAsync(
      `INSERT INTO food_log (date, label, calories, protein, carbs, fat, grams, product_id, cooked_dish_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
      [input.date, name, macros.calories, macros.protein, macros.carbs, macros.fat, input.grams, input.dishId, new Date().toISOString()]
    );
    return result.lastInsertRowId;
  });
}

export function updateDishPortion(entryId: number, grams: number): Promise<void> {
  return _enqueueWrite('updateDishPortion', async () => {
    const db = getDatabase();
    const entry = await db.getFirstAsync<{ cooked_dish_id: number | null }>(
      'SELECT cooked_dish_id FROM food_log WHERE id = ?',
      [entryId]
    );
    if (!entry || entry.cooked_dish_id === null) throw new Error('Dish portion not found');
    const { macros } = await dishPortionBasis(db, entry.cooked_dish_id, grams, true);
    await db.runAsync(
      'UPDATE food_log SET grams = ?, calories = ?, protein = ?, carbs = ?, fat = ? WHERE id = ?',
      [grams, macros.calories, macros.protein, macros.carbs, macros.fat, entryId]
    );
  });
}

/**
 * Assigns a recipe to a (date, meal_type) slot, creating the row if it
 * doesn't exist yet. If the slot already holds a consumed meal, the portion
 * it debited is credited back (#303) — reassigning a slot always resets its
 * consumption, even when the incoming recipe_id is the same one that was
 * already there, since the user is re-picking what's in that slot and the
 * previous tick no longer describes anything real. Runs entirely inside one
 * transaction: select, optional credit, and the insert/update must all
 * succeed or none of them do.
 */
export function assignMealToPlan(date: string, meal_type: string, recipe_id: string): Promise<void> {
  return _enqueueWrite('assignMealToPlan', () => _assignMealToPlanImpl(date, meal_type, recipe_id));
}

async function _assignMealToPlanImpl(date: string, meal_type: string, recipe_id: string): Promise<void> {
  const db = getDatabase();
  await db.withTransactionAsync(async () => {
    const existing = await db.getFirstAsync<any>(
      'SELECT * FROM weekly_meal_plan WHERE date = ? AND meal_type = ?',
      [date, meal_type]
    );
    if (existing) {
      if (existing.is_consumed === 1) {
        await _creditPortion(db, existing);
      }
      await db.runAsync(
        'UPDATE weekly_meal_plan SET recipe_id = ?, is_consumed = 0, consumed_from_inventory_id = NULL WHERE id = ?',
        [recipe_id, existing.id]
      );
    } else {
      await db.runAsync(
        'INSERT INTO weekly_meal_plan (date, meal_type, recipe_id, is_consumed) VALUES (?, ?, ?, 0)',
        [date, meal_type, recipe_id]
      );
    }
  });
}

export interface CopyMealsResult {
  copied: number;
  skipped: number;
}

/**
 * Copies a planned meal into the same slot on each target date where that
 * slot is empty. Copies start unticked with no inventory pointer and never
 * touch meal_inventory. Occupied slots are counted as skipped and left as
 * they are, as is every target when the recipe is archived; the source date
 * and malformed or duplicate dates are ignored.
 */
export function copyMealToDates(planId: number, targetDates: string[]): Promise<CopyMealsResult> {
  return _enqueueWrite('copyMealToDates', () => _copyMealToDatesImpl(planId, targetDates));
}

async function _copyMealToDatesImpl(planId: number, targetDates: string[]): Promise<CopyMealsResult> {
  const db = getDatabase();
  const result: CopyMealsResult = { copied: 0, skipped: 0 };
  await db.withTransactionAsync(async () => {
    const source = await db.getFirstAsync<{ date: string; meal_type: string; recipe_id: string }>(
      'SELECT date, meal_type, recipe_id FROM weekly_meal_plan WHERE id = ?',
      [planId]
    );
    if (!source) return;
    const targets = new Set(targetDates.filter((d) => isValidDateKey(d) && d !== source.date));
    for (const date of targets) {
      if (await _insertCopyIfEmpty(db, date, source.meal_type, source.recipe_id)) result.copied++;
      else result.skipped++;
    }
  });
  return result;
}

/**
 * Copies the Lunch and Dinner rows of one day into the empty slots of another
 * day, under the same rules as copyMealToDates.
 */
export function copyDayToDate(fromDate: string, toDate: string): Promise<CopyMealsResult> {
  return _enqueueWrite('copyDayToDate', () => _copyDayToDateImpl(fromDate, toDate));
}

async function _copyDayToDateImpl(fromDate: string, toDate: string): Promise<CopyMealsResult> {
  const result: CopyMealsResult = { copied: 0, skipped: 0 };
  if (fromDate === toDate || !isValidDateKey(fromDate) || !isValidDateKey(toDate)) return result;
  const db = getDatabase();
  await db.withTransactionAsync(async () => {
    const sources = await db.getAllAsync<{ meal_type: string; recipe_id: string }>(
      "SELECT meal_type, recipe_id FROM weekly_meal_plan WHERE date = ? AND meal_type IN ('Lunch', 'Dinner') ORDER BY id",
      [fromDate]
    );
    for (const source of sources) {
      if (await _insertCopyIfEmpty(db, toDate, source.meal_type, source.recipe_id)) result.copied++;
      else result.skipped++;
    }
  });
  return result;
}

async function _insertCopyIfEmpty(
  db: SQLite.SQLiteDatabase,
  date: string,
  meal_type: string,
  recipe_id: string
): Promise<boolean> {
  const occupied = await db.getFirstAsync<{ id: number }>(
    'SELECT id FROM weekly_meal_plan WHERE date = ? AND meal_type = ? LIMIT 1',
    [date, meal_type]
  );
  if (occupied) return false;
  const archived = await db.getFirstAsync<{ id: string }>(
    'SELECT id FROM recipe_library WHERE id = ? AND archived_at IS NOT NULL',
    [recipe_id]
  );
  if (archived) return false;
  await db.runAsync(
    'INSERT INTO weekly_meal_plan (date, meal_type, recipe_id, is_consumed, consumed_from_inventory_id) VALUES (?, ?, ?, 0, NULL)',
    [date, meal_type, recipe_id]
  );
  return true;
}

export function removeMealFromPlan(id: number): Promise<void> {
  return _enqueueWrite('removeMealFromPlan', () => _removeMealFromPlanImpl(id));
}

async function _removeMealFromPlanImpl(id: number): Promise<void> {
  const db = getDatabase();
  await db.withTransactionAsync(async () => {
    const row = await db.getFirstAsync<any>('SELECT * FROM weekly_meal_plan WHERE id = ?', [id]);
    if (!row) return;
    if (row.is_consumed === 1) {
      await _creditPortion(db, row);
    }
    await db.runAsync('DELETE FROM weekly_meal_plan WHERE id = ?', [id]);
  });
}

/**
 * Credits back the exact meal_inventory batch a weekly_meal_plan row's
 * consumption was debited from (#302's consumed_from_inventory_id pointer).
 * A no-op if the pointer is NULL (legacy row, or nothing was ever debited)
 * or if the batch it points at no longer exists.
 *
 * Extracted from toggleMealConsumed's untick branch so assignMealToPlan
 * (#303) can reuse the exact same credit logic when a consumed slot is
 * reassigned. Does NOT open its own transaction — the adapter's
 * withTransactionAsync is not reentrant, so every caller must already be
 * inside one.
 */
async function _creditPortion(
  db: SQLite.SQLiteDatabase,
  planRow: { consumed_from_inventory_id: number | null }
): Promise<void> {
  if (planRow.consumed_from_inventory_id != null) {
    await db.runAsync(
      'UPDATE meal_inventory SET portions_available = portions_available + 1 WHERE id = ?',
      [planRow.consumed_from_inventory_id]
    );
  }
}

export function toggleMealConsumed(id: number, is_consumed: boolean): Promise<void> {
  return _enqueueWrite('toggleMealConsumed', () => _toggleMealConsumedImpl(id, is_consumed));
}

async function _toggleMealConsumedImpl(id: number, is_consumed: boolean): Promise<void> {
  const db = getDatabase();
  await db.withTransactionAsync(async () => {
    const meal = await db.getFirstAsync<any>('SELECT * FROM weekly_meal_plan WHERE id = ?', [id]);
    if (!meal) return;

    // Tracks which meal_inventory row (if any) this plan row's consumption
    // is attributed to. Defaults to whatever was already recorded, so a
    // toggle to the same state (a no-op transition below) leaves it alone.
    let consumedFromInventoryId: number | null = meal.consumed_from_inventory_id ?? null;

    // Changing to consumed: debit FIFO from the oldest batch with stock,
    // and record which batch it came from (#302) so a later untick can
    // credit back that exact row instead of guessing. If there's no stock,
    // don't debit anything and leave the pointer NULL — never pretend a
    // portion was consumed from inventory that doesn't exist.
    if (is_consumed && meal.is_consumed === 0) {
      const inv = await db.getFirstAsync<any>(
        'SELECT * FROM meal_inventory WHERE recipe_id = ? AND portions_available > 0 ORDER BY date_cooked ASC, id ASC LIMIT 1',
        [meal.recipe_id]
      );
      if (inv) {
        await db.runAsync(
          'UPDATE meal_inventory SET portions_available = portions_available - 1 WHERE id = ?',
          [inv.id]
        );
        consumedFromInventoryId = inv.id;
      } else {
        consumedFromInventoryId = null;
      }
    }
    // Reverting from consumed back to planned: credit back ONLY the exact
    // batch this row was debited from — never the most-recently-cooked
    // batch, and never an INSERT fallback (#302); both of those used to
    // create inventory that was never actually cooked. A no-op if that
    // batch row no longer exists (e.g. deleted elsewhere).
    //
    // Orchestrator decision (#302): a row ticked before migration v34 has
    // a NULL consumed_from_inventory_id (legacy data) and gets NO credit
    // here. This is deliberately conservative — it can under-count one
    // portion once, but it can never fabricate stock from nothing.
    else if (!is_consumed && meal.is_consumed === 1) {
      await _creditPortion(db, meal);
      consumedFromInventoryId = null;
    }

    await db.runAsync(
      'UPDATE weekly_meal_plan SET is_consumed = ?, consumed_from_inventory_id = ? WHERE id = ?',
      [is_consumed ? 1 : 0, consumedFromInventoryId, id]
    );
  });
}

// ─────────────────────────────────────────────
// Cooking Tasks CRUD
// ─────────────────────────────────────────────

export interface CookingTask {
  id: number;
  recipe_id: string;
  servings_to_cook: number;
}

export interface CookingTaskWithRecipe extends CookingTask {
  recipe: Recipe;
}

/**
 * Inserts a new cooking task linked to the given recipe and serving count.
 * Called alongside Shopping List population from RecipeDetailScreen.
 */
export function insertCookingTask(
  recipe_id: string,
  servings_to_cook: number
): Promise<void> {
  return _enqueueWrite('insertCookingTask', () => _insertCookingTaskImpl(recipe_id, servings_to_cook));
}

async function _insertCookingTaskImpl(
  recipe_id: string,
  servings_to_cook: number
): Promise<void> {
  const db = getDatabase();
  await db.runAsync(
    'INSERT INTO cooking_tasks (recipe_id, servings_to_cook) VALUES (?, ?)',
    [recipe_id, servings_to_cook]
  );
}

/**
 * Atomically adds every ingredient of a recipe to the shopping list and
 * queues it as a cooking task (#320).
 *
 * Previously RecipeDetailScreen's handleAddToShoppingList looped
 * addShoppingListItem() per ingredient (each an autocommitted single-row
 * INSERT) and then made a separate call to insertCookingTask(). A failure
 * partway through the loop left a half-written shopping list with no
 * matching cooking task, and the screen's catch only surfaced an Alert —
 * nothing rolled back. This wraps the whole batch in one
 * db.withTransactionAsync, same pattern as finishCooking() below.
 *
 * It reuses addShoppingListItem()'s and insertCookingTask()'s single-row SQL
 * by calling their _…Impl functions, not the exports. The exports are
 * queued, and calling one from inside this queued unit would wait for
 * itself forever (#369; writeQueueRules.test.ts enforces it). Neither impl
 * opens its own transaction (each is just one runAsync), so both are safe
 * inside this one.
 *
 * Overlap with another transaction (a focus or foreground sync, say) used to
 * be possible here and could tear this one (#369). It now runs as one unit
 * on the write queue, so it can't. See _enqueueWrite.
 */
export function addRecipeToShoppingList(
  items: { name: string; quantity: number; unit: string }[],
  recipeId: string,
  servings: number
): Promise<void> {
  return _enqueueWrite('addRecipeToShoppingList', () =>
    _addRecipeToShoppingListImpl(items, recipeId, servings)
  );
}

async function _addRecipeToShoppingListImpl(
  items: { name: string; quantity: number; unit: string }[],
  recipeId: string,
  servings: number
): Promise<void> {
  const db = getDatabase();
  await db.withTransactionAsync(async () => {
    for (const item of items) {
      await _addShoppingListItemImpl(item.name, item.quantity, item.unit);
    }
    await _insertCookingTaskImpl(recipeId, servings);
  });
}

/**
 * Returns all cooking tasks joined with their corresponding recipe metadata.
 * Results are ordered by insertion order (oldest task first) so the user
 * cooks in the order they planned their shopping.
 *
 * @returns Array of cooking tasks with full recipe details embedded.
 */
export async function getCookingTasks(): Promise<CookingTaskWithRecipe[]> {
  const db = getDatabase();
  const rows = await db.getAllAsync<any>(`
    SELECT
      ct.id,
      ct.recipe_id,
      ct.servings_to_cook,
      r.title,
      r.calories,
      r.protein,
      r.carbs,
      r.fat,
      r.instructions,
      r.ingredients,
      r.prepTimeMinutes,
      r.defaultServings,
      r.category,
      r.freezerTips
    FROM cooking_tasks ct
    JOIN recipe_library r ON ct.recipe_id = r.id
    ORDER BY ct.id ASC
  `);

  return rows.map((r) => ({
    id: r.id,
    recipe_id: r.recipe_id,
    servings_to_cook: r.servings_to_cook,
    recipe: {
      id: r.recipe_id,
      title: r.title,
      category: r.category,
      calories: r.calories,
      protein: r.protein,
      carbs: r.carbs,
      fat: r.fat,
      prepTimeMinutes: r.prepTimeMinutes,
      defaultServings: r.defaultServings,
      ingredients: parseIngredients(r.ingredients ?? '[]', r.recipe_id),
      instructions: r.instructions,
      freezerTips: r.freezerTips ?? '',
    } as Recipe,
  }));
}

/**
 * Atomic transaction that:
 *   1. Inserts a new meal_inventory batch of servings_to_cook portions
 *   2. Records the cook in cook_log
 *   3. Deletes the cooking task row
 *
 * Called when the user presses "Finished Cooking" on the CookingTasksScreen.
 */
export function finishCooking(
  taskId: number,
  recipe_id: string,
  servings_to_cook: number
): Promise<void> {
  return _enqueueWrite('finishCooking', () =>
    _finishCookingImpl(taskId, recipe_id, servings_to_cook)
  );
}

async function _finishCookingImpl(
  taskId: number,
  recipe_id: string,
  servings_to_cook: number
): Promise<void> {
  const db = getDatabase();
  const date_cooked = toISODate();

  await db.withTransactionAsync(async () => {
    await db.runAsync(
      'INSERT INTO meal_inventory (recipe_id, portions_available, date_cooked) VALUES (?, ?, ?)',
      [recipe_id, servings_to_cook, date_cooked]
    );

    await db.runAsync('INSERT INTO cook_log (recipe_id, portions, date) VALUES (?, ?, ?)', [
      recipe_id,
      servings_to_cook,
      date_cooked,
    ]);

    await db.runAsync('DELETE FROM cooking_tasks WHERE id = ?', [taskId]);
  });
}

/**
 * Removes a cooking task from the queue without logging it to inventory.
 * Used when the user cancels/dismisses a task from CookingTasksScreen.
 *
 * @param taskId - The primary key of the cooking_tasks row to remove.
 */
export function deleteCookingTask(taskId: number): Promise<void> {
  return _enqueueWrite('deleteCookingTask', () => _deleteCookingTaskImpl(taskId));
}

async function _deleteCookingTaskImpl(taskId: number): Promise<void> {
  const db = getDatabase();
  await db.runAsync('DELETE FROM cooking_tasks WHERE id = ?', [taskId]);
}

// ─────────────────────────────────────────────
// Nutrition Analytics Queries (#267)
// ─────────────────────────────────────────────

export interface DailyMacroTotals {
  date: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  /** Number of consumed meals that contributed to this day's totals. */
  mealCount: number;
}

/**
 * Return per-day macro totals (calories, protein, carbs, fat) from meals
 * that were marked as consumed in weekly_meal_plan, joined to recipe_library
 * for macro values, plus the day's food_log entries. Only days that have at
 * least one consumed meal or entry appear; mealCount counts meals only.
 *
 * @param days - How many calendar days back to look (default 30).
 */
export async function getConsumedMacrosByDay(days: number = 30): Promise<DailyMacroTotals[]> {
  const db = getDatabase();
  const cutoffISO = _addDaysKey(toISODate(), -days);

  const rows = await db.getAllAsync<{
    date: string;
    calories: number;
    protein: number;
    carbs: number;
    fat: number;
    meal_count: number;
  }>(
    `SELECT
       date,
       SUM(calories) AS calories,
       SUM(protein)  AS protein,
       SUM(carbs)    AS carbs,
       SUM(fat)      AS fat,
       SUM(is_meal)  AS meal_count
     FROM (
       SELECT p.date AS date, r.calories AS calories, r.protein AS protein,
              r.carbs AS carbs, r.fat AS fat, 1 AS is_meal
       FROM weekly_meal_plan p
       JOIN recipe_library r ON p.recipe_id = r.id
       WHERE p.is_consumed = 1
         AND p.date >= ?
       UNION ALL
       SELECT date, calories, protein, carbs, fat, 0 AS is_meal
       FROM food_log
       WHERE date >= ?
     )
     GROUP BY date
     ORDER BY date ASC`,
    [cutoffISO, cutoffISO]
  );

  return rows.map((r) => ({
    date: r.date,
    calories: r.calories ?? 0,
    protein: r.protein ?? 0,
    carbs: r.carbs ?? 0,
    fat: r.fat ?? 0,
    mealCount: r.meal_count ?? 0,
  }));
}

export interface MealAdherenceSummary {
  /** Total meals that were planned (all weekly_meal_plan rows in window). */
  planned: number;
  /** Total meals that were consumed (is_consumed = 1) in the same window. */
  consumed: number;
  /** consumed / planned as a 0–1 fraction; 0 when planned = 0. */
  adherenceRatio: number;
}

/**
 * Compute meal plan adherence: how many planned meals were actually consumed
 * over the past `days` calendar days.
 *
 * Bounded above by today (#307) — without an upper bound, meals planned
 * ahead of time for future dates would count as "planned" with no chance of
 * having been consumed yet, dragging the ratio down for reasons unrelated
 * to actual adherence. Today's still-unconsumed meals continue to count.
 *
 * @param days - Window size in days (default 30).
 */
export async function getMealAdherence(days: number = 30): Promise<MealAdherenceSummary> {
  const db = getDatabase();
  const todayISO = toISODate();
  const cutoffISO = _addDaysKey(todayISO, -days);

  const row = await db.getFirstAsync<{ planned: number; consumed: number }>(
    `SELECT
       COUNT(*) AS planned,
       SUM(CASE WHEN is_consumed = 1 THEN 1 ELSE 0 END) AS consumed
     FROM weekly_meal_plan
     WHERE date >= ? AND date <= ?`,
    [cutoffISO, todayISO]
  );

  const planned = row?.planned ?? 0;
  const consumed = row?.consumed ?? 0;
  return {
    planned,
    consumed,
    adherenceRatio: planned > 0 ? consumed / planned : 0,
  };
}

export interface EatenRecipeRow {
  recipe_id: string;
  title: string;
  count: number;
}

/**
 * Return the top `limit` most-consumed recipes from weekly_meal_plan history,
 * ordered by consumed count descending.
 *
 * @param limit - Maximum number of recipes to return (default 5).
 */
export async function getMostEatenRecipes(limit: number = 5): Promise<EatenRecipeRow[]> {
  const db = getDatabase();
  const rows = await db.getAllAsync<{ recipe_id: string; title: string; count: number }>(
    `SELECT p.recipe_id, r.title, COUNT(*) AS count
     FROM weekly_meal_plan p
     JOIN recipe_library r ON p.recipe_id = r.id
     WHERE p.is_consumed = 1
     GROUP BY p.recipe_id
     ORDER BY count DESC
     LIMIT ?`,
    [limit]
  );

  return rows.map((r) => ({
    recipe_id: r.recipe_id,
    title: r.title,
    count: r.count,
  }));
}

export interface AverageConsumedMacros {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  /** Total number of consumed meal rows used in the average. */
  sampleSize: number;
}

/**
 * Compute average per-meal macros (calories, protein, carbs, fat) across all
 * meals that have been marked consumed in weekly_meal_plan.
 *
 * Returns zeros with sampleSize = 0 when no consumed meals exist.
 */
export async function getAverageConsumedMacros(): Promise<AverageConsumedMacros> {
  const db = getDatabase();
  const row = await db.getFirstAsync<{
    calories: number | null;
    protein: number | null;
    carbs: number | null;
    fat: number | null;
    sample_size: number;
  }>(
    `SELECT
       AVG(r.calories) AS calories,
       AVG(r.protein)  AS protein,
       AVG(r.carbs)    AS carbs,
       AVG(r.fat)      AS fat,
       COUNT(*)        AS sample_size
     FROM weekly_meal_plan p
     JOIN recipe_library r ON p.recipe_id = r.id
     WHERE p.is_consumed = 1`
  );

  return {
    calories: Math.round(row?.calories ?? 0),
    protein: Math.round(row?.protein ?? 0),
    carbs: Math.round(row?.carbs ?? 0),
    fat: Math.round(row?.fat ?? 0),
    sampleSize: row?.sample_size ?? 0,
  };
}

export interface CookedRecipeRow {
  recipe_id: string;
  title: string;
  totalPortions: number;
  cookEvents: number;
}

/**
 * Return the top `limit` most-cooked recipes from cook_log (v30), ordered by
 * total portions cooked descending. Returns an empty array when cook_log has
 * no rows yet (the table is new — data accumulates as the user cooks).
 *
 * @param limit - Maximum number of recipes to return (default 5).
 */
export async function getMostCookedRecipes(limit: number = 5): Promise<CookedRecipeRow[]> {
  const db = getDatabase();
  const rows = await db.getAllAsync<{
    recipe_id: string;
    title: string;
    total_portions: number;
    cook_events: number;
  }>(
    `SELECT cl.recipe_id, r.title,
            SUM(cl.portions) AS total_portions,
            COUNT(*)          AS cook_events
     FROM cook_log cl
     JOIN recipe_library r ON cl.recipe_id = r.id
     GROUP BY cl.recipe_id
     ORDER BY total_portions DESC
     LIMIT ?`,
    [limit]
  );

  return rows.map((r) => ({
    recipe_id: r.recipe_id,
    title: r.title,
    totalPortions: r.total_portions ?? 0,
    cookEvents: r.cook_events ?? 0,
  }));
}

export interface OftenCookedInput {
  recipe_id: string;
  title: string;
  cook_events: number;
  last_date: string;
}

export interface OftenCookedRecipe {
  recipe_id: string;
  title: string;
  cookEvents: number;
  score: number;
}

const OFTEN_COOKED_DECAY = 0.95;

/**
 * Orders recipes by cook events weighted by recency: events times 0.95 per
 * day since the last cook. A future last date counts as today; a malformed
 * one scores 0. Ties go to the later last date, then title, then id.
 */
export function rankOftenCooked(
  rows: OftenCookedInput[],
  today: string,
  limit: number = 5
): OftenCookedRecipe[] {
  if (!(limit > 0)) return [];
  return rows
    .map((r) => {
      const days = isValidDateKey(r.last_date) ? Math.max(0, _daysBetweenKey(r.last_date, today)) : null;
      const score = days === null ? 0 : r.cook_events * Math.pow(OFTEN_COOKED_DECAY, days);
      return { r, score };
    })
    .sort(
      (a, b) =>
        b.score - a.score ||
        (a.r.last_date < b.r.last_date ? 1 : a.r.last_date > b.r.last_date ? -1 : 0) ||
        a.r.title.localeCompare(b.r.title) ||
        (a.r.recipe_id < b.r.recipe_id ? -1 : a.r.recipe_id > b.r.recipe_id ? 1 : 0)
    )
    .slice(0, limit)
    .map(({ r, score }) => ({
      recipe_id: r.recipe_id,
      title: r.title,
      cookEvents: r.cook_events,
      score,
    }));
}

export async function getOftenCookedRecipes(
  limit: number = 5,
  today: string = toISODate()
): Promise<OftenCookedRecipe[]> {
  const db = getDatabase();
  const rows = await db.getAllAsync<OftenCookedInput>(
    `SELECT cl.recipe_id AS recipe_id, r.title AS title,
            COUNT(*) AS cook_events, MAX(cl.date) AS last_date
     FROM cook_log cl
     JOIN recipe_library r ON cl.recipe_id = r.id
     WHERE r.archived_at IS NULL
     GROUP BY cl.recipe_id, r.title`
  );
  return rankOftenCooked(rows, today, limit);
}

export interface InventorySnapshot {
  /** Total number of distinct recipes currently in stock. */
  recipesInStock: number;
  /** Sum of portions_available across all in-stock recipes. */
  totalPortions: number;
  /** Per-recipe rows for display. */
  items: Array<{
    recipe_id: string;
    title: string;
    portionsAvailable: number;
  }>;
}

/**
 * Return a snapshot of the current meal inventory: how many recipes are in
 * stock and their available portion counts. Uses meal_inventory joined to
 * recipe_library. Empty when no meals are currently prepared.
 */
export async function getInventorySnapshot(): Promise<InventorySnapshot> {
  const db = getDatabase();
  const rows = await db.getAllAsync<{
    recipe_id: string;
    title: string;
    portions_available: number;
  }>(
    `SELECT m.recipe_id, r.title, SUM(m.portions_available) AS portions_available
     FROM meal_inventory m
     JOIN recipe_library r ON m.recipe_id = r.id
     WHERE m.portions_available > 0
     GROUP BY m.recipe_id, r.title
     ORDER BY SUM(m.portions_available) DESC`
  );

  const totalPortions = rows.reduce((sum, r) => sum + (r.portions_available ?? 0), 0);

  return {
    recipesInStock: rows.length,
    totalPortions,
    items: rows.map((r) => ({
      recipe_id: r.recipe_id,
      title: r.title,
      portionsAvailable: r.portions_available,
    })),
  };
}

// ─────────────────────────────────────────────
// App Settings helpers (backed by app_state)
// ─────────────────────────────────────────────

/**
 * Read a value from app_state by key. Returns null when the key is absent.
 * Use the typed wrappers (getWorkoutReminderEnabled etc.) rather than calling
 * this directly where possible.
 */
export async function getSetting(key: string): Promise<string | null> {
  const db = getDatabase();
  const row = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM app_state WHERE key = ?',
    [key]
  );
  return row?.value ?? null;
}

/**
 * Persist a string value in app_state. Upserts so repeated calls are safe.
 */
export function setSetting(key: string, value: string): Promise<void> {
  return _enqueueWrite('setSetting', () => _setSettingImpl(key, value));
}

async function _setSettingImpl(key: string, value: string): Promise<void> {
  const db = getDatabase();
  await db.runAsync(
    'INSERT INTO app_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    [key, value]
  );
}

/**
 * Remove a key from app_state entirely, so getSetting() subsequently
 * returns null rather than a stored string. Deleting an absent key is a
 * harmless no-op.
 */
export function deleteSetting(key: string): Promise<void> {
  return _enqueueWrite('deleteSetting', () => _deleteSettingImpl(key));
}

async function _deleteSettingImpl(key: string): Promise<void> {
  const db = getDatabase();
  await db.runAsync('DELETE FROM app_state WHERE key = ?', [key]);
}

// ── Typed setting keys ────────────────────────

function parseDaySetting(raw: string | null): number | null {
  if (raw === null) return null;
  const trimmed = raw.trim();
  return /^[0-6]$/.test(trimmed) ? Number(trimmed) : null;
}

function parseTimeSetting(raw: string | null): string | null {
  if (raw === null) return null;
  const trimmed = raw.trim();
  return TIME_PATTERN.test(trimmed) ? trimmed : null;
}

function assertDay(day: number): void {
  if (!Number.isInteger(day) || day < 0 || day > 6) {
    throw new RangeError(`Invalid day setting: ${day}`);
  }
}

function assertTime(time: string): void {
  if (parseTimeSetting(time) !== time) {
    throw new RangeError(`Invalid time setting: ${time}`);
  }
}

const SETTING_WORKOUT_REMINDER_ENABLED = 'workoutReminderEnabled';
const SETTING_WORKOUT_REMINDER_TIME = 'workoutReminderTime';
const DEFAULT_WORKOUT_REMINDER_TIME = '08:00';

export async function getWorkoutReminderEnabled(): Promise<boolean> {
  const raw = await getSetting(SETTING_WORKOUT_REMINDER_ENABLED);
  return raw === 'true';
}

export async function setWorkoutReminderEnabled(enabled: boolean): Promise<void> {
  await setSetting(SETTING_WORKOUT_REMINDER_ENABLED, enabled ? 'true' : 'false');
}

export async function getWorkoutReminderTime(): Promise<string> {
  return parseTimeSetting(await getSetting(SETTING_WORKOUT_REMINDER_TIME)) ?? DEFAULT_WORKOUT_REMINDER_TIME;
}

export async function setWorkoutReminderTime(time: string): Promise<void> {
  assertTime(time);
  await setSetting(SETTING_WORKOUT_REMINDER_TIME, time);
}

export type GymTrackingMode = 'full' | 'attendance';

const SETTING_GYM_TRACKING_MODE = 'gymTrackingMode';

export async function getGymTrackingMode(): Promise<GymTrackingMode> {
  return (await getSetting(SETTING_GYM_TRACKING_MODE)) === 'attendance' ? 'attendance' : 'full';
}

export async function setGymTrackingMode(mode: GymTrackingMode): Promise<void> {
  if (mode !== 'full' && mode !== 'attendance') {
    throw new RangeError(`Invalid gym tracking mode: ${mode}`);
  }
  await setSetting(SETTING_GYM_TRACKING_MODE, mode);
}

// ── Cooking reminder settings (Unit 3b) ──────────

const SETTING_COOK_WHEN_EMPTY_ENABLED = 'cookWhenEmptyEnabled';
const SETTING_WEEKLY_COOK_DAY_ENABLED = 'weeklyCookDayEnabled';
const SETTING_WEEKLY_COOK_DAY = 'weeklyCookDay';
const SETTING_WEEKLY_COOK_DAY_TIME = 'weeklyCookDayTime';
const SETTING_COOK_EMPTY_NOTIFIED = 'cookEmptyNotified';

const DEFAULT_WEEKLY_COOK_DAY = 0;        // Sunday
const DEFAULT_WEEKLY_COOK_DAY_TIME = '10:00';

export async function getCookWhenEmptyEnabled(): Promise<boolean> {
  const raw = await getSetting(SETTING_COOK_WHEN_EMPTY_ENABLED);
  return raw === 'true';
}

export async function setCookWhenEmptyEnabled(enabled: boolean): Promise<void> {
  await setSetting(SETTING_COOK_WHEN_EMPTY_ENABLED, enabled ? 'true' : 'false');
}

export async function getWeeklyCookDayEnabled(): Promise<boolean> {
  const raw = await getSetting(SETTING_WEEKLY_COOK_DAY_ENABLED);
  return raw === 'true';
}

export async function setWeeklyCookDayEnabled(enabled: boolean): Promise<void> {
  await setSetting(SETTING_WEEKLY_COOK_DAY_ENABLED, enabled ? 'true' : 'false');
}

/** Returns the cook day as 0–6 (0 = Sunday). */
export async function getWeeklyCookDay(): Promise<number> {
  return parseDaySetting(await getSetting(SETTING_WEEKLY_COOK_DAY)) ?? DEFAULT_WEEKLY_COOK_DAY;
}

export async function setWeeklyCookDay(day: number): Promise<void> {
  assertDay(day);
  await setSetting(SETTING_WEEKLY_COOK_DAY, String(day));
}

export async function getWeeklyCookDayTime(): Promise<string> {
  return parseTimeSetting(await getSetting(SETTING_WEEKLY_COOK_DAY_TIME)) ?? DEFAULT_WEEKLY_COOK_DAY_TIME;
}

export async function setWeeklyCookDayTime(time: string): Promise<void> {
  assertTime(time);
  await setSetting(SETTING_WEEKLY_COOK_DAY_TIME, time);
}

/**
 * Returns true when the cook-empty notification has already been sent for
 * the current empty episode (debounce). Reset this via resetCookEmptyNotified()
 * whenever cooking finishes and inventory is replenished.
 */
export async function getCookEmptyNotified(): Promise<boolean> {
  const raw = await getSetting(SETTING_COOK_EMPTY_NOTIFIED);
  return raw === 'true';
}

export async function setCookEmptyNotified(notified: boolean): Promise<void> {
  await setSetting(SETTING_COOK_EMPTY_NOTIFIED, notified ? 'true' : 'false');
}

/**
 * Reset the cook-empty debounce flag so the next inventory-empty episode
 * can trigger a notification again. Call this after finishCooking() or
 * logCookedMeal() to mark inventory as replenished.
 */
export async function resetCookEmptyNotified(): Promise<void> {
  await setCookEmptyNotified(false);
}

// ── Meal-time reminder settings (#287) ──────────

/**
 * The three meal slots that can each carry a daily reminder.
 */
export type MealType = 'breakfast' | 'lunch' | 'dinner';

const MEAL_REMINDER_ENABLED_KEYS: Record<MealType, string> = {
  breakfast: 'mealReminderBreakfastEnabled',
  lunch:     'mealReminderLunchEnabled',
  dinner:    'mealReminderDinnerEnabled',
};

const MEAL_REMINDER_TIME_KEYS: Record<MealType, string> = {
  breakfast: 'mealReminderBreakfastTime',
  lunch:     'mealReminderLunchTime',
  dinner:    'mealReminderDinnerTime',
};

/** Sensible defaults — disabled until the user opts in. */
const MEAL_REMINDER_DEFAULT_TIMES: Record<MealType, string> = {
  breakfast: '08:00',
  lunch:     '12:30',
  dinner:    '18:30',
};

export async function getMealReminderEnabled(meal: MealType): Promise<boolean> {
  const raw = await getSetting(MEAL_REMINDER_ENABLED_KEYS[meal]);
  return raw === 'true';
}

export async function setMealReminderEnabled(meal: MealType, enabled: boolean): Promise<void> {
  await setSetting(MEAL_REMINDER_ENABLED_KEYS[meal], enabled ? 'true' : 'false');
}

/** Returns the saved reminder time for the meal, or the default if not yet persisted. */
export async function getMealReminderTime(meal: MealType): Promise<string> {
  return parseTimeSetting(await getSetting(MEAL_REMINDER_TIME_KEYS[meal])) ?? MEAL_REMINDER_DEFAULT_TIMES[meal];
}

export async function setMealReminderTime(meal: MealType, time: string): Promise<void> {
  assertTime(time);
  await setSetting(MEAL_REMINDER_TIME_KEYS[meal], time);
}

// ─────────────────────────────────────────────
// Backup & restore helpers (#277)
// ─────────────────────────────────────────────

/**
 * Return the highest version number recorded in schema_version.
 * Used by the backup service to tag the payload and by the restore
 * path to enforce the compatibility gate.
 */
export async function getCurrentSchemaVersion(): Promise<number> {
  const db = getDatabase();
  const row = await db.getFirstAsync<{ max_version: number | null }>(
    'SELECT MAX(version) AS max_version FROM schema_version'
  );
  return row?.max_version ?? 0;
}

/**
 * Return all user-owned table names from sqlite_master, excluding any
 * internal SQLite tables (sqlite_*) and the schema_version table (never
 * backed up or overwritten during restore).
 */
export async function listUserTables(): Promise<string[]> {
  const db = getDatabase();
  const rows = await db.getAllAsync<{ name: string }>(
    `SELECT name FROM sqlite_master
     WHERE type = 'table'
       AND name NOT LIKE 'sqlite_%'
       AND name != 'schema_version'
     ORDER BY name ASC`
  );
  return rows.map((r) => r.name);
}

/**
 * Return all rows from the named table as plain objects.
 * Called once per table during backup export.
 */
export async function dumpTable(
  tableName: string
): Promise<Record<string, unknown>[]> {
  const db = getDatabase();
  // Table name is from sqlite_master — safe to interpolate.
  const rows = await db.getAllAsync<Record<string, unknown>>(
    `SELECT * FROM ${tableName}`
  );
  return rows;
}

/**
 * Read the schema version and every user table as one unit on the write
 * queue, so the result is one point in time: no write or restore can land
 * between two tables. Call this from outside the queue only.
 */
export function dumpAllTables(): Promise<{
  schemaVersion: number;
  tables: Record<string, Record<string, unknown>[]>;
}> {
  return _enqueueWrite('dumpAllTables', async () => {
    const schemaVersion = await getCurrentSchemaVersion();
    const tables: Record<string, Record<string, unknown>[]> = {};
    for (const name of await listUserTables()) {
      tables[name] = await dumpTable(name);
    }
    return { schemaVersion, tables };
  });
}

const RENUMBER_MIGRATION_VERSION = 37;

async function runSetIndexRepair(
  db: ReturnType<typeof getDatabase>,
  backupSchemaVersion: number
): Promise<void> {
  if (backupSchemaVersion >= RENUMBER_MIGRATION_VERSION) {
    await db.execAsync(RESTORE_SET_INDEX_SQL);
    return;
  }
  const renumber = MIGRATIONS.find((m) => m.version === RENUMBER_MIGRATION_VERSION);
  if (!renumber) {
    throw new Error(`Restore failed: migration v${RENUMBER_MIGRATION_VERSION} not found.`);
  }
  if (renumber.precondition) await renumber.precondition(db);
  await db.execAsync(renumber.sql);
}

type RestoreFromPayloadResult = {
  tablesRestored: number;
  rowsRestored: number;
  skipped?: { table: string; columns: string[]; rows: number }[];
  consumedMealsWithoutRefund?: number;
};

const AMOUNT_UNIT_TABLES = ['food_product', 'food_log', 'cooked_dish_item'];

function _restoredValue(table: string, column: string, value: unknown): unknown {
  if (table === 'weekly_meal_plan' && column === 'is_consumed') return Number(value) === 0 ? 0 : 1;
  if (column === 'unit' && AMOUNT_UNIT_TABLES.includes(table)) {
    if (table === 'food_log' && value === null) return null;
    return value === 'ml' ? 'ml' : 'g';
  }
  return value;
}

/**
 * Restore all tables from the backup payload inside a single transaction.
 * Rules:
 *   - schema_version and sqlite_* tables are never touched.
 *   - Only tables that exist in the current DB are restored; unknown tables
 *     in older or newer backups are skipped.
 *   - food_log, food_product, cooked_dish and cooked_dish_item are emptied when the backup has no key for them.
 *   - A food_log row whose cooked_dish_id has no dish after the restore becomes a plain entry, and items
 *     without a dish are deleted.
 *   - Per-row INSERT uses that row's own column list, so columns added by
 *     later migrations default-fill rather than error.
 *   - A row's keys are never used as column identifiers directly: names can't
 *     be parameterised, and a backup file is user-supplied. Each table's real
 *     columns are read once from `PRAGMA table_info(<table>)` and every row is
 *     filtered down to those keys before the INSERT is built. A row left with
 *     no known keys is skipped, not inserted and not counted in rowsRestored.
 *   - A backup can contain rows that violate a UNIQUE index added by a later
 *     migration than the one it was taken under: duplicate (date, meal_type)
 *     rows in weekly_meal_plan, and colliding or gapped set_index values in
 *     workout_set_log. Both unique indexes exist on the live DB, so the
 *     offending INSERT would throw and roll back every table. Both indexes are
 *     therefore dropped first, every table is restored, and then two repairs
 *     run in order inside the same transaction:
 *       1. RESTORE_SLOT_DEDUPE_SQL credits each consumed loser's batch, keeps
 *          one weekly_meal_plan row per (date, meal_type), preferring a
 *          consumed row whose inventory pointer is live, and recreates its
 *          index.
 *       2. The set_index repair depends on backupSchemaVersion. Below 37,
 *          migration 37's precondition and SQL run, renumbering every
 *          partition by (created_at, id). From 37 on, set_index is
 *          authoritative and RESTORE_SET_INDEX_SQL renumbers a partition by
 *          (set_index, created_at, id) only if two of its rows share a
 *          set_index, so a clean backup keeps its values, gaps included. Both
 *          recreate the index.
 *   - What was dropped is reported per table, via console.warn and the
 *     optional `skipped` field of the result.
 *
 * @param payloadTables  The `tables` object from the BackupPayload.
 * @param backupSchemaVersion  The BackupPayload's schemaVersion.
 * @returns A summary of what was restored, plus optionally what was skipped.
 */
export function restoreFromPayload(
  payloadTables: Record<string, Record<string, unknown>[]>,
  backupSchemaVersion: number
): Promise<RestoreFromPayloadResult> {
  // The whole restore, including listUserTables() before its transaction,
  // is one unit on the write queue (#369). Nothing can interleave with it:
  // a sync fired mid-restore waits and then syncs the restored data.
  return _enqueueWrite('restoreFromPayload', () =>
    _restoreFromPayload(payloadTables, backupSchemaVersion)
  );
}

async function _restoreFromPayload(
  payloadTables: Record<string, Record<string, unknown>[]>,
  backupSchemaVersion: number
): Promise<RestoreFromPayloadResult> {
  const db = getDatabase();
  const liveTableNames = await listUserTables();
  const liveTableSet = new Set(liveTableNames);

  let tablesRestored = 0;
  let rowsRestored = 0;
  const skipped: { table: string; columns: string[]; rows: number }[] = [];
  // Consumed meals from a pre-v34 backup restore with a NULL
  // consumed_from_inventory_id, so unticking them credits no batch. Counted
  // after the dedupe replay so only surviving rows are reported.
  let legacyPayload = false;
  let consumedMealsWithoutRefund = 0;

  await db.withTransactionAsync(async () => {
    // Drop first so a legacy backup's duplicate weekly_meal_plan rows or
    // colliding/gapped workout_set_log rows (see above) can all be inserted
    // below; both indexes are recreated by the repair steps after the
    // restore loop.
    await db.execAsync('DROP INDEX IF EXISTS idx_weekly_meal_plan_date_meal_type');
    await db.execAsync('DROP INDEX IF EXISTS idx_workout_set_log_date_exercise_set_index');

    if (liveTableSet.has('food_log') && !('food_log' in payloadTables)) {
      await db.runAsync('DELETE FROM food_log');
    }
    if (liveTableSet.has('food_product') && !('food_product' in payloadTables)) {
      await db.runAsync('DELETE FROM food_product');
    }
    for (const table of ['cooked_dish', 'cooked_dish_item']) {
      if (liveTableSet.has(table) && !(table in payloadTables)) {
        await db.runAsync(`DELETE FROM ${table}`);
      }
    }

    for (const [tableName, rows] of Object.entries(payloadTables)) {
      // Skip tables that don't exist in the current schema
      if (!liveTableSet.has(tableName)) continue;

      // A pre-v34 backup's weekly_meal_plan rows carry no
      // consumed_from_inventory_id key at all. Detect that on the payload
      // (not on the restored rows, where the column exists and is simply
      // NULL).
      if (tableName === 'weekly_meal_plan' && rows.length > 0) {
        const payloadHasRefundPointer = rows.some(
          (row) => 'consumed_from_inventory_id' in row
        );
        if (!payloadHasRefundPointer) legacyPayload = true;
      }

      // Wipe existing rows
      await db.runAsync(`DELETE FROM ${tableName}`);

      // Whitelist this table's real columns (table name is already
      // whitelisted against liveTableSet above; PRAGMA table_info is safe
      // to interpolate a live table name into).
      const columnInfo = await db.getAllAsync<{ name: string }>(
        `PRAGMA table_info(${tableName})`
      );
      const liveColumnSet = new Set(columnInfo.map((c) => c.name));

      const droppedColumns = new Set<string>();
      let skippedRowCount = 0;

      // Re-insert each row using only the keys that are real columns
      for (const row of rows) {
        const allKeys = Object.keys(row);
        const keys = allKeys.filter((k) => liveColumnSet.has(k));

        for (const k of allKeys) {
          if (!liveColumnSet.has(k)) droppedColumns.add(k);
        }

        if (keys.length === 0) {
          if (allKeys.length > 0) skippedRowCount += 1;
          continue;
        }

        const columns = keys.join(', ');
        const placeholders = keys.map(() => '?').join(', ');
        const values = keys.map((k) => _restoredValue(tableName, k, row[k]));

        await db.runAsync(
          `INSERT INTO ${tableName} (${columns}) VALUES (${placeholders})`,
          values as (string | number | null)[]
        );
        rowsRestored += 1;
      }

      if (droppedColumns.size > 0 || skippedRowCount > 0) {
        const entry = {
          table: tableName,
          columns: Array.from(droppedColumns).sort(),
          rows: skippedRowCount,
        };
        skipped.push(entry);
        console.warn(
          `[restoreFromPayload] Table "${tableName}": dropped unknown column(s) [${entry.columns.join(', ')}]; ${skippedRowCount} row(s) skipped entirely (no known columns).`
        );
      }

      tablesRestored += 1;
    }

    // Each step's index was dropped above, before this loop ran — never
    // while it existed — matching the ordering both the dedupe and the
    // renumber require.
    await db.execAsync(RESTORE_SLOT_DEDUPE_SQL);
    await runSetIndexRepair(db, backupSchemaVersion);

    if (liveTableSet.has('cooked_dish')) {
      await db.runAsync(
        'UPDATE food_log SET cooked_dish_id = NULL WHERE cooked_dish_id IS NOT NULL AND cooked_dish_id NOT IN (SELECT id FROM cooked_dish)'
      );
      await db.runAsync('DELETE FROM cooked_dish_item WHERE dish_id NOT IN (SELECT id FROM cooked_dish)');
    }

    if (legacyPayload) {
      const consumed = await db.getFirstAsync<{ n: number }>(
        'SELECT COUNT(*) AS n FROM weekly_meal_plan WHERE is_consumed = 1'
      );
      consumedMealsWithoutRefund = consumed?.n ?? 0;
    }
  });

  return {
    tablesRestored,
    rowsRestored,
    ...(skipped.length > 0 ? { skipped } : {}),
    ...(consumedMealsWithoutRefund > 0 ? { consumedMealsWithoutRefund } : {}),
  };
}

// ── Nutrition goal settings (#274) ────────────────────────────────────────────

function parseNumericSetting(raw: string | null, min: number, max: number): number | null {
  if (raw === null || raw.trim() === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
}

const SETTING_NUTRITION_GOAL_CALORIES = 'nutritionGoalCalories';
const SETTING_NUTRITION_GOAL_PROTEIN = 'nutritionGoalProtein';

/**
 * Read the user's stored nutrition goals from app_state, falling back to
 * NUTRITION_GOALS defaults for any value that has not been persisted yet.
 *
 * Callers (AnalyticsDashboardScreen, SettingsScreen) should call this in
 * their useFocusEffect / loadData to pick up changes made in Settings.
 */
export async function getNutritionGoals(): Promise<NutritionGoals> {
  const [calRaw, protRaw] = await Promise.all([
    getSetting(SETTING_NUTRITION_GOAL_CALORIES),
    getSetting(SETTING_NUTRITION_GOAL_PROTEIN),
  ]);

  const calories = Math.min(
    parseNumericSetting(calRaw, Number.MIN_VALUE, Infinity) ?? NUTRITION_GOALS.calories,
    CALORIE_GOAL_MAX
  );
  const protein = parseNumericSetting(protRaw, Number.MIN_VALUE, Infinity) ?? NUTRITION_GOALS.protein;

  return { calories, protein };
}

/** Persist the user's daily calorie goal (kcal). */
export async function setNutritionGoalCalories(kcal: number): Promise<void> {
  await setSetting(SETTING_NUTRITION_GOAL_CALORIES, String(kcal));
}

/** Persist the user's daily protein goal (grams). */
export async function setNutritionGoalProtein(g: number): Promise<void> {
  await setSetting(SETTING_NUTRITION_GOAL_PROTEIN, String(g));
}

/** Persist both nutrition goals in one transaction: both commit or neither does. */
export function setNutritionGoals(kcal: number, g: number): Promise<void> {
  return _enqueueWrite('setNutritionGoals', async () => {
    const db = getDatabase();
    const upsert =
      'INSERT INTO app_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value';
    await db.withTransactionAsync(async () => {
      await db.runAsync(upsert, [SETTING_NUTRITION_GOAL_CALORIES, String(kcal)]);
      await db.runAsync(upsert, [SETTING_NUTRITION_GOAL_PROTEIN, String(g)]);
    });
  });
}

const SETTING_ADAPTIVE_TDEE_APPLIED_ON = 'adaptiveTdeeAppliedOn';

/** Date the adaptive calorie goal was last applied, or null when never or unreadable. */
export async function getAdaptiveTdeeAppliedOn(): Promise<string | null> {
  const raw = await getSetting(SETTING_ADAPTIVE_TDEE_APPLIED_ON);
  return raw !== null && isValidDateKey(raw) ? raw : null;
}

/** Set the calorie goal and record the apply date in one transaction. Protein is untouched. */
export function applyAdaptiveCalorieGoal(kcal: number, todayISO: string): Promise<void> {
  return _enqueueWrite('applyAdaptiveCalorieGoal', async () => {
    if (!Number.isInteger(kcal) || kcal < CALORIE_GOAL_MIN || kcal > CALORIE_GOAL_MAX) {
      throw new Error(
        `applyAdaptiveCalorieGoal: kcal must be an integer from ${CALORIE_GOAL_MIN} to ${CALORIE_GOAL_MAX}, got ${kcal}`
      );
    }
    if (!isValidDateKey(todayISO)) {
      throw new Error(`applyAdaptiveCalorieGoal: date must be a real YYYY-MM-DD date, got ${todayISO}`);
    }
    const db = getDatabase();
    const upsert =
      'INSERT INTO app_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value';
    await db.withTransactionAsync(async () => {
      await db.runAsync(upsert, [SETTING_NUTRITION_GOAL_CALORIES, String(kcal)]);
      await db.runAsync(upsert, [SETTING_ADAPTIVE_TDEE_APPLIED_ON, todayISO]);
    });
  });
}

// ── User profile settings (#281) ─────────────────────────────────────────────
//
// Profile fields are stored as simple string KV pairs in app_state.
// No schema migration is needed — the existing KV mechanism is reused.

const SETTING_PROFILE_HEIGHT_CM       = 'profileHeightCm';
const SETTING_PROFILE_AGE             = 'profileAge';
const SETTING_PROFILE_SEX             = 'profileSex';
const SETTING_PROFILE_ACTIVITY_LEVEL  = 'profileActivityLevel';
const SETTING_PROFILE_GOAL_TYPE       = 'profileGoalType';
const SETTING_ONBOARDING_COMPLETE     = 'onboardingComplete';

/**
 * Structured user profile object returned by getUserProfile().
 * All fields are optional — null means the user has not yet entered that value.
 */
export interface UserProfileData {
  heightCm:      number | null;
  age:           number | null;
  sex:           Sex | null;
  activityLevel: ActivityLevel | null;
  goalType:      GoalType | null;
}

/** Read all profile fields at once. Returns null for any unset field. */
export async function getUserProfile(): Promise<UserProfileData> {
  const [hRaw, aRaw, sRaw, alRaw, gtRaw] = await Promise.all([
    getSetting(SETTING_PROFILE_HEIGHT_CM),
    getSetting(SETTING_PROFILE_AGE),
    getSetting(SETTING_PROFILE_SEX),
    getSetting(SETTING_PROFILE_ACTIVITY_LEVEL),
    getSetting(SETTING_PROFILE_GOAL_TYPE),
  ]);

  const heightCm = parseNumericSetting(hRaw, 50, 250);
  const age      = parseNumericSetting(aRaw, 10, 120);

  const VALID_SEX: Sex[] = ['male', 'female'];
  const sex = sRaw !== null && (VALID_SEX as string[]).includes(sRaw) ? (sRaw as Sex) : null;

  const VALID_ACTIVITY: ActivityLevel[] = ['sedentary', 'light', 'moderate', 'active', 'very_active'];
  const activityLevel =
    alRaw !== null && (VALID_ACTIVITY as string[]).includes(alRaw)
      ? (alRaw as ActivityLevel)
      : null;

  const VALID_GOAL: GoalType[] = ['cut', 'maintain', 'gain'];
  const goalType =
    gtRaw !== null && (VALID_GOAL as string[]).includes(gtRaw)
      ? (gtRaw as GoalType)
      : null;

  return { heightCm, age, sex, activityLevel, goalType };
}

/** Persist the user's height in centimetres. */
export async function setProfileHeightCm(cm: number): Promise<void> {
  await setSetting(SETTING_PROFILE_HEIGHT_CM, String(cm));
}

/** Persist the user's age in years. */
export async function setProfileAge(years: number): Promise<void> {
  await setSetting(SETTING_PROFILE_AGE, String(years));
}

/** Clear the user's stored height, so getUserProfile() reads it as null. */
export async function clearProfileHeightCm(): Promise<void> {
  await deleteSetting(SETTING_PROFILE_HEIGHT_CM);
}

/** Clear the user's stored age, so getUserProfile() reads it as null. */
export async function clearProfileAge(): Promise<void> {
  await deleteSetting(SETTING_PROFILE_AGE);
}

/** Persist the user's biological sex. */
export async function setProfileSex(sex: Sex): Promise<void> {
  await setSetting(SETTING_PROFILE_SEX, sex);
}

/** Persist the user's activity level. */
export async function setProfileActivityLevel(level: ActivityLevel): Promise<void> {
  await setSetting(SETTING_PROFILE_ACTIVITY_LEVEL, level);
}

/** Persist the user's goal type. */
export async function setProfileGoalType(goal: GoalType): Promise<void> {
  await setSetting(SETTING_PROFILE_GOAL_TYPE, goal);
}

/**
 * Returns true once the user has completed (or explicitly skipped) the
 * onboarding flow. App.tsx uses this to decide whether to show
 * OnboardingScreen or jump straight to the navigator.
 */
export async function getOnboardingComplete(): Promise<boolean> {
  const raw = await getSetting(SETTING_ONBOARDING_COMPLETE);
  return raw === 'true';
}

/** Mark onboarding as complete so the gate in App.tsx never shows it again. */
export async function setOnboardingComplete(complete: boolean): Promise<void> {
  await setSetting(SETTING_ONBOARDING_COMPLETE, complete ? 'true' : 'false');
}

/**
 * Return the most recent non-null body_weight from daily_log, or null when
 * no weight has ever been logged. Used by OnboardingScreen to prefill the
 * weight field.
 */
export async function getLatestBodyWeight(): Promise<number | null> {
  const db = getDatabase();
  const row = await db.getFirstAsync<{ body_weight: number }>(
    'SELECT body_weight FROM daily_log WHERE body_weight IS NOT NULL ORDER BY date DESC LIMIT 1'
  );
  return row?.body_weight ?? null;
}

// ── Hydration settings (v31) ──────────────────────────────────────────────────

const SETTING_HYDRATION_GOAL_ML = 'hydrationGoalMl';
const DEFAULT_HYDRATION_GOAL_ML = 2000;
// Mirrors HYDRATION_MIN/HYDRATION_MAX in SettingsScreen.tsx (the hydration
// stepper's own clamp bounds, #313). Keep these two in sync if either changes.
const HYDRATION_GOAL_MIN_ML = 250;
const HYDRATION_GOAL_MAX_ML = 6000;

/**
 * Read the user's daily hydration goal in ml from app_state.
 * Falls back to the 2000 ml default when not yet set, or when the stored
 * value is empty/whitespace, non-numeric, or outside the Settings hydration
 * stepper's own bounds (250-6000 ml) — see HYDRATION_GOAL_MIN_ML/MAX_ML.
 */
export async function getHydrationGoal(): Promise<number> {
  const raw = await getSetting(SETTING_HYDRATION_GOAL_ML);
  if (raw === null || raw.trim() === '') return DEFAULT_HYDRATION_GOAL_ML;
  const parsed = Number(raw);
  if (
    Number.isFinite(parsed) &&
    parsed >= HYDRATION_GOAL_MIN_ML &&
    parsed <= HYDRATION_GOAL_MAX_ML
  ) {
    return parsed;
  }
  return DEFAULT_HYDRATION_GOAL_ML;
}

/** Persist the user's daily hydration goal in ml. */
export async function setHydrationGoal(ml: number): Promise<void> {
  await setSetting(SETTING_HYDRATION_GOAL_ML, String(ml));
}

// ── Hydration CRUD (water_ml column on daily_log, migration v31) ──────────────

/**
 * Return today's logged water total for the given date key (YYYY-MM-DD).
 * Returns 0 when the row doesn't exist or water_ml has not been set.
 */
export async function getWaterForDay(dateKey: string): Promise<number> {
  const db = getDatabase();
  const row = await db.getFirstAsync<{ water_ml: number }>(
    'SELECT water_ml FROM daily_log WHERE date = ?',
    [dateKey]
  );
  return row?.water_ml ?? 0;
}

/**
 * Increment (or decrement) the water total for `dateKey` by `ml`.
 * The result is clamped to a minimum of 0 — it never goes negative.
 *
 * Ensures a daily_log row exists for `dateKey` first (#305) — e.g. when
 * `dateKey` is outside the current rolling window — using the same
 * template/hammer-task values syncRollingSchedule() would generate for it,
 * then applies the increment to that row's (default 0) water_ml.
 */
export function addWater(dateKey: string, ml: number): Promise<void> {
  return _enqueueWrite('addWater', () => _addWaterImpl(dateKey, ml));
}

async function _addWaterImpl(dateKey: string, ml: number): Promise<void> {
  const db = getDatabase();
  await _ensureDailyLogRow(db, dateKey);
  const result = await db.runAsync(
    `UPDATE daily_log SET water_ml = MAX(0, water_ml + ?) WHERE date = ?`,
    [ml, dateKey]
  );
  _assertWrote(result, 'addWater', dateKey);
}

/**
 * Overwrite the water total for `dateKey` to exactly `ml` (clamped ≥ 0).
 * Ensures a daily_log row exists for `dateKey` first (#305).
 */
export function setWaterForDay(dateKey: string, ml: number): Promise<void> {
  return _enqueueWrite('setWaterForDay', () => _setWaterForDayImpl(dateKey, ml));
}

async function _setWaterForDayImpl(dateKey: string, ml: number): Promise<void> {
  const db = getDatabase();
  await _ensureDailyLogRow(db, dateKey);
  const clamped = Math.max(0, ml);
  const result = await db.runAsync(
    `UPDATE daily_log SET water_ml = ? WHERE date = ?`,
    [clamped, dateKey]
  );
  _assertWrote(result, 'setWaterForDay', dateKey);
}

/**
 * Return water_ml for each day in the given date range, ordered ascending.
 * Days with no row (outside the rolling window) are omitted.
 *
 * @param sinceDateKey - Earliest date to include (YYYY-MM-DD).
 * @param untilDateKey - Latest date to include (YYYY-MM-DD), inclusive.
 *   Defaults to today. Without this bound, the future daily_log rows
 *   _syncRollingSchedule() pre-creates (today+1..+7, water_ml = 0) would be
 *   included and silently drag down a "last N days" average (#306).
 */
export async function getWaterHistory(
  sinceDateKey: string,
  untilDateKey: string = toISODate()
): Promise<{ date: string; water_ml: number }[]> {
  const db = getDatabase();
  const rows = await db.getAllAsync<{ date: string; water_ml: number }>(
    'SELECT date, water_ml FROM daily_log WHERE date >= ? AND date <= ? ORDER BY date ASC',
    [sinceDateKey, untilDateKey]
  );
  return rows;
}

// ── Body measurements CRUD (body_measurements table, migration v32) ───────────

/** A single body-measurement record (one row per date). */
export interface BodyMeasurement {
  id: number;
  date: string;
  waist_cm: number | null;
  chest_cm: number | null;
  hips_cm: number | null;
  thigh_cm: number | null;
  arm_cm: number | null;
}

type MeasurementInput = {
  waist_cm?: number | null;
  chest_cm?: number | null;
  hips_cm?: number | null;
  thigh_cm?: number | null;
  arm_cm?: number | null;
};

/**
 * Upsert a body-measurement entry for `date`.
 *
 * Only finite numeric fields are written (null, undefined, NaN and Infinity
 * are ignored); existing values are never overwritten with NULL. If no field
 * qualifies, nothing is written and no row is created.
 *
 * @param date   - YYYY-MM-DD date key.
 * @param fields - Partial measurement object; non-finite fields are ignored.
 */
export function logBodyMeasurement(
  date: string,
  fields: MeasurementInput
): Promise<void> {
  return _enqueueWrite('logBodyMeasurement', () => _logBodyMeasurementImpl(date, fields));
}

async function _logBodyMeasurementImpl(
  date: string,
  fields: MeasurementInput
): Promise<void> {
  const db = getDatabase();
  const provided = MEASUREMENT_FIELDS.filter((c) => Number.isFinite(fields[c]));
  if (provided.length === 0) return;

  const existing = await db.getFirstAsync<{ id: number }>(
    'SELECT id FROM body_measurements WHERE date = ?',
    [date]
  );

  if (!existing) {
    await db.runAsync(
      `INSERT INTO body_measurements (date, ${provided.join(', ')})
       VALUES (?, ${provided.map(() => '?').join(', ')})`,
      [date, ...provided.map((c) => fields[c] as number)]
    );
    return;
  }

  const setClauses = provided.map((c) => `${c} = ?`);
  const values: number[] = provided.map((c) => fields[c] as number);

  await db.runAsync(
    `UPDATE body_measurements SET ${setClauses.join(', ')} WHERE id = ?`,
    [...values, existing.id]
  );
}

const MEASUREMENT_FIELDS = ['waist_cm', 'chest_cm', 'hips_cm', 'thigh_cm', 'arm_cm'] as const;

/**
 * Return body-measurement rows since `sinceDateKey` (inclusive), ordered
 * ascending by date. Returns all rows when `sinceDateKey` is omitted. Rows
 * with no value in any measurement column are skipped.
 *
 * @param sinceDateKey - Optional earliest date (YYYY-MM-DD) to include.
 */
export async function getBodyMeasurements(
  sinceDateKey?: string
): Promise<BodyMeasurement[]> {
  const db = getDatabase();
  const hasValue = MEASUREMENT_FIELDS.map((c) => `${c} IS NOT NULL`).join(' OR ');
  if (sinceDateKey) {
    return db.getAllAsync<BodyMeasurement>(
      `SELECT * FROM body_measurements WHERE date >= ? AND (${hasValue}) ORDER BY date ASC`,
      [sinceDateKey]
    );
  }
  return db.getAllAsync<BodyMeasurement>(
    `SELECT * FROM body_measurements WHERE ${hasValue} ORDER BY date ASC`
  );
}

export type MeasurementField = (typeof MEASUREMENT_FIELDS)[number];

/** The newest non-NULL value of one measurement column and the date of the row it came from. */
export type DatedMeasurement = { value: number; date: string };

export type LatestMeasurements = Record<MeasurementField, DatedMeasurement | null>;

/**
 * Return each body measurement's newest non-NULL value together with the date
 * of the row it came from (null per field if never logged). Returns null when
 * no field has ever had a value.
 */
export async function getLatestMeasurements(): Promise<LatestMeasurements | null> {
  const db = getDatabase();
  const row = await db.getFirstAsync<Record<string, number | string | null>>(
    `SELECT
       (SELECT waist_cm FROM body_measurements WHERE waist_cm IS NOT NULL ORDER BY date DESC LIMIT 1) AS waist_cm,
       (SELECT date FROM body_measurements WHERE waist_cm IS NOT NULL ORDER BY date DESC LIMIT 1) AS waist_date,
       (SELECT chest_cm FROM body_measurements WHERE chest_cm IS NOT NULL ORDER BY date DESC LIMIT 1) AS chest_cm,
       (SELECT date FROM body_measurements WHERE chest_cm IS NOT NULL ORDER BY date DESC LIMIT 1) AS chest_date,
       (SELECT hips_cm FROM body_measurements WHERE hips_cm IS NOT NULL ORDER BY date DESC LIMIT 1) AS hips_cm,
       (SELECT date FROM body_measurements WHERE hips_cm IS NOT NULL ORDER BY date DESC LIMIT 1) AS hips_date,
       (SELECT thigh_cm FROM body_measurements WHERE thigh_cm IS NOT NULL ORDER BY date DESC LIMIT 1) AS thigh_cm,
       (SELECT date FROM body_measurements WHERE thigh_cm IS NOT NULL ORDER BY date DESC LIMIT 1) AS thigh_date,
       (SELECT arm_cm FROM body_measurements WHERE arm_cm IS NOT NULL ORDER BY date DESC LIMIT 1) AS arm_cm,
       (SELECT date FROM body_measurements WHERE arm_cm IS NOT NULL ORDER BY date DESC LIMIT 1) AS arm_date`
  );
  if (!row) return null;

  const result = {} as LatestMeasurements;
  let any = false;
  for (const field of MEASUREMENT_FIELDS) {
    const value = row[field];
    const date = row[field.replace('_cm', '_date')];
    if (typeof value === 'number' && typeof date === 'string') {
      result[field] = { value, date };
      any = true;
    } else {
      result[field] = null;
    }
  }
  return any ? result : null;
}

// ── Workout set log CRUD (workout_set_log table, migration v33) ───────────────

/** A single logged workout set. */
export interface WorkoutSet {
  id: number;
  date: string;
  exercise: string;
  set_index: number;
  reps: number;
  weight_kg: number;
  /** `'warmup'` for a warm-up set; null (or absent) for a working set. */
  set_type?: string | null;
  created_at: string;
}

/** Details of one set to log. Omit `setType` for a working set. */
export interface WorkoutSetInput {
  reps: number;
  weightKg: number;
  setType?: 'warmup';
}

/**
 * Insert one logged set for an exercise on `date`.
 *
 * `set_index` is NOT caller-supplied: it's assigned atomically as one past the
 * current max set_index for this (date, exercise) pair, via a single
 * INSERT…SELECT rather than a separate read-then-write. The schema enforces
 * UNIQUE(date, exercise, set_index), so any remaining race would throw here
 * rather than silently duplicate.
 *
 * @param date      - YYYY-MM-DD date key (use toISODate() / localDateKey()).
 * @param exercise  - Exercise name (matches Exercise.name from daily_log.exercises).
 * @param set       - Set details: reps performed, weight in kg, and `setType: 'warmup'` for a warm-up.
 */
export function logWorkoutSet(
  date: string,
  exercise: string,
  set: WorkoutSetInput
): Promise<void> {
  return _enqueueWrite('logWorkoutSet', () => _logWorkoutSetImpl(date, exercise, set));
}

async function _logWorkoutSetImpl(
  date: string,
  exercise: string,
  set: WorkoutSetInput
): Promise<void> {
  const db = getDatabase();
  const createdAt = new Date().toISOString();
  await db.runAsync(
    `INSERT INTO workout_set_log (date, exercise, set_index, reps, weight_kg, created_at, set_type)
     SELECT ?, ?, COALESCE(MAX(set_index), -1) + 1, ?, ?, ?, ?
     FROM workout_set_log WHERE date = ? AND exercise = ?`,
    [
      date,
      exercise,
      set.reps,
      set.weightKg,
      createdAt,
      set.setType === 'warmup' ? 'warmup' : null,
      date,
      exercise,
    ]
  );
}

// set_index is the display order: unique per (date, exercise) and independent of created_at, so clock changes cannot reorder sets.
export const WORKOUT_SETS_FOR_DAY_SQL = `SELECT * FROM workout_set_log WHERE date = ?
     ORDER BY exercise ASC, set_index ASC`;

export const WORKOUT_HISTORY_SINCE_SQL = `SELECT * FROM workout_set_log WHERE exercise = ? AND date >= ?
       ORDER BY date ASC, set_index ASC`;

export const WORKOUT_HISTORY_SQL = `SELECT * FROM workout_set_log WHERE exercise = ?
     ORDER BY date ASC, set_index ASC`;

/**
 * Return all sets logged for `date`, ordered by exercise name then set_index.
 * Used on the Dashboard to display already-logged sets for today's session.
 *
 * @param date - YYYY-MM-DD date key.
 */
export async function getWorkoutSetsForDay(date: string): Promise<WorkoutSet[]> {
  const db = getDatabase();
  return db.getAllAsync<WorkoutSet>(WORKOUT_SETS_FOR_DAY_SQL, [date]);
}

/**
 * Return all sets logged for `exercise` since `sinceDateKey` (inclusive),
 * ordered by date then set_index. Used to build progression charts and
 * compute PRs.
 *
 * @param exercise      - Exercise name.
 * @param sinceDateKey  - Optional earliest date (YYYY-MM-DD). Defaults to all history.
 */
export async function getWorkoutHistory(
  exercise: string,
  sinceDateKey?: string
): Promise<WorkoutSet[]> {
  const db = getDatabase();
  if (sinceDateKey) {
    return db.getAllAsync<WorkoutSet>(WORKOUT_HISTORY_SINCE_SQL, [exercise, sinceDateKey]);
  }
  return db.getAllAsync<WorkoutSet>(WORKOUT_HISTORY_SQL, [exercise]);
}

export interface WorkoutSetExportRow {
  date: string;
  exercise: string;
  set_index: number;
  set_type: string | null;
  reps: number | null;
  weight_kg: number | null;
  created_at: string | null;
}

export async function getAllWorkoutSetsForExport(): Promise<WorkoutSetExportRow[]> {
  const db = getDatabase();
  return db.getAllAsync<WorkoutSetExportRow>(
    `SELECT date, exercise, set_index, set_type, reps, weight_kg, created_at
     FROM workout_set_log
     ORDER BY date, exercise, set_index`
  );
}

export const WORKOUT_LAST_SET_SQL = `SELECT * FROM workout_set_log
     WHERE exercise = ? AND date < ? AND (set_type IS NULL OR set_type <> 'warmup')
     ORDER BY date DESC, set_index DESC LIMIT 1`;

/**
 * Return the last working set of the most recent session of `exercise`
 * before `beforeDate`, or null if there is none. Warm-ups never count.
 *
 * @param exercise   - Exact exercise name as logged.
 * @param beforeDate - YYYY-MM-DD; only earlier dates are considered.
 */
export async function getLastSetForExercise(
  exercise: string,
  beforeDate: string
): Promise<WorkoutSet | null> {
  const db = getDatabase();
  return db.getFirstAsync<WorkoutSet>(WORKOUT_LAST_SET_SQL, [exercise, beforeDate]);
}

/**
 * Return the distinct exercise names that have at least one working set,
 * sorted alphabetically.
 */
export async function getLoggedExercises(): Promise<string[]> {
  const db = getDatabase();
  const rows = await db.getAllAsync<{ exercise: string }>(
    `SELECT DISTINCT exercise FROM workout_set_log
     WHERE set_type IS NULL OR set_type <> 'warmup'
     ORDER BY exercise ASC`
  );
  return rows.map((r) => r.exercise);
}

/**
 * Delete a single logged set by its primary key id.
 * Used when the user removes a mis-entered set from the Dashboard.
 *
 * @param id - Primary key of the workout_set_log row.
 */
export function deleteWorkoutSet(id: number): Promise<void> {
  return _enqueueWrite('deleteWorkoutSet', () => _deleteWorkoutSetImpl(id));
}

async function _deleteWorkoutSetImpl(id: number): Promise<void> {
  const db = getDatabase();
  await db.runAsync('DELETE FROM workout_set_log WHERE id = ?', [id]);
}

// ── Backup reminder settings (#293) ──────────────────────────────────────────
//
// Stored as KV pairs in app_state — no schema migration required.
// Disabled by default; the user opts in from the "Data & backup" section of
// SettingsScreen.

const SETTING_BACKUP_REMINDER_ENABLED = 'backupReminderEnabled';
const SETTING_BACKUP_REMINDER_DAY     = 'backupReminderDay';
const SETTING_BACKUP_REMINDER_TIME    = 'backupReminderTime';

const DEFAULT_BACKUP_REMINDER_DAY  = 0;       // Sunday
const DEFAULT_BACKUP_REMINDER_TIME = '18:00'; // 6 pm

/** Returns true when the periodic backup reminder is enabled. Default: false. */
export async function getBackupReminderEnabled(): Promise<boolean> {
  const raw = await getSetting(SETTING_BACKUP_REMINDER_ENABLED);
  return raw === 'true';
}

/** Persist whether the periodic backup reminder is enabled. */
export async function setBackupReminderEnabled(enabled: boolean): Promise<void> {
  await setSetting(SETTING_BACKUP_REMINDER_ENABLED, enabled ? 'true' : 'false');
}

/** Returns the saved weekday (0–6, 0 = Sunday) for the backup reminder. */
export async function getBackupReminderDay(): Promise<number> {
  return parseDaySetting(await getSetting(SETTING_BACKUP_REMINDER_DAY)) ?? DEFAULT_BACKUP_REMINDER_DAY;
}

/** Persist the weekday (0–6) for the backup reminder. */
export async function setBackupReminderDay(day: number): Promise<void> {
  assertDay(day);
  await setSetting(SETTING_BACKUP_REMINDER_DAY, String(day));
}

/** Returns the saved time ("HH:MM") for the backup reminder. Default: "18:00". */
export async function getBackupReminderTime(): Promise<string> {
  return parseTimeSetting(await getSetting(SETTING_BACKUP_REMINDER_TIME)) ?? DEFAULT_BACKUP_REMINDER_TIME;
}

/** Persist the time ("HH:MM") for the backup reminder. */
export async function setBackupReminderTime(time: string): Promise<void> {
  assertTime(time);
  await setSetting(SETTING_BACKUP_REMINDER_TIME, time);
}

// ── Weekly review settings and reads ─────────────────────────────────────────

const SETTING_WEEKLY_REVIEW_ENABLED = 'weeklyReviewEnabled';
const SETTING_WEEKLY_REVIEW_DAY     = 'weeklyReviewDay';
const SETTING_WEEKLY_REVIEW_TIME    = 'weeklyReviewTime';

const DEFAULT_WEEKLY_REVIEW_DAY  = 0;       // Sunday
const DEFAULT_WEEKLY_REVIEW_TIME = '19:00';

let knownWeeklyReviewEnabled: boolean | null = null;

/** Returns false only when the weekly review was switched off. Default: true. */
export async function getWeeklyReviewEnabled(): Promise<boolean> {
  const raw = await getSetting(SETTING_WEEKLY_REVIEW_ENABLED);
  knownWeeklyReviewEnabled = raw !== 'false';
  return knownWeeklyReviewEnabled;
}

export function peekWeeklyReviewEnabled(): boolean {
  return knownWeeklyReviewEnabled ?? true;
}

export async function setWeeklyReviewEnabled(enabled: boolean): Promise<void> {
  await setSetting(SETTING_WEEKLY_REVIEW_ENABLED, enabled ? 'true' : 'false');
  knownWeeklyReviewEnabled = enabled;
}

/** Returns the saved weekday (0–6, 0 = Sunday) for the weekly review. */
export async function getWeeklyReviewDay(): Promise<number> {
  return parseDaySetting(await getSetting(SETTING_WEEKLY_REVIEW_DAY)) ?? DEFAULT_WEEKLY_REVIEW_DAY;
}

export async function setWeeklyReviewDay(day: number): Promise<void> {
  assertDay(day);
  await setSetting(SETTING_WEEKLY_REVIEW_DAY, String(day));
}

/** Returns the saved time ("HH:MM") for the weekly review. Default: "19:00". */
export async function getWeeklyReviewTime(): Promise<string> {
  return parseTimeSetting(await getSetting(SETTING_WEEKLY_REVIEW_TIME)) ?? DEFAULT_WEEKLY_REVIEW_TIME;
}

export async function setWeeklyReviewTime(time: string): Promise<void> {
  assertTime(time);
  await setSetting(SETTING_WEEKLY_REVIEW_TIME, time);
}

export const WORKOUT_SETS_BETWEEN_SQL = `SELECT * FROM workout_set_log WHERE date >= ? AND date <= ?
     ORDER BY date ASC, exercise ASC, set_index ASC`;

/**
 * Return every set of every exercise logged from `fromISO` to `toISO`
 * (inclusive), warm-ups included, ordered by date, exercise, then set_index.
 */
export async function getWorkoutSetsBetween(fromISO: string, toISO: string): Promise<WorkoutSet[]> {
  const db = getDatabase();
  return db.getAllAsync<WorkoutSet>(WORKOUT_SETS_BETWEEN_SQL, [fromISO, toISO]);
}
