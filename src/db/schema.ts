/**
 * SQLite schema for the 7-Day Rolling Window architecture.
 *
 * Core tables:
 *   - schema_version   — applied migration versions (never use user_version PRAGMA)
 *   - app_state        — key-value store (e.g., app_start_date)
 *   - weekly_template  — 7 base rows, one per weekday (seeded in v4-v10)
 *   - daily_log        — rolling tracker, date-keyed; history is retained (not pruned, #300) —
 *                        callers bound their own reads via getRollingWindow()/getDailyLogsBetween()
 *                        body_weight column (v20) stores weight — there is no weight_log table
 *
 * Selected migration notes:
 *   v11-v12: ADD COLUMN exercises TEXT to weekly_template / daily_log
 *   v20:     ADD COLUMN body_weight REAL to daily_log
 *   v21:     ADD COLUMN additional_workouts TEXT to daily_log
 *   v22:     CREATE TABLE bio_force_library
 *   v23:     CREATE TABLE recipe_library
 *   v24:     CREATE TABLE shopping_list
 *   v25:     CREATE TABLE meal_inventory
 *   v26:     CREATE TABLE weekly_meal_plan
 *   v27:     CREATE TABLE cooking_tasks
 *   v28:     UPDATE recipe_library — correct macro values to engine-computed data
 *   v29:     CREATE TABLE off_cache (Open Food Facts ingredient cache)
 *   v30:     CREATE TABLE cook_log (persistent cook-event history)
 */

// ─── Exercise type (shared between DB layer and UI) ───────────────────────────

export interface Exercise {
  /** Stable per-exercise identifier — survives restarts. */
  id: string;
  name: string;
  sets: string;
  reps: string;
  /** YouTube URL; empty string if no tutorial available. */
  videoUrl: string;
  /** Per-day completion state stored in daily_log.exercises. */
  completed: boolean;
}

// ─── Bootstrap ────────────────────────────────────────────────────────────────

export const CREATE_SCHEMA_VERSION_TABLE = `
  CREATE TABLE IF NOT EXISTS schema_version (
    version INTEGER PRIMARY KEY NOT NULL
  );
`;

export const CREATE_BIO_FORCE_LIBRARY_TABLE = `
  CREATE TABLE IF NOT EXISTS bio_force_library (
    id INTEGER PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    muscle_group TEXT NOT NULL,
    description TEXT,
    video_url TEXT,
    data TEXT NOT NULL
  );
`;

export const CREATE_RECIPE_LIBRARY_TABLE = `
  CREATE TABLE IF NOT EXISTS recipe_library (
    id TEXT PRIMARY KEY NOT NULL,
    title TEXT NOT NULL,
    category TEXT NOT NULL,
    calories INTEGER NOT NULL,
    protein INTEGER NOT NULL,
    carbs INTEGER NOT NULL,
    fat INTEGER NOT NULL,
    prepTimeMinutes INTEGER NOT NULL,
    defaultServings INTEGER NOT NULL,
    ingredients TEXT NOT NULL,
    instructions TEXT NOT NULL,
    freezerTips TEXT
  );
`;

export const CREATE_SHOPPING_LIST_TABLE = `
  CREATE TABLE IF NOT EXISTS shopping_list (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ingredient_name TEXT NOT NULL,
    total_quantity REAL NOT NULL,
    unit TEXT NOT NULL,
    is_checked INTEGER NOT NULL DEFAULT 0
  );
`;

export const CREATE_MEAL_INVENTORY_TABLE = `
  CREATE TABLE IF NOT EXISTS meal_inventory (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    recipe_id TEXT NOT NULL,
    portions_available INTEGER NOT NULL CHECK(portions_available >= 0),
    date_cooked TEXT NOT NULL,
    FOREIGN KEY(recipe_id) REFERENCES recipe_library(id)
  );
`;

/**
 * v27 — Cooking Tasks queue.
 * Rows are inserted when the user adds a recipe to the Shopping List,
 * and deleted (with inventory update) when they press "Finished Cooking".
 */
export const CREATE_COOKING_TASKS_TABLE = `
  CREATE TABLE IF NOT EXISTS cooking_tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    recipe_id TEXT NOT NULL,
    servings_to_cook INTEGER NOT NULL,
    FOREIGN KEY(recipe_id) REFERENCES recipe_library(id)
  );
`;

export const CREATE_WEEKLY_MEAL_PLAN_TABLE = `
  CREATE TABLE IF NOT EXISTS weekly_meal_plan (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date TEXT NOT NULL,
    meal_type TEXT NOT NULL,
    recipe_id TEXT NOT NULL,
    is_consumed INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY(recipe_id) REFERENCES recipe_library(id)
  );
`;

// ─── Table DDL ────────────────────────────────────────────────────────────────

export const CREATE_APP_STATE_TABLE = `
  CREATE TABLE IF NOT EXISTS app_state (
    key   TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL
  );
`;

export const CREATE_WEEKLY_TEMPLATE_TABLE = `
  CREATE TABLE IF NOT EXISTS weekly_template (
    day_of_week      INTEGER PRIMARY KEY NOT NULL,
    walking_task     TEXT    NOT NULL,
    hammer_task      TEXT    NOT NULL,
    is_rest_day      INTEGER NOT NULL DEFAULT 0,
    is_meal_prep_day INTEGER NOT NULL DEFAULT 0
  );
`;

export const CREATE_DAILY_LOG_TABLE = `
  CREATE TABLE IF NOT EXISTS daily_log (
    date              TEXT    PRIMARY KEY NOT NULL,
    walking_task      TEXT    NOT NULL,
    hammer_task       TEXT    NOT NULL,
    walk_completed    INTEGER NOT NULL DEFAULT 0,
    hammer_completed  INTEGER NOT NULL DEFAULT 0,
    fasting_completed INTEGER NOT NULL DEFAULT 0,
    is_rest_day       INTEGER NOT NULL DEFAULT 0,
    is_meal_prep_day  INTEGER NOT NULL DEFAULT 0
  );
`;

// ─── Column additions (v11 / v12) ─────────────────────────────────────────────

export const ADD_EXERCISES_TO_WEEKLY_TEMPLATE = `
  ALTER TABLE weekly_template ADD COLUMN exercises TEXT NOT NULL DEFAULT '[]';
`;

export const ADD_EXERCISES_TO_DAILY_LOG = `
  ALTER TABLE daily_log ADD COLUMN exercises TEXT NOT NULL DEFAULT '[]';
`;

// ─── Column additions (v20 / v21) ─────────────────────────────────────────────

export const ADD_BODY_WEIGHT_TO_DAILY_LOG = `
  ALTER TABLE daily_log ADD COLUMN body_weight REAL;
`;

export const ADD_ADDITIONAL_WORKOUTS_TO_DAILY_LOG = `
  ALTER TABLE daily_log ADD COLUMN additional_workouts TEXT NOT NULL DEFAULT '[]';
`;

// ─── Exercise seed data ───────────────────────────────────────────────────────
// Stable IDs use deterministic short strings so they never change between
// migrations or reinstalls — the UI relies on these IDs for completion state.

/** Monday — Upper Push/Pull */
export const EXERCISES_MON: Exercise[] = [
  {
    id: 'mon-01', name: 'Chest Press', sets: '3', reps: '8-10',
    videoUrl: 'https://www.youtube.com/watch?v=cgHlQLlYffk', completed: false,
  },
  {
    id: 'mon-02', name: 'Lat Pulldown', sets: '3', reps: '8-10',
    videoUrl: 'https://www.youtube.com/watch?v=TRC5LCYi6W0', completed: false,
  },
  {
    id: 'mon-03', name: 'Seated Row', sets: '3', reps: '8-10',
    videoUrl: 'https://www.youtube.com/watch?v=qvJK5l34WsY', completed: false,
  },
  {
    id: 'mon-04', name: 'Butterfly', sets: '3', reps: '8-10',
    videoUrl: 'https://www.youtube.com/watch?v=y5Z4V_cBDoE', completed: false,
  },
];

/** Tuesday — Lower Body */
export const EXERCISES_TUE: Exercise[] = [
  {
    id: 'tue-01', name: 'Smith Squats', sets: '4', reps: '10-12',
    videoUrl: 'https://www.youtube.com/watch?v=KvpLvDF0kfA', completed: false,
  },
  {
    id: 'tue-02', name: 'Reverse Lunges', sets: '4', reps: '10-12',
    videoUrl: '', completed: false,
  },
  {
    id: 'tue-03', name: 'Leg Extension', sets: '4', reps: '10-12',
    videoUrl: 'https://www.youtube.com/watch?v=MAbThtU8Sis', completed: false,
  },
  {
    id: 'tue-04', name: 'Leg Curls', sets: '4', reps: '10-12',
    videoUrl: 'https://www.youtube.com/watch?v=MAbThtU8Sis', completed: false,
  },
];

/** Wednesday — Arms / Core (rest day) */
export const EXERCISES_WED: Exercise[] = [
  {
    id: 'wed-01', name: 'Cable Bicep Curls', sets: '3', reps: '15',
    videoUrl: 'https://www.youtube.com/watch?v=Z8CE9QVpNtM', completed: false,
  },
  {
    id: 'wed-02', name: 'Tricep Pushdowns', sets: '3', reps: '15',
    videoUrl: 'https://www.youtube.com/watch?v=Z8CE9QVpNtM', completed: false,
  },
  {
    id: 'wed-03', name: 'Cable Crunches', sets: '3', reps: '15',
    videoUrl: '', completed: false,
  },
];

/** Thursday — Upper Heavy */
export const EXERCISES_THU: Exercise[] = [
  {
    id: 'thu-01', name: 'Incline Press', sets: '4', reps: '6-8',
    videoUrl: '', completed: false,
  },
  {
    id: 'thu-02', name: 'Pull-ups', sets: '4', reps: '6-8',
    videoUrl: '', completed: false,
  },
  {
    id: 'thu-03', name: 'Upright Row', sets: '4', reps: '6-8',
    videoUrl: '', completed: false,
  },
  {
    id: 'thu-04', name: 'Lateral Raise', sets: '4', reps: '6-8',
    videoUrl: '', completed: false,
  },
];

/** Friday — Lower Volume */
export const EXERCISES_FRI: Exercise[] = [
  {
    id: 'fri-01', name: 'Cable RDLs', sets: '3', reps: '15-20',
    videoUrl: '', completed: false,
  },
  {
    id: 'fri-02', name: 'Split Squats', sets: '3', reps: '15-20',
    videoUrl: '', completed: false,
  },
  {
    id: 'fri-03', name: 'Leg Extension', sets: '3', reps: '15-20',
    videoUrl: 'https://www.youtube.com/watch?v=MAbThtU8Sis', completed: false,
  },
  {
    id: 'fri-04', name: 'Leg Curls', sets: '3', reps: '15-20',
    videoUrl: 'https://www.youtube.com/watch?v=MAbThtU8Sis', completed: false,
  },
];

/** Saturday — Accessories / Meal Prep */
export const EXERCISES_SAT: Exercise[] = [
  {
    id: 'sat-01', name: 'Face Pulls', sets: '3', reps: '12-15',
    videoUrl: '', completed: false,
  },
  {
    id: 'sat-02', name: 'Pull-throughs', sets: '3', reps: '12-15',
    videoUrl: '', completed: false,
  },
  {
    id: 'sat-03', name: 'Calf Raises', sets: '3', reps: '12-15',
    videoUrl: '', completed: false,
  },
  {
    id: 'sat-04', name: 'Core Twists', sets: '3', reps: '12-15',
    videoUrl: '', completed: false,
  },
];

/** Sunday — Recovery */
export const EXERCISES_SUN: Exercise[] = [
  {
    id: 'sun-01', name: 'Light Cable Recovery', sets: '1', reps: 'Light',
    videoUrl: '', completed: false,
  },
  {
    id: 'sun-02', name: 'Deep Stretching', sets: '1', reps: '45 min',
    videoUrl: '', completed: false,
  },
];

// ─── Seed INSERTs (individual rows — compatible with all SQLite versions) ──────

const SEED_MON = `
  INSERT OR IGNORE INTO weekly_template
    (day_of_week, walking_task, hammer_task, is_rest_day, is_meal_prep_day)
  VALUES (1, 'Office Pad (10k-15k steps)',
             'Chest Press, Lat Pulldown, Seated Row, Butterfly (3 x 8-10)',
             0, 0);
`;

const SEED_TUE = `
  INSERT OR IGNORE INTO weekly_template
    (day_of_week, walking_task, hammer_task, is_rest_day, is_meal_prep_day)
  VALUES (2, 'Office Pad (10k-15k steps)',
             'Smith Squats, Reverse Lunges, Leg Ext, Leg Curls (4 x 10-12)',
             0, 0);
`;

const SEED_WED = `
  INSERT OR IGNORE INTO weekly_template
    (day_of_week, walking_task, hammer_task, is_rest_day, is_meal_prep_day)
  VALUES (3, 'Rest (No Walk)',
             'Cable Bicep Curls, Tricep Pushdowns, Cable Crunches (3 x 15)',
             1, 0);
`;

const SEED_THU = `
  INSERT OR IGNORE INTO weekly_template
    (day_of_week, walking_task, hammer_task, is_rest_day, is_meal_prep_day)
  VALUES (4, 'Office Pad (10k-15k steps)',
             'Incline Press, Pull-ups, Upright Row, Lateral Raise (4 x 6-8)',
             0, 0);
`;

const SEED_FRI = `
  INSERT OR IGNORE INTO weekly_template
    (day_of_week, walking_task, hammer_task, is_rest_day, is_meal_prep_day)
  VALUES (5, 'Office Pad (10k-15k steps)',
             'Cable RDLs, Split Squats, Leg Ext, Leg Curls (3 x 15-20)',
             0, 0);
`;

const SEED_SAT = `
  INSERT OR IGNORE INTO weekly_template
    (day_of_week, walking_task, hammer_task, is_rest_day, is_meal_prep_day)
  VALUES (6, 'Meal Prep Weekend (No Walk)',
             'Face Pulls, Pull-throughs, Calf Raises, Core Twists (3 x 12-15)',
             0, 1);
`;

const SEED_SUN = `
  INSERT OR IGNORE INTO weekly_template
    (day_of_week, walking_task, hammer_task, is_rest_day, is_meal_prep_day)
  VALUES (0, 'Buochs Marina Loop (6.99 km)',
             'Light Cable Recovery & 45min Deep Stretching',
             1, 0);
`;

// ─── Exercise JSON seed UPDATEs (migration v13–v19) ───────────────────────────
// Run AFTER the ALTER TABLE migrations so the column exists.
// Uses UPDATE with WHERE day_of_week so they are safe to rerun (no-op if data matches).
// These run as separate versioned migrations so they fire once on each device.

export const SEED_EXERCISES_MON = `
  UPDATE weekly_template
  SET exercises = '${JSON.stringify(EXERCISES_MON)}'
  WHERE day_of_week = 1 AND (exercises IS NULL OR exercises = '[]');
`;

export const SEED_EXERCISES_TUE = `
  UPDATE weekly_template
  SET exercises = '${JSON.stringify(EXERCISES_TUE)}'
  WHERE day_of_week = 2 AND (exercises IS NULL OR exercises = '[]');
`;

export const SEED_EXERCISES_WED = `
  UPDATE weekly_template
  SET exercises = '${JSON.stringify(EXERCISES_WED)}'
  WHERE day_of_week = 3 AND (exercises IS NULL OR exercises = '[]');
`;

export const SEED_EXERCISES_THU = `
  UPDATE weekly_template
  SET exercises = '${JSON.stringify(EXERCISES_THU)}'
  WHERE day_of_week = 4 AND (exercises IS NULL OR exercises = '[]');
`;

export const SEED_EXERCISES_FRI = `
  UPDATE weekly_template
  SET exercises = '${JSON.stringify(EXERCISES_FRI)}'
  WHERE day_of_week = 5 AND (exercises IS NULL OR exercises = '[]');
`;

export const SEED_EXERCISES_SAT = `
  UPDATE weekly_template
  SET exercises = '${JSON.stringify(EXERCISES_SAT)}'
  WHERE day_of_week = 6 AND (exercises IS NULL OR exercises = '[]');
`;

export const SEED_EXERCISES_SUN = `
  UPDATE weekly_template
  SET exercises = '${JSON.stringify(EXERCISES_SUN)}'
  WHERE day_of_week = 0 AND (exercises IS NULL OR exercises = '[]');
`;

// ─── Versioned Migration List ─────────────────────────────────────────────────

/**
 * The little the migration runner needs of a live DB handle to check a
 * precondition. Declared structurally so schema.ts stays free of
 * expo-sqlite imports; both the real SQLiteDatabase and the sql.js test
 * adapter satisfy it.
 */
export interface MigrationPreconditionDb {
  getFirstAsync<T>(sql: string): Promise<T | null>;
}

export interface Migration {
  version: number;
  sql: string;
  /**
   * Optional invariant this migration's SQL depends on, checked against the
   * live DB immediately before the SQL runs, inside the same transaction.
   * Throw with an explicit message naming the invariant; the runner lets it
   * propagate, so the migration and its schema_version row both roll back.
   *
   * Every caller that executes a migration's `sql` must run its
   * `precondition` first — runMigrations() does, and so does
   * restoreFromPayload() when it replays v37 for a pre-v37 backup.
   */
  precondition?: (db: MigrationPreconditionDb) => Promise<void>;
}

export const MIGRATIONS: Migration[] = [
  // v1–v3: table creation
  { version: 1,  sql: CREATE_APP_STATE_TABLE },
  { version: 2,  sql: CREATE_WEEKLY_TEMPLATE_TABLE },
  { version: 3,  sql: CREATE_DAILY_LOG_TABLE },
  // v4–v10: per-row template seeds
  { version: 4,  sql: SEED_MON },
  { version: 5,  sql: SEED_TUE },
  { version: 6,  sql: SEED_WED },
  { version: 7,  sql: SEED_THU },
  { version: 8,  sql: SEED_FRI },
  { version: 9,  sql: SEED_SAT },
  { version: 10, sql: SEED_SUN },
  // v11–v12: add exercises column
  { version: 11, sql: ADD_EXERCISES_TO_WEEKLY_TEMPLATE },
  { version: 12, sql: ADD_EXERCISES_TO_DAILY_LOG },
  // v13–v19: populate exercises JSON for each weekday
  { version: 13, sql: SEED_EXERCISES_MON },
  { version: 14, sql: SEED_EXERCISES_TUE },
  { version: 15, sql: SEED_EXERCISES_WED },
  { version: 16, sql: SEED_EXERCISES_THU },
  { version: 17, sql: SEED_EXERCISES_FRI },
  { version: 18, sql: SEED_EXERCISES_SAT },
  { version: 19, sql: SEED_EXERCISES_SUN },
  // v20–v21: add analytical columns
  { version: 20, sql: ADD_BODY_WEIGHT_TO_DAILY_LOG },
  { version: 21, sql: ADD_ADDITIONAL_WORKOUTS_TO_DAILY_LOG },
  // v22: Bio Force library initialization
  { version: 22, sql: CREATE_BIO_FORCE_LIBRARY_TABLE },
  // v23-v24: Recipe Library & Shopping List initialization
  { version: 23, sql: CREATE_RECIPE_LIBRARY_TABLE },
  { version: 24, sql: CREATE_SHOPPING_LIST_TABLE },
  // v25-v26: Meal Inventory and Weekly Meal Plan
  { version: 25, sql: CREATE_MEAL_INVENTORY_TABLE },
  { version: 26, sql: CREATE_WEEKLY_MEAL_PLAN_TABLE },
  // v27: Cooking Tasks queue
  { version: 27, sql: CREATE_COOKING_TASKS_TABLE },
  // v28: Correct recipe_library macro values to engine-computed per-ingredient data
  { version: 28, sql: `
  UPDATE recipe_library SET calories=512, protein=39, carbs=63, fat=11 WHERE id='r001';
  UPDATE recipe_library SET calories=576, protein=56, carbs=74, fat=7 WHERE id='r002';
  UPDATE recipe_library SET calories=486, protein=53, carbs=43, fat=11 WHERE id='r003';
  UPDATE recipe_library SET calories=563, protein=41, carbs=72, fat=12 WHERE id='r004';
  UPDATE recipe_library SET calories=472, protein=37, carbs=31, fat=22 WHERE id='r005';
  UPDATE recipe_library SET calories=320, protein=49, carbs=17, fat=6 WHERE id='r006';
  UPDATE recipe_library SET calories=483, protein=42, carbs=53, fat=12 WHERE id='r007';
  UPDATE recipe_library SET calories=600, protein=45, carbs=82, fat=10 WHERE id='r008';
  UPDATE recipe_library SET calories=413, protein=72, carbs=20, fat=5 WHERE id='r009';
  UPDATE recipe_library SET calories=472, protein=35, carbs=52, fat=14 WHERE id='r010';
  UPDATE recipe_library SET calories=497, protein=49, carbs=54, fat=10 WHERE id='r011';
  UPDATE recipe_library SET calories=306, protein=30, carbs=28, fat=8 WHERE id='r012';
  UPDATE recipe_library SET calories=400, protein=35, carbs=28, fat=16 WHERE id='r013';
  UPDATE recipe_library SET calories=587, protein=49, carbs=77, fat=9 WHERE id='r014';
  UPDATE recipe_library SET calories=577, protein=51, carbs=76, fat=8 WHERE id='r015';
  UPDATE recipe_library SET calories=473, protein=37, carbs=55, fat=12 WHERE id='r016';
  UPDATE recipe_library SET calories=567, protein=53, carbs=73, fat=7 WHERE id='r017';
  UPDATE recipe_library SET calories=360, protein=41, carbs=38, fat=5 WHERE id='r018';
  UPDATE recipe_library SET calories=589, protein=46, carbs=78, fat=11 WHERE id='r019';
  UPDATE recipe_library SET calories=371, protein=52, carbs=13, fat=13 WHERE id='r020';
  UPDATE recipe_library SET calories=574, protein=53, carbs=60, fat=13 WHERE id='r021';
  UPDATE recipe_library SET calories=455, protein=52, carbs=25, fat=17 WHERE id='r022';
  UPDATE recipe_library SET calories=343, protein=45, carbs=4, fat=16 WHERE id='r023';
  UPDATE recipe_library SET calories=272, protein=27, carbs=28, fat=6 WHERE id='r024';
  UPDATE recipe_library SET calories=409, protein=51, carbs=12, fat=17 WHERE id='r025';
  UPDATE recipe_library SET calories=416, protein=33, carbs=24, fat=21 WHERE id='r026';
  UPDATE recipe_library SET calories=719, protein=51, carbs=86, fat=19 WHERE id='r027';
  UPDATE recipe_library SET calories=457, protein=36, carbs=55, fat=10 WHERE id='r028';
  UPDATE recipe_library SET calories=681, protein=65, carbs=79, fat=12 WHERE id='r029';
  UPDATE recipe_library SET calories=532, protein=75, carbs=41, fat=7 WHERE id='r030';
  UPDATE recipe_library SET calories=418, protein=54, carbs=25, fat=11 WHERE id='r031';
  UPDATE recipe_library SET calories=473, protein=25, carbs=48, fat=20 WHERE id='r032';
  UPDATE recipe_library SET calories=365, protein=43, carbs=24, fat=11 WHERE id='r033';
  UPDATE recipe_library SET calories=339, protein=40, carbs=5, fat=18 WHERE id='r034';
  UPDATE recipe_library SET calories=421, protein=49, carbs=37, fat=9 WHERE id='r035';
  UPDATE recipe_library SET calories=489, protein=51, carbs=33, fat=17 WHERE id='r036';
  UPDATE recipe_library SET calories=568, protein=40, carbs=56, fat=21 WHERE id='r037';
  UPDATE recipe_library SET calories=660, protein=56, carbs=89, fat=9 WHERE id='r038';
  UPDATE recipe_library SET calories=338, protein=52, carbs=5, fat=12 WHERE id='r039';
  UPDATE recipe_library SET calories=374, protein=65, carbs=10, fat=8 WHERE id='r040';
  UPDATE recipe_library SET calories=466, protein=50, carbs=41, fat=12 WHERE id='r041';
  UPDATE recipe_library SET calories=620, protein=58, carbs=63, fat=15 WHERE id='r042';
  UPDATE recipe_library SET calories=481, protein=52, carbs=49, fat=9 WHERE id='r043';
  UPDATE recipe_library SET calories=538, protein=48, carbs=43, fat=19 WHERE id='r044';
  UPDATE recipe_library SET calories=726, protein=46, carbs=68, fat=30 WHERE id='r045';
  UPDATE recipe_library SET calories=339, protein=41, carbs=27, fat=7 WHERE id='r046';
  UPDATE recipe_library SET calories=564, protein=55, carbs=67, fat=8 WHERE id='r047';
  UPDATE recipe_library SET calories=419, protein=54, carbs=41, fat=4 WHERE id='r048';
  UPDATE recipe_library SET calories=436, protein=46, carbs=16, fat=21 WHERE id='r049';
  UPDATE recipe_library SET calories=627, protein=56, carbs=69, fat=14 WHERE id='r050';
  UPDATE recipe_library SET calories=609, protein=41, carbs=87, fat=11 WHERE id='r051';
  UPDATE recipe_library SET calories=726, protein=52, carbs=105, fat=11 WHERE id='r052';
  UPDATE recipe_library SET calories=675, protein=52, carbs=81, fat=16 WHERE id='r053';
  UPDATE recipe_library SET calories=304, protein=46, carbs=12, fat=8 WHERE id='r054';
  UPDATE recipe_library SET calories=294, protein=32, carbs=20, fat=9 WHERE id='r055';
  UPDATE recipe_library SET calories=466, protein=47, carbs=62, fat=4 WHERE id='r056';
  UPDATE recipe_library SET calories=395, protein=37, carbs=42, fat=9 WHERE id='r057';
  UPDATE recipe_library SET calories=383, protein=31, carbs=48, fat=8 WHERE id='r058';
  UPDATE recipe_library SET calories=395, protein=50, carbs=38, fat=5 WHERE id='r059';
  UPDATE recipe_library SET calories=379, protein=41, carbs=30, fat=11 WHERE id='r060';
  UPDATE recipe_library SET calories=592, protein=54, carbs=74, fat=9 WHERE id='r061';
  UPDATE recipe_library SET calories=541, protein=51, carbs=67, fat=8 WHERE id='r062';
  UPDATE recipe_library SET calories=247, protein=48, carbs=6, fat=3 WHERE id='r063';
  UPDATE recipe_library SET calories=284, protein=43, carbs=2, fat=11 WHERE id='r064';
  UPDATE recipe_library SET calories=500, protein=55, carbs=50, fat=9 WHERE id='r065';
  UPDATE recipe_library SET calories=392, protein=47, carbs=33, fat=8 WHERE id='r066';
  UPDATE recipe_library SET calories=312, protein=28, carbs=30, fat=9 WHERE id='r067';
  UPDATE recipe_library SET calories=279, protein=39, carbs=24, fat=3 WHERE id='r068';
  UPDATE recipe_library SET calories=456, protein=49, carbs=56, fat=4 WHERE id='r069';
  UPDATE recipe_library SET calories=280, protein=33, carbs=11, fat=12 WHERE id='r070';
  UPDATE recipe_library SET calories=603, protein=62, carbs=72, fat=7 WHERE id='r071';
  UPDATE recipe_library SET calories=578, protein=42, carbs=77, fat=11 WHERE id='r072';
  UPDATE recipe_library SET calories=364, protein=37, carbs=36, fat=8 WHERE id='r073';
  UPDATE recipe_library SET calories=349, protein=29, carbs=45, fat=6 WHERE id='r074';
  UPDATE recipe_library SET calories=472, protein=48, carbs=55, fat=7 WHERE id='r075';
  UPDATE recipe_library SET calories=311, protein=36, carbs=17, fat=11 WHERE id='r076';
  UPDATE recipe_library SET calories=579, protein=51, carbs=76, fat=8 WHERE id='r077';
  UPDATE recipe_library SET calories=316, protein=50, carbs=15, fat=6 WHERE id='r078';
  UPDATE recipe_library SET calories=132, protein=17, carbs=5, fat=5 WHERE id='r079';
  UPDATE recipe_library SET calories=223, protein=13, carbs=37, fat=3 WHERE id='r080';
  UPDATE recipe_library SET calories=126, protein=14, carbs=5, fat=6 WHERE id='r081';
  UPDATE recipe_library SET calories=117, protein=11, carbs=10, fat=4 WHERE id='r082';
  UPDATE recipe_library SET calories=203, protein=23, carbs=11, fat=7 WHERE id='r083';
  UPDATE recipe_library SET calories=86, protein=8, carbs=8, fat=2 WHERE id='r084';
  UPDATE recipe_library SET calories=173, protein=23, carbs=9, fat=5 WHERE id='r085';
  UPDATE recipe_library SET calories=144, protein=16, carbs=8, fat=5 WHERE id='r086';
  UPDATE recipe_library SET calories=191, protein=18, carbs=9, fat=10 WHERE id='r087';
  UPDATE recipe_library SET calories=96, protein=14, carbs=6, fat=2 WHERE id='r088';
  UPDATE recipe_library SET calories=131, protein=15, carbs=7, fat=5 WHERE id='r089';
  UPDATE recipe_library SET calories=67, protein=8, carbs=8, fat=0 WHERE id='r090';
  UPDATE recipe_library SET calories=110, protein=13, carbs=10, fat=2 WHERE id='r091';
  UPDATE recipe_library SET calories=107, protein=12, carbs=5, fat=5 WHERE id='r092';
  UPDATE recipe_library SET calories=158, protein=18, carbs=8, fat=6 WHERE id='r093';
  UPDATE recipe_library SET calories=71, protein=12, carbs=5, fat=0 WHERE id='r094';
  UPDATE recipe_library SET calories=78, protein=13, carbs=1, fat=2 WHERE id='r095';
  UPDATE recipe_library SET calories=104, protein=10, carbs=8, fat=4 WHERE id='r096';
  UPDATE recipe_library SET calories=170, protein=18, carbs=19, fat=2 WHERE id='r097';
  UPDATE recipe_library SET calories=251, protein=28, carbs=14, fat=9 WHERE id='r098';
  UPDATE recipe_library SET calories=112, protein=13, carbs=12, fat=1 WHERE id='r099';
  UPDATE recipe_library SET calories=134, protein=11, carbs=4, fat=8 WHERE id='r100';
` },
  // v29: Open Food Facts cache table (used by recipe import flow)
  { version: 29, sql: `
  CREATE TABLE IF NOT EXISTS off_cache (
    ingredient_name TEXT PRIMARY KEY NOT NULL,
    kcal REAL NOT NULL,
    protein REAL NOT NULL,
    carbs REAL NOT NULL,
    fat REAL NOT NULL,
    fetched_at TEXT NOT NULL
  );
` },
  // v30: Cook log — persistent record of every cook event (recipe_id, portions, date).
  // Populated by logCookedMeal() going forward. Enables cook-history analytics
  // (most-cooked recipes, inventory turnover) that cannot be derived from meal_inventory
  // alone (which only tracks current stock).
  { version: 30, sql: `
  CREATE TABLE IF NOT EXISTS cook_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    recipe_id TEXT NOT NULL,
    portions INTEGER NOT NULL,
    date TEXT NOT NULL
  );
` },
  // v31: Daily hydration tracking — water_ml stored as running daily total on daily_log.
  // Date-keyed (one row per YYYY-MM-DD calendar day, same as all other daily_log fields).
  // DEFAULT 0 so existing rows and new rows created by syncRollingSchedule have a baseline.
  { version: 31, sql: `ALTER TABLE daily_log ADD COLUMN water_ml INTEGER NOT NULL DEFAULT 0;` },
  // v32: Body measurements table — one logical entry per date (UNIQUE constraint on date)
  // so the upsert accessor (logBodyMeasurement) can update only provided fields.
  // All measurement columns are nullable so the user can log only the measurements they
  // took on a given day without leaving dummy zeros on the others.
  { version: 32, sql: `
  CREATE TABLE IF NOT EXISTS body_measurements (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    date      TEXT    NOT NULL UNIQUE,
    waist_cm  REAL,
    chest_cm  REAL,
    hips_cm   REAL,
    thigh_cm  REAL,
    arm_cm    REAL
  );
` },
  // v33: Workout set log — records actual sets performed for each exercise.
  // Additive "actuals" layer alongside the plan; does not touch exercises JSON,
  // rolling schedule, or the 21-day auto-progression engine. One row per logged set.
  // date is YYYY-MM-DD (local calendar via src/utils/dates.ts helpers).
  { version: 33, sql: `
  CREATE TABLE IF NOT EXISTS workout_set_log (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    date       TEXT    NOT NULL,
    exercise   TEXT    NOT NULL,
    set_index  INTEGER NOT NULL,
    reps       INTEGER NOT NULL,
    weight_kg  REAL    NOT NULL,
    created_at TEXT    NOT NULL
  );
` },
  // v34: Track which meal_inventory batch a weekly_meal_plan row's tick
  // debited, so unticking can credit back that exact batch instead of
  // guessing (#302). Nullable, no REFERENCES: a row ticked before this
  // migration has no recorded source batch (see toggleMealConsumed's
  // handling of the legacy-NULL case in database.ts), and the pointer must
  // also survive its source batch being deleted without a FK violation.
  { version: 34, sql: `ALTER TABLE weekly_meal_plan ADD COLUMN consumed_from_inventory_id INTEGER;` },
  // v35 (#303): weekly_meal_plan could accumulate duplicate rows for the
  // same (date, meal_type) slot — there was never a UNIQUE constraint (v26
  // DDL only; v34 only added a column), and assignMealToPlan's pre-fix
  // UPDATE branch never refunded or cleared a consumed slot's inventory
  // pointer, so a reassignment could leave both an orphaned pointer and,
  // via other code paths, a duplicate row.
  //
  // For each (date, meal_type) group with more than one row, survivor
  // selection (orchestrator rule) is: the consumed row (is_consumed = 1)
  // with the highest id if the group has any consumed row, otherwise the
  // highest id overall — never delete a row the user ticked as eaten while
  // keeping an unticked one. Every other row in the group is a loser; a
  // loser that was itself consumed with a recorded
  // consumed_from_inventory_id credits +1 back to that meal_inventory row
  // (count-based — two losers pointing at the same batch both credit)
  // before any row is deleted.
  //
  // Kill-safety relies entirely on runMigrations() (database.ts), not on
  // anything in this SQL: it runs this migration's whole SQL string AND its
  // schema_version bookkeeping row inside one withTransactionAsync (#314).
  // A kill/crash at any point during this migration rolls the whole thing
  // back — including a partially-applied credit UPDATE — so the next launch
  // re-runs it from scratch instead of resuming partway through.
  //
  // This migration's three statements are NOT individually idempotent: the
  // credit UPDATE is unconditional on "this loser is consumed and points at
  // a batch", not on "hasn't been credited yet", so executing it a second
  // time against already-credited, already-deduped data (e.g. by running
  // this SQL directly, outside runMigrations()'s transaction, the way
  // migrationAtomicity.test.ts's "v35 kill-safety" case does to simulate a
  // kill) would double-credit meal_inventory. Do not wrap this migration's
  // SQL in its own BEGIN/COMMIT to try to make it self-contained — nested
  // inside runMigrations()'s transaction, that would throw and brick
  // upgrades. The three steps are still ordered credit-then-delete-then-index
  // for readability (so the intended data flow is visible statement by
  // statement), and the index is CREATE ... IF NOT EXISTS purely so it
  // can't collide with itself if this SQL is ever re-executed directly
  // (as tests do) rather than through the version-gated runner.
  { version: 35, sql: `
  WITH survivors AS (
    SELECT g.date AS date, g.meal_type AS meal_type,
      COALESCE(
        (SELECT w2.id FROM weekly_meal_plan w2
         WHERE w2.date = g.date AND w2.meal_type = g.meal_type AND w2.is_consumed = 1
         ORDER BY w2.id DESC LIMIT 1),
        (SELECT w3.id FROM weekly_meal_plan w3
         WHERE w3.date = g.date AND w3.meal_type = g.meal_type
         ORDER BY w3.id DESC LIMIT 1)
      ) AS survivor_id
    FROM weekly_meal_plan g
    GROUP BY g.date, g.meal_type
  )
  UPDATE meal_inventory
  SET portions_available = portions_available + (
    SELECT COUNT(*)
    FROM weekly_meal_plan loser
    JOIN survivors s ON s.date = loser.date AND s.meal_type = loser.meal_type
    WHERE loser.consumed_from_inventory_id = meal_inventory.id
      AND loser.is_consumed = 1
      AND loser.id != s.survivor_id
  )
  WHERE EXISTS (
    SELECT 1
    FROM weekly_meal_plan loser
    JOIN survivors s ON s.date = loser.date AND s.meal_type = loser.meal_type
    WHERE loser.consumed_from_inventory_id = meal_inventory.id
      AND loser.is_consumed = 1
      AND loser.id != s.survivor_id
  );

  WITH survivors AS (
    SELECT g.date AS date, g.meal_type AS meal_type,
      COALESCE(
        (SELECT w2.id FROM weekly_meal_plan w2
         WHERE w2.date = g.date AND w2.meal_type = g.meal_type AND w2.is_consumed = 1
         ORDER BY w2.id DESC LIMIT 1),
        (SELECT w3.id FROM weekly_meal_plan w3
         WHERE w3.date = g.date AND w3.meal_type = g.meal_type
         ORDER BY w3.id DESC LIMIT 1)
      ) AS survivor_id
    FROM weekly_meal_plan g
    GROUP BY g.date, g.meal_type
  )
  DELETE FROM weekly_meal_plan
  WHERE id NOT IN (SELECT survivor_id FROM survivors);

  CREATE UNIQUE INDEX IF NOT EXISTS idx_weekly_meal_plan_date_meal_type ON weekly_meal_plan(date, meal_type);
` },
  // v36 (#331): three real full-table-scan gaps, found by checking every
  // WHERE clause against the 35 indexes that existed before this one (not
  // by re-litigating the original issue's list, which was stale — v35/#303
  // already added weekly_meal_plan's (date, meal_type) unique index).
  // workout_set_log in particular grows without bound (one row per logged
  // set, forever), so its scans only get worse over time:
  //   - getWorkoutSetsForDay: WHERE date = ?
  //   - getWorkoutHistory:    WHERE exercise = ? [AND date >= ?] ORDER BY date
  //   - logCookedMeal / toggleMealConsumed / the inventory upsert:
  //                           WHERE recipe_id = ? AND portions_available > 0
  // daily_log needs nothing — `date` is already its PRIMARY KEY.
  //
  // Deliberately cut, so as not to add indexes nothing queries by:
  //   - weekly_meal_plan(date) — redundant with v35's UNIQUE (date,
  //     meal_type), which already serves date-prefix scans.
  //   - cook_log(recipe_id) — no query in database.ts filters on it.
  //
  // Plain, non-unique indexes only: lane D's #317 will append v37 with a
  // UNIQUE(date, exercise, set_index) on workout_set_log, so this migration
  // doesn't pre-empt that constraint. All three CREATE INDEX statements are
  // IF NOT EXISTS, so re-running this SQL (directly, or via the
  // schema_version-gated runner) is a no-op.
  { version: 36, sql: `
  CREATE INDEX IF NOT EXISTS idx_workout_set_log_date ON workout_set_log(date);
  CREATE INDEX IF NOT EXISTS idx_workout_set_log_exercise_date ON workout_set_log(exercise, date);
  CREATE INDEX IF NOT EXISTS idx_meal_inventory_recipe ON meal_inventory(recipe_id);
` },
  // v37 (#317): workout_set_log.set_index was never a uniqueness key — it
  // was whatever the sole caller (DashboardScreen's handleLogSet, via
  // logWorkoutSet) computed client-side as `existingSets.length` at call
  // time. Deleting a middle set shortened that array, so the next logged
  // set recomputed a set_index a surviving row already had. logWorkoutSet
  // (database.ts) is fixed alongside this migration to assign set_index
  // atomically via INSERT…SELECT MAX(set_index)+1 instead of trusting a
  // caller-supplied value — but that fix does nothing for rows already on
  // disk. This migration renumbers every existing row densely (0, 1, 2, …)
  // per (date, exercise), ordered by (created_at, id), then adds a UNIQUE
  // index on (date, exercise, set_index) so the database itself rejects any
  // future collision, not just logWorkoutSet's new INSERT…SELECT. From then
  // on set_index is the display order (getWorkoutSetsForDay and the history
  // reads order by it).
  //
  // Idempotent: the renumber UPDATE recomputes new_index from (created_at,
  // id) order every time, and that order doesn't change between runs, so
  // re-running it against already-renumbered data assigns every row the
  // value it already has — a genuine no-op, not one that merely happens not
  // to throw. CREATE UNIQUE INDEX IF NOT EXISTS is idempotent on its own.
  //
  // Ordering constraint (orchestrator addition, #317): the renumber UPDATE
  // must only ever run while idx_workout_set_log_date_exercise_set_index
  // does NOT exist. Run row-by-row with the index already present, a table
  // with real gaps could have an intermediate row transiently collide with
  // another row's not-yet-updated value, even though the fully-applied
  // result never has a real duplicate. That is enforced by this migration's
  // `precondition` below, which fails with an explicit message naming the
  // invariant — rather than surfacing as a bare UNIQUE constraint error
  // from inside the migration transaction, which on a real device means
  // App.tsx's dead-end screen and no clue why. Two call sites run this SQL,
  // and both uphold the invariant structurally as well:
  //   - A fresh install or upgrade (runMigrations, database.ts): this
  //     migration's own SQL creates the index itself, AFTER the UPDATE, in
  //     the same string — no device has the index until this migration
  //     finishes.
  //   - Restore (restoreFromPayload, database.ts): DROPs the index before
  //     its restore loop (so a legacy backup's colliding/gapped
  //     workout_set_log rows can be inserted at all). For a backup from
  //     before v37 it then runs this migration's precondition and SQL,
  //     looked up in MIGRATIONS at runtime and never copied, after every
  //     table has been restored. A backup from v37 on uses
  //     RESTORE_SET_INDEX_SQL instead, which keeps collision-free set order.
  {
    version: 37,
    precondition: async (db) => {
      const existingIndex = await db.getFirstAsync<{ name: string }>(
        "SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_workout_set_log_date_exercise_set_index'"
      );
      if (existingIndex) {
        throw new Error(
          'Migration v37 precondition failed: idx_workout_set_log_date_exercise_set_index already exists. ' +
            "v37's renumber UPDATE must only run while that unique index does NOT exist, because a row-by-row " +
            'renumber over gapped data can transiently collide even though the finished result is unique. ' +
            'Drop the index before running v37 (restoreFromPayload does exactly that), or skip v37 if it has already been applied.'
        );
      }
    },
    sql: `
  WITH ranked AS (
    SELECT id, ROW_NUMBER() OVER (PARTITION BY date, exercise ORDER BY created_at ASC, id ASC) - 1 AS new_index
    FROM workout_set_log
  )
  UPDATE workout_set_log SET set_index = (SELECT new_index FROM ranked WHERE ranked.id = workout_set_log.id);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_workout_set_log_date_exercise_set_index ON workout_set_log(date, exercise, set_index);
` },
  { version: 38, sql: `
  ALTER TABLE recipe_library ADD COLUMN archived_at TEXT;
` },
  { version: 39, sql: 'ALTER TABLE workout_set_log ADD COLUMN set_type TEXT;' },
  { version: 40, sql: `
  CREATE TABLE IF NOT EXISTS food_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date TEXT NOT NULL,
    label TEXT,
    calories REAL NOT NULL,
    protein REAL NOT NULL DEFAULT 0,
    carbs REAL NOT NULL DEFAULT 0,
    fat REAL NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_food_log_date ON food_log(date);
` },
  { version: 41, sql: `
  CREATE TABLE IF NOT EXISTS food_product (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    barcode TEXT UNIQUE,
    name TEXT NOT NULL,
    kcal_100g REAL NOT NULL,
    protein_100g REAL NOT NULL,
    carbs_100g REAL NOT NULL,
    fat_100g REAL NOT NULL,
    package_g REAL,
    source TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  ALTER TABLE food_log ADD COLUMN grams REAL;
  ALTER TABLE food_log ADD COLUMN product_id INTEGER;
` },
  { version: 42, sql: `
  CREATE TABLE IF NOT EXISTS cooked_dish (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    cooked_on TEXT NOT NULL,
    cooked_weight_g REAL,
    done INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS cooked_dish_item (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    dish_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    grams REAL NOT NULL,
    kcal_100g REAL NOT NULL,
    protein_100g REAL NOT NULL,
    carbs_100g REAL NOT NULL,
    fat_100g REAL NOT NULL,
    product_id INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_cooked_dish_item_dish ON cooked_dish_item(dish_id);
  ALTER TABLE food_log ADD COLUMN cooked_dish_id INTEGER;
` },
  { version: 43, sql: `
  ALTER TABLE food_product ADD COLUMN unit TEXT NOT NULL DEFAULT 'g';
  ALTER TABLE food_log ADD COLUMN unit TEXT;
  ALTER TABLE cooked_dish_item ADD COLUMN unit TEXT NOT NULL DEFAULT 'g';
` },

  { version: 44, sql: 'ALTER TABLE recipe_library ADD COLUMN macros_source TEXT;' },
];

/**
 * Restore-only replacement for v35's dedupe. Not a migration: it runs only
 * inside restoreFromPayload's transaction, after the unique index is dropped.
 * Survivor per (date, meal_type): consumed row with a live inventory pointer,
 * else highest-id consumed row, else highest-id row. Only consumed losers with
 * a live pointer credit their batch.
 */
export const RESTORE_SLOT_DEDUPE_SQL = `
  CREATE TEMP TABLE restore_slot_survivors AS
  SELECT g.date AS date, g.meal_type AS meal_type,
    COALESCE(
      (SELECT w1.id FROM weekly_meal_plan w1
       WHERE w1.date = g.date AND w1.meal_type = g.meal_type AND w1.is_consumed = 1
         AND w1.consumed_from_inventory_id IN (SELECT id FROM meal_inventory)
       ORDER BY w1.id DESC LIMIT 1),
      (SELECT w2.id FROM weekly_meal_plan w2
       WHERE w2.date = g.date AND w2.meal_type = g.meal_type AND w2.is_consumed = 1
       ORDER BY w2.id DESC LIMIT 1),
      (SELECT w3.id FROM weekly_meal_plan w3
       WHERE w3.date = g.date AND w3.meal_type = g.meal_type
       ORDER BY w3.id DESC LIMIT 1)
    ) AS survivor_id
  FROM weekly_meal_plan g
  GROUP BY g.date, g.meal_type;

  UPDATE meal_inventory
  SET portions_available = portions_available + (
    SELECT COUNT(*)
    FROM weekly_meal_plan loser
    JOIN restore_slot_survivors s ON s.date = loser.date AND s.meal_type = loser.meal_type
    WHERE loser.consumed_from_inventory_id = meal_inventory.id
      AND loser.is_consumed = 1
      AND loser.id != s.survivor_id
  )
  WHERE EXISTS (
    SELECT 1
    FROM weekly_meal_plan loser
    JOIN restore_slot_survivors s ON s.date = loser.date AND s.meal_type = loser.meal_type
    WHERE loser.consumed_from_inventory_id = meal_inventory.id
      AND loser.is_consumed = 1
      AND loser.id != s.survivor_id
  );

  DELETE FROM weekly_meal_plan
  WHERE id NOT IN (SELECT survivor_id FROM restore_slot_survivors);

  DROP TABLE restore_slot_survivors;

  CREATE UNIQUE INDEX IF NOT EXISTS idx_weekly_meal_plan_date_meal_type ON weekly_meal_plan(date, meal_type);
`;

/**
 * Restore-only set_index repair for backups from v37 on (older backups get
 * v37 itself). Not a migration: it runs only inside restoreFromPayload's
 * transaction, after the unique index is dropped. A (date, exercise)
 * partition is renumbered densely from 0 only if two of its rows share a
 * set_index, ordered by set_index, created_at, id. Collision-free
 * partitions keep their set_index values, gaps included. The new indexes are
 * staged in a temp table so the ordering never reads values it has already
 * rewritten.
 */
export const RESTORE_SET_INDEX_SQL = `
  CREATE TEMP TABLE restore_set_index_new AS
  SELECT id, ROW_NUMBER() OVER (PARTITION BY date, exercise ORDER BY set_index ASC, created_at ASC, id ASC) - 1 AS new_index
  FROM workout_set_log w
  WHERE EXISTS (
    SELECT 1 FROM workout_set_log c
    WHERE c.date = w.date AND c.exercise = w.exercise
      AND EXISTS (
        SELECT 1 FROM workout_set_log d
        WHERE d.date = c.date AND d.exercise = c.exercise AND d.set_index = c.set_index AND d.id != c.id
      )
  );

  UPDATE workout_set_log
  SET set_index = (SELECT new_index FROM restore_set_index_new n WHERE n.id = workout_set_log.id)
  WHERE id IN (SELECT id FROM restore_set_index_new);

  DROP TABLE restore_set_index_new;

  CREATE UNIQUE INDEX IF NOT EXISTS idx_workout_set_log_date_exercise_set_index ON workout_set_log(date, exercise, set_index);
`;
