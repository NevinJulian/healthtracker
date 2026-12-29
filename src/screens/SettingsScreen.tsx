/**
 * SettingsScreen — Unit 3a: workout reminder toggle + time chooser.
 *
 * Structure is deliberately open for Unit 3b to add cooking-reminder
 * controls in the same card/section pattern below the workout section.
 *
 * Styling: Verdure tokens only; colours come from the theme.
 * No raw hex or magic numbers. Outline Ionicons only (no emoji in UI).
 * Screen adds no top padding — the nav header owns it.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  Switch,
  ScrollView,
  TouchableOpacity,
  Alert,
  TextInput,
  ActivityIndicator,
  AppState,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import {
  getWorkoutReminderEnabled,
  getWorkoutReminderTime,
  setWorkoutReminderEnabled,
  setWorkoutReminderTime,
  getCookWhenEmptyEnabled,
  setCookWhenEmptyEnabled,
  getWeeklyCookDayEnabled,
  setWeeklyCookDayEnabled,
  getWeeklyCookDay,
  setWeeklyCookDay,
  getWeeklyCookDayTime,
  setWeeklyCookDayTime,
  getMealReminderEnabled,
  getMealReminderTime,
  setMealReminderEnabled,
  setMealReminderTime,
  getBackupReminderEnabled,
  setBackupReminderEnabled,
  getBackupReminderDay,
  setBackupReminderDay,
  getBackupReminderTime,
  setBackupReminderTime,
  getWeeklyReviewEnabled,
  peekWeeklyReviewEnabled,
  setWeeklyReviewEnabled,
  getWeeklyReviewDay,
  setWeeklyReviewDay,
  getWeeklyReviewTime,
  setWeeklyReviewTime,
  getNutritionGoals,
  setNutritionGoalCalories,
  setNutritionGoalProtein,
  setNutritionGoals,
  getUserProfile,
  setProfileHeightCm,
  setProfileAge,
  clearProfileHeightCm,
  clearProfileAge,
  setProfileSex,
  setProfileActivityLevel,
  setProfileGoalType,
  getLatestBodyWeight,
  getHydrationGoal,
  setHydrationGoal,
  getGymTrackingMode,
  setGymTrackingMode,
  type GymTrackingMode,
  type MealType,
  type Sex,
  type ActivityLevel,
  type GoalType,
  type UserProfileData,
} from '../db/database';
import { suggestGoals } from '../nutrition/tdee';
import {
  ensurePermissions,
  reconcileScheduledNotifications,
  scheduleMealReminder,
  cancelMealReminder,
  scheduleBackupReminder,
  cancelBackupReminder,
  formatTimeString,
  parseTimeString,
} from '../services/notifications';
import {
  exportBackup,
  importBackup,
  shareFile,
  listAutoBackups,
  listSafetySnapshots,
  restoreBackupFromUri,
  type AutoBackupEntry,
  type RestoreOptions,
  type RestoreResult,
} from '../services/backup';
import { exportCsv } from '../services/csvExport';
import Card from '../components/Card';
import ScreenHeader from '../components/ScreenHeader';
import { Spacing, Typography, Radius } from '../theme/tokens';
import {
  makeStyles,
  useReloadThemePreference,
  useTheme,
  type ThemePreference,
} from '../theme/ThemeProvider';
import { CALORIE_GOAL_MAX, CALORIE_GOAL_MIN } from '../nutrition/goals';

// ─── Types ───────────────────────────────────────────────────────────────────

interface ReminderState {
  enabled: boolean;
  time: string;
  permissionDenied: boolean;
}

interface CookingReminderState {
  cookWhenEmptyEnabled: boolean;
  weeklyCookDayEnabled: boolean;
  weeklyCookDay: number;       // 0–6 (0 = Sunday)
  weeklyCookDayTime: string;   // "HH:MM"
  permissionDenied: boolean;
}

interface MealReminderRow {
  enabled: boolean;
  time: string;
}

interface MealReminderState {
  breakfast: MealReminderRow;
  lunch: MealReminderRow;
  dinner: MealReminderRow;
  permissionDenied: boolean;
}

const DEFAULT_MEAL_REMINDER_STATE: MealReminderState = {
  breakfast: { enabled: false, time: '08:00' },
  lunch:     { enabled: false, time: '12:30' },
  dinner:    { enabled: false, time: '18:30' },
  permissionDenied: false,
};

// ─── Backup reminder state (#293) ─────────────────────────────────────────────

interface BackupReminderState {
  enabled: boolean;
  day: number;    // 0–6 (0 = Sunday)
  time: string;   // "HH:MM"
  permissionDenied: boolean;
}

const DEFAULT_BACKUP_REMINDER_STATE: BackupReminderState = {
  enabled: false,
  day: 0,
  time: '18:00',
  permissionDenied: false,
};

// ─── Weekly review state ──────────────────────────────────────────────────────

const DEFAULT_WEEKLY_REVIEW_STATE: Omit<BackupReminderState, 'enabled'> = {
  day: 0,
  time: '19:00',
  permissionDenied: false,
};

// ─── Meal reminder config ─────────────────────────────────────────────────────

interface MealConfig {
  meal: MealType;
  label: string;
  icon: 'cafe-outline' | 'restaurant-outline' | 'moon-outline';
}

const MEAL_CONFIGS: MealConfig[] = [
  { meal: 'breakfast', label: 'Breakfast', icon: 'cafe-outline' },
  { meal: 'lunch',     label: 'Lunch',     icon: 'restaurant-outline' },
  { meal: 'dinner',    label: 'Dinner',    icon: 'moon-outline' },
];

// Clamp bounds for nutrition goal steppers
const CALORIES_STEP = 50;
const PROTEIN_MIN = 10;
const PROTEIN_MAX = 500;
const PROTEIN_STEP = 5;

// Clamp bounds for hydration goal stepper
const HYDRATION_MIN = 250;
const HYDRATION_MAX = 6000;
const HYDRATION_STEP = 250;

// Valid ranges for the profile height/age text fields (#323)
const PROFILE_HEIGHT_MIN = 50;
const PROFILE_HEIGHT_MAX = 250;
const PROFILE_AGE_MIN = 10;
const PROFILE_AGE_MAX = 120;

// Day labels for the weekday chip selector (index = JS weekday 0–6)
const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

// ─── Time stepper helpers ────────────────────────────────────────────────────

const MINUTE_STEP = 15; // steps: 00, 15, 30, 45

function stepHour(hour: number, delta: number): number {
  return ((hour + delta + 24) % 24);
}

function stepMinute(minute: number, delta: number): number {
  const steps = 60 / MINUTE_STEP;
  const currentStep = Math.round(minute / MINUTE_STEP) % steps;
  const newStep = ((currentStep + delta) % steps + steps) % steps;
  return newStep * MINUTE_STEP;
}

// ─── Debounced stepper writes ────────────────────────────────────────────────
//
// Steppers apply changes to local state immediately via a functional setState
// updater (so N rapid taps always compound on the true previous value, never
// a stale render-closure value). The DB write — and any notification
// reconcile/schedule call that depends on it — is debounced here so N rapid
// taps produce exactly one write, keyed on the piece of state that changed.
//
// `dirtyRef` is the thing that distinguishes a user edit from hydration:
// hydrating state from the DB (on mount/focus) changes the same state, but
// only a stepper's onPress handler ever sets `dirtyRef.current = true`, so
// hydration never schedules a write.
//
// `commit` is passed fresh (not memoized) on every render by callers, but it
// reads any other state it needs (e.g. whether the reminder is enabled) from
// `latestRef`, not from the render it closes over.

const STEPPER_DEBOUNCE_MS = 400;

function useDebouncedCommit<T>(
  value: T,
  dirtyRef: React.MutableRefObject<boolean>,
  commit: (value: T) => void | Promise<void>
): () => void {
  const valueRef = useRef(value);
  valueRef.current = value;
  const commitRef = useRef(commit);
  commitRef.current = commit;
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Fired from a timer/AppState callback, so a rejected write must be caught
  // here. `Promise.resolve` normalizes the `void | Promise<void>` return type.
  const runCommit = useCallback((committedValue: T) => {
    Promise.resolve(commitRef.current(committedValue)).catch(reportWriteFailure);
  }, []);

  // Flush a still-pending write immediately (used on unmount/blur/
  // backgrounding, and callable manually). Idempotent — safe to call more
  // than once.
  const flush = useCallback(() => {
    if (timerRef.current != null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (dirtyRef.current) {
      dirtyRef.current = false;
      runCommit(valueRef.current);
    }
  }, [dirtyRef, runCommit]);

  useEffect(() => {
    if (!dirtyRef.current) return undefined;
    if (timerRef.current != null) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      dirtyRef.current = false;
      runCommit(valueRef.current);
    }, STEPPER_DEBOUNCE_MS);
    return () => {
      if (timerRef.current != null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [value, dirtyRef, runCommit]);

  // Flush on unmount so a pending change is never silently dropped. Correct
  // regardless of cleanup ordering relative to the effect above: that effect
  // only ever clears the timer, never `dirtyRef`, so whichever cleanup runs
  // first, `flush` still sees a dirty value to commit exactly once.
  useEffect(() => {
    return () => {
      flush();
    };
  }, [flush]);

  return flush;
}

interface LatestSettings {
  reminder: ReminderState;
  cooking: CookingReminderState;
  mealReminders: MealReminderState;
  backupReminder: BackupReminderState;
  weeklyReview: BackupReminderState;
  profile: UserProfileData;
  latestWeight: number | null;
}

const INITIAL_REMINDER: ReminderState = {
  enabled: false,
  time: '08:00',
  permissionDenied: false,
};

const INITIAL_COOKING: CookingReminderState = {
  cookWhenEmptyEnabled: false,
  weeklyCookDayEnabled: false,
  weeklyCookDay: 0,
  weeklyCookDayTime: '10:00',
  permissionDenied: false,
};

const INITIAL_PROFILE: UserProfileData = {
  heightCm: null,
  age: null,
  sex: null,
  activityLevel: null,
  goalType: null,
};

// The setter updates `latestRef` synchronously, before React re-renders, so an
// async handler reading the ref after an await sees every earlier update.
function useLatestState<K extends keyof LatestSettings>(
  latestRef: React.MutableRefObject<LatestSettings>,
  key: K,
): [LatestSettings[K], (update: React.SetStateAction<LatestSettings[K]>) => void] {
  type T = LatestSettings[K];
  const [value, setValue] = useState<T>(latestRef.current[key]);
  const set = useCallback(
    (update: React.SetStateAction<T>) => {
      const next = update instanceof Function ? update(latestRef.current[key]) : update;
      latestRef.current = { ...latestRef.current, [key]: next };
      setValue(next);
    },
    [latestRef, key],
  );
  return [value, set];
}

// ─── Sub-components ──────────────────────────────────────────────────────────

interface StepperProps {
  value: string;
  label: string;
  onDecrement: () => void;
  onIncrement: () => void;
}

function TimeStepper({ value, label, onDecrement, onIncrement }: StepperProps) {
  const { colors } = useTheme();
  const stepperStyles = useStepperStyles();
  return (
    <View style={stepperStyles.container}>
      <Text style={stepperStyles.label}>{label}</Text>
      <View style={stepperStyles.row}>
        <TouchableOpacity
          style={stepperStyles.btn}
          onPress={onDecrement}
          accessibilityLabel={`Decrease ${label}`}
          accessibilityRole="button"
          activeOpacity={0.7}
        >
          <Ionicons name="remove-outline" size={18} color={colors.sageDeep} />
        </TouchableOpacity>
        <Text style={stepperStyles.value}>{value}</Text>
        <TouchableOpacity
          style={stepperStyles.btn}
          onPress={onIncrement}
          accessibilityLabel={`Increase ${label}`}
          accessibilityRole="button"
          activeOpacity={0.7}
        >
          <Ionicons name="add-outline" size={18} color={colors.sageDeep} />
        </TouchableOpacity>
      </View>
    </View>
  );
}

const useStepperStyles = makeStyles((colors) => ({
  container: {
    alignItems: 'center',
    flex: 1,
  },
  label: {
    fontFamily: Typography.label,
    fontSize: Typography.sizes.xs,
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    marginBottom: Spacing.xs,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  btn: {
    width: 36,
    height: 36,
    borderRadius: Radius.sm,
    backgroundColor: colors.sageTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  value: {
    fontFamily: Typography.display,
    fontSize: Typography.sizes.xl,
    color: colors.textPrimary,
    minWidth: 36,
    textAlign: 'center',
  },
}));

// ─── Main screen ─────────────────────────────────────────────────────────────

function reportWriteFailure(error: unknown) {
  console.error('[SettingsScreen] failed to save setting:', error);
  Alert.alert('Error', 'Failed to save your setting. Please try again.');
}

async function scheduleAfterSave(schedule: () => Promise<void>, action = 'scheduled') {
  try {
    await schedule();
  } catch (error) {
    console.error(`[SettingsScreen] reminder not ${action}:`, error);
    Alert.alert(
      `Reminder not ${action}`,
      `Your setting was saved, but the reminder could not be ${action}.`
    );
  }
}

interface WriteGuard {
  seqRef: React.MutableRefObject<number>;
  pendingRef: React.MutableRefObject<number>;
}

// Leaves the field alone if it was edited while the write was pending.
function revertProfileField(
  setText: React.Dispatch<React.SetStateAction<string>>,
  submitted: string,
  stored: number | null,
) {
  setText((current) => (current === submitted ? String(stored ?? '') : current));
}

function useWriteGuard(): WriteGuard {
  const seqRef = useRef(0);
  const pendingRef = useRef(0);
  return { seqRef, pendingRef };
}

function editedSince(guard: WriteGuard, seqAtStart: number): boolean {
  return guard.seqRef.current !== seqAtStart || guard.pendingRef.current > 0;
}

const GYM_TRACKING_OPTIONS: { mode: GymTrackingMode; label: string }[] = [
  { mode: 'full', label: 'Full' },
  { mode: 'attendance', label: 'Attendance only' },
];

function useGymTrackingChoice() {
  const [mode, setMode] = useState<GymTrackingMode>('full');
  const editSeqRef = useRef(0);

  useFocusEffect(
    useCallback(() => {
      const seqAtStart = editSeqRef.current;
      getGymTrackingMode()
        .then((stored) => {
          if (editSeqRef.current === seqAtStart) setMode(stored);
        })
        .catch((error) => console.error('[SettingsScreen] failed to load gym tracking mode:', error));
    }, [])
  );

  const select = async (next: GymTrackingMode) => {
    const previous = mode;
    if (next === previous) return;
    editSeqRef.current += 1;
    setMode(next);
    try {
      await setGymTrackingMode(next);
    } catch (error) {
      setMode(previous);
      reportWriteFailure(error);
    }
  };

  return { mode, select };
}

function GymTrackingCard({
  mode,
  select,
}: {
  mode: GymTrackingMode;
  select: (next: GymTrackingMode) => void;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <Card style={styles.card}>
      <View style={styles.sectionLabelRow}>
        <Ionicons name="barbell-outline" size={16} color={colors.sageDeep} />
        <Text style={styles.sectionLabel}>Gym tracking</Text>
      </View>
      <Text style={styles.toggleSubtitle}>
        Attendance only hides exercises, sets and lifting stats. Nothing is deleted.
      </Text>
      <View style={[styles.weekdayRow, styles.gymTrackingRow]}>
        {GYM_TRACKING_OPTIONS.map(({ mode: option, label }) => {
          const selected = mode === option;
          return (
            <TouchableOpacity
              key={option}
              style={[styles.weekdayChip, selected && styles.weekdayChipReviewSelected]}
              onPress={() => select(option)}
              accessibilityLabel={label}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              activeOpacity={0.7}
            >
              <Text style={[styles.weekdayChipLabel, selected && styles.weekdayChipLabelReviewSelected]}>
                {label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </Card>
  );
}

const APPEARANCE_OPTIONS: { preference: ThemePreference; label: string }[] = [
  { preference: 'system', label: 'System' },
  { preference: 'light', label: 'Light' },
  { preference: 'dark', label: 'Dark' },
];

function AppearanceCard({ disabled }: { disabled: boolean }) {
  const { colors, preference, setPreference } = useTheme();
  const styles = useStyles();

  const select = (next: ThemePreference) => {
    setPreference(next).catch((error) => {
      console.error('[SettingsScreen] failed to save appearance:', error);
      Alert.alert("Couldn't save appearance", 'It applies until you close the app.');
    });
  };

  return (
    <Card style={styles.card}>
      <View style={styles.sectionLabelRow}>
        <Ionicons name="contrast-outline" size={16} color={colors.sageDeep} />
        <Text style={styles.sectionLabel}>Appearance</Text>
      </View>
      <View style={[styles.weekdayRow, styles.appearanceRow]}>
        {APPEARANCE_OPTIONS.map(({ preference: option, label }) => {
          const selected = preference === option;
          return (
            <TouchableOpacity
              key={option}
              style={[
                styles.weekdayChip,
                selected && styles.weekdayChipReviewSelected,
                disabled && styles.backupRowDisabled,
              ]}
              onPress={() => select(option)}
              disabled={disabled}
              accessibilityLabel={`${label} appearance`}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              activeOpacity={0.7}
            >
              <Text style={[styles.weekdayChipLabel, selected && styles.weekdayChipLabelReviewSelected]}>
                {label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </Card>
  );
}

const MAX_SKIPPED_TABLES_SHOWN = 5;
const MAX_SKIPPED_COLUMNS_SHOWN = 5;
const MAX_SKIPPED_NAME_LENGTH = 40;

const BYTES_PER_KB = 1024;
const BYTES_PER_MB = BYTES_PER_KB * 1024;

function formatBackupTitle(date: Date): string {
  const day = date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  const time = date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return `${day}, ${time}`;
}

function formatBackupSize(bytes: number): string {
  if (bytes < BYTES_PER_KB) return `${bytes} B`;
  if (bytes < BYTES_PER_MB) return `${(bytes / BYTES_PER_KB).toFixed(1)} KB`;
  return `${(bytes / BYTES_PER_MB).toFixed(1)} MB`;
}

/** A list of backup files on this device; `entries` is null until the first load settles. */
function useBackupList(list: () => Promise<AutoBackupEntry[]>, label: string) {
  const [entries, setEntries] = useState<AutoBackupEntry[] | null>(null);
  const [failed, setFailed] = useState(false);
  const loadSeq = useRef(0);

  const reload = useCallback(async () => {
    const seq = ++loadSeq.current;
    try {
      const next = await list();
      if (seq !== loadSeq.current) return;
      setEntries(next);
      setFailed(false);
    } catch (err) {
      console.warn(`[Settings] Could not list ${label}:`, err);
      if (seq !== loadSeq.current) return;
      setFailed(true);
    }
  }, [list, label]);

  return { entries, failed, reload };
}

function truncateName(name: string): string {
  const points = Array.from(name);
  return points.length > MAX_SKIPPED_NAME_LENGTH
    ? `${points.slice(0, MAX_SKIPPED_NAME_LENGTH).join('')}…`
    : name;
}

function formatSkippedColumns(columns: string[]): string {
  const shown = columns.slice(0, MAX_SKIPPED_COLUMNS_SHOWN).map(truncateName).join(', ');
  const extra = columns.length - MAX_SKIPPED_COLUMNS_SHOWN;
  return extra > 0 ? `${shown} and ${extra} more` : shown;
}

function formatSkippedSummary(
  skipped: { table: string; columns: string[]; rows: number }[] | undefined
): string {
  if (!skipped?.length) return '';
  const parts = skipped.slice(0, MAX_SKIPPED_TABLES_SHOWN).map(({ table, columns, rows }) => {
    const name = truncateName(table);
    const detail = [
      formatSkippedColumns(columns),
      rows > 0 ? `${rows} row${rows === 1 ? '' : 's'}` : '',
    ].filter(Boolean);
    return detail.length ? `${name} (${detail.join('; ')})` : name;
  });
  const extra = skipped.length - MAX_SKIPPED_TABLES_SHOWN;
  const more = extra > 0 ? ` and ${extra} more` : '';
  return `

Skipped data this app version doesn't recognise: ${parts.join(', ')}${more}`;
}

export default function SettingsScreen() {
  const { colors } = useTheme();
  const styles = useStyles();
  const gymTracking = useGymTrackingChoice();
  const reloadThemePreference = useReloadThemePreference();
  const latestRef = useRef<LatestSettings>({
    reminder: INITIAL_REMINDER,
    cooking: INITIAL_COOKING,
    mealReminders: DEFAULT_MEAL_REMINDER_STATE,
    backupReminder: DEFAULT_BACKUP_REMINDER_STATE,
    weeklyReview: { enabled: peekWeeklyReviewEnabled(), ...DEFAULT_WEEKLY_REVIEW_STATE },
    profile: INITIAL_PROFILE,
    latestWeight: null,
  });

  const [reminder, setReminder] = useLatestState(latestRef, 'reminder');

  const [cooking, setCooking] = useLatestState(latestRef, 'cooking');

  // Meal-time reminders (#287)
  const [mealReminders, setMealReminders] = useLatestState(latestRef, 'mealReminders');

  // Backup reminder (#293)
  const [backupReminder, setBackupReminder] = useLatestState(latestRef, 'backupReminder');

  const [weeklyReview, setWeeklyReview] = useLatestState(latestRef, 'weeklyReview');

  // Backup state
  const [backupBusy, setBackupBusy] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const {
    entries: autoBackups,
    failed: autoBackupsFailed,
    reload: loadAutoBackups,
  } = useBackupList(listAutoBackups, 'automatic backups');
  const {
    entries: safetySnapshots,
    failed: safetySnapshotsFailed,
    reload: loadSafetySnapshots,
  } = useBackupList(listSafetySnapshots, 'safety snapshots');

  const loadBackupLists = useCallback(() => {
    loadAutoBackups();
    loadSafetySnapshots();
  }, [loadAutoBackups, loadSafetySnapshots]);

  useFocusEffect(loadBackupLists);

  // Nutrition goals — seeded from NUTRITION_GOALS defaults until DB is loaded
  const [goalCalories, setGoalCalories] = useState(1800);
  const [goalProtein, setGoalProtein] = useState(150);

  // Hydration goal (#283)
  const [hydrationGoalMl, setHydrationGoalMl] = useState(2000);

  // User profile state (#281)
  const [profile, setProfile] = useLatestState(latestRef, 'profile');
  // Editable text fields for the profile (strings so TextInput is controlled)
  const [profileHeightStr, setProfileHeightStr] = useState('');
  const [profileAgeStr, setProfileAgeStr] = useState('');
  // Inline validation errors for the height/age fields (#323). Separate from
  // `profile` (the persisted values) — an invalid, unsaved edit never
  // touches what's actually saved.
  const [profileHeightError, setProfileHeightError] = useState<string | null>(null);
  const [profileAgeError, setProfileAgeError] = useState<string | null>(null);
  // Mirrors "this field currently has an unsaved invalid edit" for the
  // hydration effect below. That effect's callback is captured once (empty
  // deps on the useFocusEffect useCallback, same as the dirty refs further
  // down) so it can't read fresh state directly — only a ref's `.current`.
  const profileHeightInvalidRef = useRef(false);
  const profileAgeInvalidRef = useRef(false);
  const heightWriteSeqRef = useRef(0);
  const heightPendingWritesRef = useRef(0);
  const ageWriteSeqRef = useRef(0);
  const agePendingWritesRef = useRef(0);
  const sexGuard = useWriteGuard();
  const activityGuard = useWriteGuard();
  const goalGuard = useWriteGuard();
  const workoutEnabledGuard = useWriteGuard();
  const cookWhenEmptyGuard = useWriteGuard();
  const weeklyCookDayEnabledGuard = useWriteGuard();
  const weeklyCookDayGuard = useWriteGuard();
  const mealEnabledGuards: Record<MealType, WriteGuard> = {
    breakfast: useWriteGuard(),
    lunch: useWriteGuard(),
    dinner: useWriteGuard(),
  };
  const backupEnabledGuard = useWriteGuard();
  const backupDayGuard = useWriteGuard();
  const reviewEnabledGuard = useWriteGuard();
  const reviewDayGuard = useWriteGuard();
  const workoutEditGuard = useWriteGuard();
  const cookDayEditGuard = useWriteGuard();
  const breakfastEditGuard = useWriteGuard();
  const lunchEditGuard = useWriteGuard();
  const dinnerEditGuard = useWriteGuard();
  const backupEditGuard = useWriteGuard();
  const reviewEditGuard = useWriteGuard();
  const caloriesEditGuard = useWriteGuard();
  const proteinEditGuard = useWriteGuard();
  const hydrationEditGuard = useWriteGuard();
  const [, setLatestWeight] = useLatestState(latestRef, 'latestWeight');
  const [recalcBusy, setRecalcBusy] = useState(false);

  // ── Stepper debounce: dirty refs (#313) ────────────────────────────────
  // Flipped to true only by a stepper's onPress handler — never by
  // hydration — so a DB write is only ever scheduled for a real user edit.
  const workoutTimeDirtyRef = useRef(false);
  const cookDayTimeDirtyRef = useRef(false);
  const breakfastTimeDirtyRef = useRef(false);
  const lunchTimeDirtyRef = useRef(false);
  const dinnerTimeDirtyRef = useRef(false);
  const caloriesDirtyRef = useRef(false);
  const proteinDirtyRef = useRef(false);
  const hydrationDirtyRef = useRef(false);
  const backupTimeDirtyRef = useRef(false);
  const reviewTimeDirtyRef = useRef(false);

  const mealEditGuards: Record<MealType, WriteGuard> = {
    breakfast: breakfastEditGuard,
    lunch: lunchEditGuard,
    dinner: dinnerEditGuard,
  };

  const mealTimeDirtyRefs: Record<MealType, React.MutableRefObject<boolean>> = {
    breakfast: breakfastTimeDirtyRef,
    lunch: lunchTimeDirtyRef,
    dinner: dinnerTimeDirtyRef,
  };

  // ── Stepper debounce: debounced commits (#313) ─────────────────────────
  const flushWorkoutTime = useDebouncedCommit(reminder.time, workoutTimeDirtyRef, async (time) => {
    await setWorkoutReminderTime(time);
    if (latestRef.current.reminder.enabled) {
      await scheduleAfterSave(reconcileScheduledNotifications);
    }
  });

  const flushCookDayTime = useDebouncedCommit(cooking.weeklyCookDayTime, cookDayTimeDirtyRef, async (time) => {
    await setWeeklyCookDayTime(time);
    if (latestRef.current.cooking.weeklyCookDayEnabled) {
      await scheduleAfterSave(reconcileScheduledNotifications);
    }
  });

  const flushBreakfastTime = useDebouncedCommit(mealReminders.breakfast.time, breakfastTimeDirtyRef, async (time) => {
    await setMealReminderTime('breakfast', time);
    if (latestRef.current.mealReminders.breakfast.enabled) {
      const { hour, minute } = parseTimeString(time);
      await scheduleAfterSave(() => scheduleMealReminder('breakfast', hour, minute));
    }
  });

  const flushLunchTime = useDebouncedCommit(mealReminders.lunch.time, lunchTimeDirtyRef, async (time) => {
    await setMealReminderTime('lunch', time);
    if (latestRef.current.mealReminders.lunch.enabled) {
      const { hour, minute } = parseTimeString(time);
      await scheduleAfterSave(() => scheduleMealReminder('lunch', hour, minute));
    }
  });

  const flushDinnerTime = useDebouncedCommit(mealReminders.dinner.time, dinnerTimeDirtyRef, async (time) => {
    await setMealReminderTime('dinner', time);
    if (latestRef.current.mealReminders.dinner.enabled) {
      const { hour, minute } = parseTimeString(time);
      await scheduleAfterSave(() => scheduleMealReminder('dinner', hour, minute));
    }
  });

  const flushCalories = useDebouncedCommit(goalCalories, caloriesDirtyRef, async (value) => {
    await setNutritionGoalCalories(value);
  });

  const flushProtein = useDebouncedCommit(goalProtein, proteinDirtyRef, async (value) => {
    await setNutritionGoalProtein(value);
  });

  const flushHydration = useDebouncedCommit(hydrationGoalMl, hydrationDirtyRef, async (value) => {
    await setHydrationGoal(value);
  });

  const flushBackupTime = useDebouncedCommit(backupReminder.time, backupTimeDirtyRef, async (time) => {
    await setBackupReminderTime(time);
    const { enabled, day } = latestRef.current.backupReminder;
    if (enabled) {
      await scheduleAfterSave(() => scheduleBackupReminder(day, time));
    }
  });

  const flushReviewTime = useDebouncedCommit(weeklyReview.time, reviewTimeDirtyRef, async (time) => {
    await setWeeklyReviewTime(time);
    if (latestRef.current.weeklyReview.enabled) {
      await scheduleAfterSave(reconcileScheduledNotifications);
    }
  });

  // ── Stepper debounce: flush on backgrounding (#313) ────────────────────
  // Android can tear down the RN instance as soon as the app is backgrounded
  // — a pending setTimeout never gets to fire. Flush every debounced write
  // as soon as the app stops being active, not just on blur/unmount. Each
  // flush is dirty-ref gated (see useDebouncedCommit), so this can never
  // double-write alongside the useFocusEffect blur/unmount flushes below.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'background' || nextState === 'inactive') {
        flushWorkoutTime();
        flushCookDayTime();
        flushBreakfastTime();
        flushLunchTime();
        flushDinnerTime();
        flushCalories();
        flushProtein();
        flushHydration();
        flushBackupTime();
        flushReviewTime();
      }
    });
    return () => {
      subscription.remove();
    };
  }, [
    flushWorkoutTime,
    flushCookDayTime,
    flushBreakfastTime,
    flushLunchTime,
    flushDinnerTime,
    flushCalories,
    flushProtein,
    flushHydration,
    flushBackupTime,
    flushReviewTime,
  ]);

  // Load persisted settings on focus (same pattern as other screens using useFocusEffect)
  useFocusEffect(
    useCallback(() => {
      let active = true;
      const heightSeqAtStart = heightWriteSeqRef.current;
      const ageSeqAtStart = ageWriteSeqRef.current;
      const sexSeqAtStart = sexGuard.seqRef.current;
      const activitySeqAtStart = activityGuard.seqRef.current;
      const goalSeqAtStart = goalGuard.seqRef.current;
      const workoutEnabledSeqAtStart = workoutEnabledGuard.seqRef.current;
      const cookWhenEmptySeqAtStart = cookWhenEmptyGuard.seqRef.current;
      const weeklyCookDayEnabledSeqAtStart = weeklyCookDayEnabledGuard.seqRef.current;
      const weeklyCookDaySeqAtStart = weeklyCookDayGuard.seqRef.current;
      const mealEnabledSeqAtStart: Record<MealType, number> = {
        breakfast: mealEnabledGuards.breakfast.seqRef.current,
        lunch: mealEnabledGuards.lunch.seqRef.current,
        dinner: mealEnabledGuards.dinner.seqRef.current,
      };
      const backupEnabledSeqAtStart = backupEnabledGuard.seqRef.current;
      const backupDaySeqAtStart = backupDayGuard.seqRef.current;
      const reviewEnabledSeqAtStart = reviewEnabledGuard.seqRef.current;
      const reviewDaySeqAtStart = reviewDayGuard.seqRef.current;
      const workoutEditSeqAtStart = workoutEditGuard.seqRef.current;
      const cookDayEditSeqAtStart = cookDayEditGuard.seqRef.current;
      const breakfastEditSeqAtStart = breakfastEditGuard.seqRef.current;
      const lunchEditSeqAtStart = lunchEditGuard.seqRef.current;
      const dinnerEditSeqAtStart = dinnerEditGuard.seqRef.current;
      const backupEditSeqAtStart = backupEditGuard.seqRef.current;
      const reviewEditSeqAtStart = reviewEditGuard.seqRef.current;
      const caloriesEditSeqAtStart = caloriesEditGuard.seqRef.current;
      const proteinEditSeqAtStart = proteinEditGuard.seqRef.current;
      const hydrationEditSeqAtStart = hydrationEditGuard.seqRef.current;
      (async () => {
        const [
          workoutEnabled,
          workoutTime,
          cookWhenEmptyEnabled,
          weeklyCookDayEnabled,
          weeklyCookDay,
          weeklyCookDayTime,
          nutritionGoals,
          userProfile,
          weight,
          hydrationGoal,
          breakfastEnabled,
          breakfastTime,
          lunchEnabled,
          lunchTime,
          dinnerEnabled,
          dinnerTime,
          backupEnabled,
          backupDay,
          backupTime,
          reviewEnabled,
          reviewDay,
          reviewTime,
        ] = await Promise.all([
          getWorkoutReminderEnabled(),
          getWorkoutReminderTime(),
          getCookWhenEmptyEnabled(),
          getWeeklyCookDayEnabled(),
          getWeeklyCookDay(),
          getWeeklyCookDayTime(),
          getNutritionGoals(),
          getUserProfile(),
          getLatestBodyWeight(),
          getHydrationGoal(),
          getMealReminderEnabled('breakfast'),
          getMealReminderTime('breakfast'),
          getMealReminderEnabled('lunch'),
          getMealReminderTime('lunch'),
          getMealReminderEnabled('dinner'),
          getMealReminderTime('dinner'),
          getBackupReminderEnabled(),
          getBackupReminderDay(),
          getBackupReminderTime(),
          getWeeklyReviewEnabled(),
          getWeeklyReviewDay(),
          getWeeklyReviewTime(),
        ]);
        if (active) {
          const workoutTimeKept =
            workoutTimeDirtyRef.current ||
            editedSince(workoutEditGuard, workoutEditSeqAtStart);
          const cookDayTimeKept =
            cookDayTimeDirtyRef.current ||
            editedSince(cookDayEditGuard, cookDayEditSeqAtStart);
          const breakfastTimeKept =
            breakfastTimeDirtyRef.current ||
            editedSince(breakfastEditGuard, breakfastEditSeqAtStart);
          const lunchTimeKept =
            lunchTimeDirtyRef.current ||
            editedSince(lunchEditGuard, lunchEditSeqAtStart);
          const dinnerTimeKept =
            dinnerTimeDirtyRef.current ||
            editedSince(dinnerEditGuard, dinnerEditSeqAtStart);
          const backupTimeKept =
            backupTimeDirtyRef.current ||
            editedSince(backupEditGuard, backupEditSeqAtStart);
          const reviewTimeKept =
            reviewTimeDirtyRef.current ||
            editedSince(reviewEditGuard, reviewEditSeqAtStart);
          setReminder((prev) => ({
            ...prev,
            enabled: editedSince(workoutEnabledGuard, workoutEnabledSeqAtStart) ? prev.enabled : workoutEnabled,
            time: workoutTimeKept ? prev.time : workoutTime,
            permissionDenied: false,
          }));
          setCooking((prev) => ({
            ...prev,
            cookWhenEmptyEnabled: editedSince(cookWhenEmptyGuard, cookWhenEmptySeqAtStart)
              ? prev.cookWhenEmptyEnabled
              : cookWhenEmptyEnabled,
            weeklyCookDayEnabled: editedSince(weeklyCookDayEnabledGuard, weeklyCookDayEnabledSeqAtStart)
              ? prev.weeklyCookDayEnabled
              : weeklyCookDayEnabled,
            weeklyCookDay: editedSince(weeklyCookDayGuard, weeklyCookDaySeqAtStart)
              ? prev.weeklyCookDay
              : weeklyCookDay,
            weeklyCookDayTime: cookDayTimeKept ? prev.weeklyCookDayTime : weeklyCookDayTime,
            permissionDenied: false,
          }));
          setMealReminders((prev) => ({
            ...prev,
            breakfast: {
              enabled: editedSince(mealEnabledGuards.breakfast, mealEnabledSeqAtStart.breakfast)
                ? prev.breakfast.enabled
                : breakfastEnabled,
              time: breakfastTimeKept ? prev.breakfast.time : breakfastTime,
            },
            lunch: {
              enabled: editedSince(mealEnabledGuards.lunch, mealEnabledSeqAtStart.lunch)
                ? prev.lunch.enabled
                : lunchEnabled,
              time: lunchTimeKept ? prev.lunch.time : lunchTime,
            },
            dinner: {
              enabled: editedSince(mealEnabledGuards.dinner, mealEnabledSeqAtStart.dinner)
                ? prev.dinner.enabled
                : dinnerEnabled,
              time: dinnerTimeKept ? prev.dinner.time : dinnerTime,
            },
            permissionDenied: false,
          }));
          setBackupReminder((prev) => ({
            ...prev,
            enabled: editedSince(backupEnabledGuard, backupEnabledSeqAtStart) ? prev.enabled : backupEnabled,
            day: editedSince(backupDayGuard, backupDaySeqAtStart) ? prev.day : backupDay,
            time: backupTimeKept ? prev.time : backupTime,
            permissionDenied: false,
          }));
          setWeeklyReview((prev) => ({
            ...prev,
            enabled: editedSince(reviewEnabledGuard, reviewEnabledSeqAtStart) ? prev.enabled : reviewEnabled,
            day: editedSince(reviewDayGuard, reviewDaySeqAtStart) ? prev.day : reviewDay,
            time: reviewTimeKept ? prev.time : reviewTime,
            permissionDenied: false,
          }));
          if (!caloriesDirtyRef.current && !editedSince(caloriesEditGuard, caloriesEditSeqAtStart)) {
            setGoalCalories(nutritionGoals.calories);
          }
          if (!proteinDirtyRef.current && !editedSince(proteinEditGuard, proteinEditSeqAtStart)) {
            setGoalProtein(nutritionGoals.protein);
          }
          if (
            !hydrationDirtyRef.current &&
            !editedSince(hydrationEditGuard, hydrationEditSeqAtStart)
          ) {
            setHydrationGoalMl(hydrationGoal);
          }
          const heightEditedSince =
            heightWriteSeqRef.current !== heightSeqAtStart || heightPendingWritesRef.current > 0;
          const ageEditedSince =
            ageWriteSeqRef.current !== ageSeqAtStart || agePendingWritesRef.current > 0;
          setProfile((prev) => ({
            ...userProfile,
            heightCm: heightEditedSince ? prev.heightCm : userProfile.heightCm,
            age: ageEditedSince ? prev.age : userProfile.age,
            sex: editedSince(sexGuard, sexSeqAtStart) ? prev.sex : userProfile.sex,
            activityLevel: editedSince(activityGuard, activitySeqAtStart)
              ? prev.activityLevel
              : userProfile.activityLevel,
            goalType: editedSince(goalGuard, goalSeqAtStart) ? prev.goalType : userProfile.goalType,
          }));
          // A field with an unsaved invalid edit, or a write that landed
          // after this load began, keeps its local text.
          if (!profileHeightInvalidRef.current && !heightEditedSince) {
            setProfileHeightStr(userProfile.heightCm != null ? String(userProfile.heightCm) : '');
          }
          if (!profileAgeInvalidRef.current && !ageEditedSince) {
            setProfileAgeStr(userProfile.age != null ? String(userProfile.age) : '');
          }
          setLatestWeight(weight);
        }
      })();
      return () => {
        active = false;
        // Flush any pending debounced stepper write immediately when the
        // screen loses focus, so a rapid final tap is never silently
        // dropped (#313). Each flush is idempotent (a no-op unless a write
        // is actually pending), and these callbacks are stable across
        // renders, so capturing them in this empty-deps useCallback is safe.
        flushWorkoutTime();
        flushCookDayTime();
        flushBreakfastTime();
        flushLunchTime();
        flushDinnerTime();
        flushCalories();
        flushProtein();
        flushHydration();
        flushBackupTime();
        flushReviewTime();
      };
    }, [])
  );

  // ── Workout: Toggle ─────────────────────────────────────────────────────

  async function handleWorkoutToggle(value: boolean) {
    if (value) {
      const granted = await ensurePermissions();
      if (!granted) {
        setReminder((prev) => ({ ...prev, permissionDenied: true }));
        return;
      }
    }
    try {
      await trackSettingWrite(workoutEnabledGuard.seqRef, workoutEnabledGuard.pendingRef, () =>
        setWorkoutReminderEnabled(value)
      );
      setReminder((prev) => ({ ...prev, enabled: value, permissionDenied: false }));
      await scheduleAfterSave(reconcileScheduledNotifications);
    } catch (error) {
      reportWriteFailure(error);
    }
  }

  // ── Workout: Time adjustments ───────────────────────────────────────────

  function adjustWorkoutTime(hourDelta: number, minuteDelta: number) {
    workoutTimeDirtyRef.current = true;
    workoutEditGuard.seqRef.current += 1;
    setReminder((prev) => {
      const { hour, minute } = parseTimeString(prev.time);
      const newHour = stepHour(hour, hourDelta);
      const newMinute = stepMinute(minute, minuteDelta);
      return { ...prev, time: formatTimeString(newHour, newMinute) };
    });
  }

  // ── Cooking: Cook-when-empty toggle ────────────────────────────────────

  async function handleCookWhenEmptyToggle(value: boolean) {
    if (value) {
      const granted = await ensurePermissions();
      if (!granted) {
        setCooking((prev) => ({ ...prev, permissionDenied: true }));
        return;
      }
    }
    try {
      await trackSettingWrite(cookWhenEmptyGuard.seqRef, cookWhenEmptyGuard.pendingRef, () =>
        setCookWhenEmptyEnabled(value)
      );
      setCooking((prev) => ({ ...prev, cookWhenEmptyEnabled: value, permissionDenied: false }));
    } catch (error) {
      reportWriteFailure(error);
    }
  }

  // ── Cooking: Weekly cook-day toggle ────────────────────────────────────

  async function handleWeeklyCookDayToggle(value: boolean) {
    if (value) {
      const granted = await ensurePermissions();
      if (!granted) {
        setCooking((prev) => ({ ...prev, permissionDenied: true }));
        return;
      }
    }
    try {
      await trackSettingWrite(weeklyCookDayEnabledGuard.seqRef, weeklyCookDayEnabledGuard.pendingRef, () =>
        setWeeklyCookDayEnabled(value)
      );
      setCooking((prev) => ({ ...prev, weeklyCookDayEnabled: value, permissionDenied: false }));
      await scheduleAfterSave(reconcileScheduledNotifications);
    } catch (error) {
      reportWriteFailure(error);
    }
  }

  // ── Cooking: Weekday chip selection ────────────────────────────────────

  async function handleWeekdaySelect(day: number) {
    try {
      await trackSettingWrite(weeklyCookDayGuard.seqRef, weeklyCookDayGuard.pendingRef, () => setWeeklyCookDay(day));
      setCooking((prev) => ({ ...prev, weeklyCookDay: day }));
      if (latestRef.current.cooking.weeklyCookDayEnabled) {
        await scheduleAfterSave(reconcileScheduledNotifications);
      }
    } catch (error) {
      reportWriteFailure(error);
    }
  }

  // ── Cooking: Cook-day time adjustments ─────────────────────────────────

  function adjustCookDayTime(hourDelta: number, minuteDelta: number) {
    cookDayTimeDirtyRef.current = true;
    cookDayEditGuard.seqRef.current += 1;
    setCooking((prev) => {
      const { hour, minute } = parseTimeString(prev.weeklyCookDayTime);
      const newHour = stepHour(hour, hourDelta);
      const newMinute = stepMinute(minute, minuteDelta);
      return { ...prev, weeklyCookDayTime: formatTimeString(newHour, newMinute) };
    });
  }

  // ── Meal reminders: toggle (#287) ─────────────────────────────────────

  async function handleMealReminderToggle(meal: MealType, value: boolean) {
    if (value) {
      const granted = await ensurePermissions();
      if (!granted) {
        setMealReminders((prev) => ({ ...prev, permissionDenied: true }));
        return;
      }
    }
    try {
      const guard = mealEnabledGuards[meal];
      await trackSettingWrite(guard.seqRef, guard.pendingRef, () => setMealReminderEnabled(meal, value));
      setMealReminders((prev) => ({
        ...prev,
        [meal]: { ...prev[meal], enabled: value },
        permissionDenied: false,
      }));
      const time = latestRef.current.mealReminders[meal].time;
      const { hour, minute } = parseTimeString(time);
      if (value) {
        await scheduleAfterSave(() => scheduleMealReminder(meal, hour, minute));
      } else {
        await scheduleAfterSave(() => cancelMealReminder(meal), 'cancelled');
      }
    } catch (error) {
      reportWriteFailure(error);
    }
  }

  // ── Meal reminders: time adjustments (#287) ────────────────────────────

  function adjustMealTime(meal: MealType, hourDelta: number, minuteDelta: number) {
    mealTimeDirtyRefs[meal].current = true;
    mealEditGuards[meal].seqRef.current += 1;
    setMealReminders((prev) => {
      const { hour, minute } = parseTimeString(prev[meal].time);
      const newHour = stepHour(hour, hourDelta);
      const newMinute = stepMinute(minute, minuteDelta);
      return { ...prev, [meal]: { ...prev[meal], time: formatTimeString(newHour, newMinute) } };
    });
  }

  // ── Nutrition goals: step handlers ────────────────────────────────────

  function adjustCalories(delta: number) {
    caloriesDirtyRef.current = true;
    caloriesEditGuard.seqRef.current += 1;
    setGoalCalories((prev) => Math.min(CALORIE_GOAL_MAX, Math.max(CALORIE_GOAL_MIN, prev + delta)));
  }

  function adjustProtein(delta: number) {
    proteinDirtyRef.current = true;
    proteinEditGuard.seqRef.current += 1;
    setGoalProtein((prev) => Math.min(PROTEIN_MAX, Math.max(PROTEIN_MIN, prev + delta)));
  }

  // ── Hydration goal: step handler (#283) ───────────────────────────────

  function adjustHydrationGoal(delta: number) {
    hydrationDirtyRef.current = true;
    hydrationEditGuard.seqRef.current += 1;
    setHydrationGoalMl((prev) => Math.min(HYDRATION_MAX, Math.max(HYDRATION_MIN, prev + delta)));
  }

  // ── Profile: field save helpers (#281) ────────────────────────────────

  async function trackSettingWrite(
    seqRef: React.MutableRefObject<number>,
    pendingRef: React.MutableRefObject<number>,
    write: () => Promise<void>,
  ) {
    seqRef.current += 1;
    pendingRef.current += 1;
    try {
      await write();
    } finally {
      pendingRef.current -= 1;
    }
    seqRef.current += 1;
  }

  async function handleProfileHeightBlur() {
    const trimmed = profileHeightStr.trim();
    if (trimmed === '') {
      // Local state only goes null once the delete resolves, so a rejected
      // write leaves the saved value untouched.
      profileHeightInvalidRef.current = false;
      setProfileHeightError(null);
      try {
        await trackSettingWrite(heightWriteSeqRef, heightPendingWritesRef, clearProfileHeightCm);
        setProfile((prev) => ({ ...prev, heightCm: null }));
      } catch (error) {
        revertProfileField(setProfileHeightStr, profileHeightStr, latestRef.current.profile.heightCm);
        reportWriteFailure(error);
      }
      return;
    }
    // A comma decimal separator ("178,5") is plausible input here: the
    // numeric/decimal-pad keyboard's separator key is locale-aware, and
    // fr-CH / it-CH (both official Swiss locales) use a comma.
    const val = Number(trimmed.replace(',', '.'));
    if (!Number.isFinite(val) || val < PROFILE_HEIGHT_MIN || val > PROFILE_HEIGHT_MAX) {
      profileHeightInvalidRef.current = true;
      setProfileHeightError(`Enter a height between ${PROFILE_HEIGHT_MIN} and ${PROFILE_HEIGHT_MAX} cm`);
      return;
    }
    profileHeightInvalidRef.current = false;
    setProfileHeightError(null);
    try {
      await trackSettingWrite(heightWriteSeqRef, heightPendingWritesRef, () => setProfileHeightCm(val));
      setProfile((prev) => ({ ...prev, heightCm: val }));
    } catch (error) {
      revertProfileField(setProfileHeightStr, profileHeightStr, latestRef.current.profile.heightCm);
      reportWriteFailure(error);
    }
  }

  async function handleProfileAgeBlur() {
    const trimmed = profileAgeStr.trim();
    if (trimmed === '') {
      profileAgeInvalidRef.current = false;
      setProfileAgeError(null);
      try {
        await trackSettingWrite(ageWriteSeqRef, agePendingWritesRef, clearProfileAge);
        setProfile((prev) => ({ ...prev, age: null }));
      } catch (error) {
        revertProfileField(setProfileAgeStr, profileAgeStr, latestRef.current.profile.age);
        reportWriteFailure(error);
      }
      return;
    }
    const val = Number(trimmed.replace(',', '.'));
    if (!Number.isFinite(val) || val < PROFILE_AGE_MIN || val > PROFILE_AGE_MAX) {
      profileAgeInvalidRef.current = true;
      setProfileAgeError(`Enter an age between ${PROFILE_AGE_MIN} and ${PROFILE_AGE_MAX} years`);
      return;
    }
    profileAgeInvalidRef.current = false;
    setProfileAgeError(null);
    try {
      await trackSettingWrite(ageWriteSeqRef, agePendingWritesRef, () => setProfileAge(val));
      setProfile((prev) => ({ ...prev, age: val }));
    } catch (error) {
      revertProfileField(setProfileAgeStr, profileAgeStr, latestRef.current.profile.age);
      reportWriteFailure(error);
    }
  }

  async function handleProfileSex(sex: Sex) {
    try {
      await trackSettingWrite(sexGuard.seqRef, sexGuard.pendingRef, () => setProfileSex(sex));
      setProfile((prev) => ({ ...prev, sex }));
    } catch (error) {
      reportWriteFailure(error);
    }
  }

  async function handleProfileActivity(level: ActivityLevel) {
    try {
      await trackSettingWrite(activityGuard.seqRef, activityGuard.pendingRef, () => setProfileActivityLevel(level));
      setProfile((prev) => ({ ...prev, activityLevel: level }));
    } catch (error) {
      reportWriteFailure(error);
    }
  }

  async function handleProfileGoal(goal: GoalType) {
    try {
      await trackSettingWrite(goalGuard.seqRef, goalGuard.pendingRef, () => setProfileGoalType(goal));
      setProfile((prev) => ({ ...prev, goalType: goal }));
    } catch (error) {
      reportWriteFailure(error);
    }
  }

  // ── Profile: recalculate goals ────────────────────────────────────────

  async function handleRecalcGoals() {
    const { heightCm, age, sex, activityLevel, goalType } = latestRef.current.profile;
    if (
      heightCm == null || age == null || sex == null ||
      activityLevel == null || goalType == null
    ) {
      Alert.alert(
        'Profile incomplete',
        'Please fill in all profile fields (sex, height, age, activity level and goal) before recalculating.'
      );
      return;
    }
    const weightKg = latestRef.current.latestWeight ?? 80; // fallback if no weight logged
    const goals = suggestGoals({ sex, age, heightCm, activityLevel, goalType }, weightKg);
    setRecalcBusy(true);
    try {
      await setNutritionGoals(goals.calories, goals.protein);
      setGoalCalories(goals.calories);
      setGoalProtein(goals.protein);
      Alert.alert(
        'Goals updated',
        `Daily goals set to ${goals.calories} kcal and ${goals.protein} g protein.`
      );
    } catch (error) {
      reportWriteFailure(error);
    } finally {
      setRecalcBusy(false);
    }
  }

  // ── Backup: export ──────────────────────────────────────────────────────

  async function handleBackupExport() {
    if (backupBusy) return;
    setBackupBusy(true);
    try {
      await exportBackup();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Something went wrong.';
      Alert.alert('Backup failed', message);
    } finally {
      setBackupBusy(false);
    }
  }

  // ── Backup: CSV export ──────────────────────────────────────────────────

  async function handleCsvExport() {
    if (backupBusy) return;
    setBackupBusy(true);
    try {
      const { failed } = await exportCsv();
      if (failed.length > 0) {
        Alert.alert('CSV export incomplete', `Could not share: ${failed.join(', ')}.`);
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Something went wrong.';
      Alert.alert('CSV export failed', message);
    } finally {
      setBackupBusy(false);
    }
  }

  // ── Backup: share an automatic backup or a safety snapshot ──────────────

  async function handleBackupFileShare(backup: AutoBackupEntry, dialogTitle: string) {
    if (backupBusy) return;
    setBackupBusy(true);
    try {
      const shared = await shareFile(backup.uri, dialogTitle);
      if (!shared) {
        Alert.alert('Sharing unavailable', 'Sharing is not available on this device.');
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Something went wrong.';
      Alert.alert('Share failed', message);
    } finally {
      setBackupBusy(false);
    }
  }

  // ── Backup: restore ─────────────────────────────────────────────────────

  function confirmRestore(
    title: string,
    message: string,
    restore: (options: RestoreOptions) => Promise<RestoreResult | null>
  ) {
    if (backupBusy) return;
    Alert.alert(
      title,
      message,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Restore',
          style: 'destructive',
          onPress: async () => {
            setBackupBusy(true);
            setRestoring(true);
            try {
              const result = await restore({
                onSnapshotFailed: async (errorMessage) => {
                  return new Promise<boolean>((resolve) => {
                    Alert.alert(
                      'Safety copy failed',
                      `Could not save a safety copy of your current data (${errorMessage}). Proceeding may make the restore unrecoverable. Continue anyway?`,
                      [
                        { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
                        { text: 'Continue anyway', style: 'destructive', onPress: () => resolve(true) },
                      ]
                    );
                  });
                },
              });
              if (result === null) {
                // User cancelled the picker — no action needed
                return;
              }
              await reloadThemePreference();
              // A pre-v34 backup's already-eaten meals restore without a
              // pointer back to the batch they came from (#302), so
              // unticking one returns nothing to inventory. Say so rather
              // than let the user find out a portion at a time (#310).
              const refundWarning =
                result.consumedMealsWithoutRefund
                  ? `\n\nThis backup predates portion tracking, so ${result.consumedMealsWithoutRefund} meal${
                      result.consumedMealsWithoutRefund === 1 ? '' : 's'
                    } already marked as eaten can't be traced back to a cooked batch. Unticking ${
                      result.consumedMealsWithoutRefund === 1 ? 'it' : 'them'
                    } will NOT add a portion back to your inventory — add it by hand if you need to.`
                  : '';
              const skippedNote = formatSkippedSummary(result.skipped);
              // Offer to share the safety snapshot if one was written
              if (result.safetySnapshotUri) {
                Alert.alert(
                  'Restore complete',
                  `Restored ${result.tablesRestored} tables and ${result.rowsRestored} rows.${refundWarning}${skippedNote}\n\nA safety copy of your previous data was saved. Would you like to share it?`,
                  [
                    { text: 'Dismiss', style: 'cancel' },
                    {
                      text: 'Share safety copy',
                      onPress: () => shareFile(result.safetySnapshotUri),
                    },
                  ]
                );
              } else {
                Alert.alert(
                  'Restore complete',
                  `Restored ${result.tablesRestored} tables and ${result.rowsRestored} rows. Revisit each screen to see the updated data.${refundWarning}${skippedNote}`
                );
              }
            } catch (err) {
              const message =
                err instanceof Error ? err.message : 'Something went wrong.';
              Alert.alert('Restore failed', message);
            } finally {
              setBackupBusy(false);
              setRestoring(false);
              loadBackupLists();
            }
          },
        },
      ]
    );
  }

  function handleBackupRestore() {
    confirmRestore(
      'Restore from backup',
      'This will replace ALL current data with the contents of the backup file. A safety copy of your current data will be saved first. Continue?',
      importBackup
    );
  }

  function handleAutoBackupRestore(backup: AutoBackupEntry) {
    confirmRestore(
      'Restore automatic backup',
      `Restore the automatic backup from ${formatBackupTitle(backup.createdAt)}? This will replace ALL current data with its contents. A safety copy of your current data will be saved first. Continue?`,
      (options) => restoreBackupFromUri(backup.uri, options)
    );
  }

  function handleSafetySnapshotRestore(snapshot: AutoBackupEntry) {
    confirmRestore(
      'Restore safety copy',
      `Restore the safety copy saved before the restore on ${formatBackupTitle(snapshot.createdAt)}? This will replace ALL current data with its contents. A safety copy of your current data will be saved first. Continue?`,
      (options) => restoreBackupFromUri(snapshot.uri, options)
    );
  }

  function renderBackupFileRow(
    backup: AutoBackupEntry,
    kind: string,
    subtitle: string,
    onShare: () => void,
    onRestore: () => void
  ) {
    const title = formatBackupTitle(backup.createdAt);
    return (
      <View key={backup.name} style={styles.autoBackupRow}>
        <View style={styles.backupTextBlock}>
          <Text style={styles.backupRowTitle}>{title}</Text>
          <Text style={styles.backupRowSubtitle}>{subtitle}</Text>
        </View>
        <TouchableOpacity
          style={[styles.autoBackupAction, backupBusy && styles.backupRowDisabled]}
          onPress={onShare}
          disabled={backupBusy}
          accessibilityLabel={`Share ${kind} ${title}`}
          accessibilityRole="button"
          activeOpacity={0.7}
        >
          <Text style={styles.autoBackupActionLabel}>Share</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[
            styles.autoBackupAction,
            styles.autoBackupActionRestore,
            backupBusy && styles.backupRowDisabled,
          ]}
          onPress={onRestore}
          disabled={backupBusy}
          accessibilityLabel={`Restore ${kind} ${title}`}
          accessibilityRole="button"
          activeOpacity={0.7}
        >
          <Text style={[styles.autoBackupActionLabel, styles.autoBackupActionLabelRestore]}>
            Restore
          </Text>
        </TouchableOpacity>
      </View>
    );
  }

  // ── Backup reminder: toggle (#293) ───────────────────────────────────────

  async function handleBackupReminderToggle(value: boolean) {
    if (value) {
      const granted = await ensurePermissions();
      if (!granted) {
        setBackupReminder((prev) => ({ ...prev, permissionDenied: true }));
        return;
      }
    }
    try {
      await trackSettingWrite(backupEnabledGuard.seqRef, backupEnabledGuard.pendingRef, () =>
        setBackupReminderEnabled(value)
      );
      setBackupReminder((prev) => ({ ...prev, enabled: value, permissionDenied: false }));
      await scheduleAfterSave(reconcileScheduledNotifications);
    } catch (error) {
      reportWriteFailure(error);
    }
  }

  // ── Backup reminder: weekday chip ─────────────────────────────────────────

  async function handleBackupReminderDaySelect(day: number) {
    try {
      await trackSettingWrite(backupDayGuard.seqRef, backupDayGuard.pendingRef, () => setBackupReminderDay(day));
      setBackupReminder((prev) => ({ ...prev, day }));
      if (latestRef.current.backupReminder.enabled) {
        await scheduleAfterSave(reconcileScheduledNotifications);
      }
    } catch (error) {
      reportWriteFailure(error);
    }
  }

  // ── Backup reminder: time adjustments ─────────────────────────────────────

  function adjustBackupReminderTime(hourDelta: number, minuteDelta: number) {
    backupTimeDirtyRef.current = true;
    backupEditGuard.seqRef.current += 1;
    setBackupReminder((prev) => {
      const { hour, minute } = parseTimeString(prev.time);
      const newHour = stepHour(hour, hourDelta);
      const newMinute = stepMinute(minute, minuteDelta);
      return { ...prev, time: formatTimeString(newHour, newMinute) };
    });
  }

  // ── Weekly review: toggle ────────────────────────────────────────────────

  async function handleWeeklyReviewToggle(value: boolean) {
    if (value) {
      const granted = await ensurePermissions();
      if (!granted) {
        setWeeklyReview((prev) => ({ ...prev, permissionDenied: true }));
        return;
      }
    }
    try {
      await trackSettingWrite(reviewEnabledGuard.seqRef, reviewEnabledGuard.pendingRef, () =>
        setWeeklyReviewEnabled(value)
      );
      setWeeklyReview((prev) => ({ ...prev, enabled: value, permissionDenied: false }));
      await scheduleAfterSave(reconcileScheduledNotifications);
    } catch (error) {
      reportWriteFailure(error);
    }
  }

  // ── Weekly review: weekday chip ───────────────────────────────────────────

  async function handleWeeklyReviewDaySelect(day: number) {
    try {
      await trackSettingWrite(reviewDayGuard.seqRef, reviewDayGuard.pendingRef, () => setWeeklyReviewDay(day));
      setWeeklyReview((prev) => ({ ...prev, day }));
      if (latestRef.current.weeklyReview.enabled) {
        await scheduleAfterSave(reconcileScheduledNotifications);
      }
    } catch (error) {
      reportWriteFailure(error);
    }
  }

  // ── Weekly review: time adjustments ───────────────────────────────────────

  function adjustWeeklyReviewTime(hourDelta: number, minuteDelta: number) {
    reviewTimeDirtyRef.current = true;
    reviewEditGuard.seqRef.current += 1;
    setWeeklyReview((prev) => {
      const { hour, minute } = parseTimeString(prev.time);
      const newHour = stepHour(hour, hourDelta);
      const newMinute = stepMinute(minute, minuteDelta);
      return { ...prev, time: formatTimeString(newHour, newMinute) };
    });
  }

  const { hour: workoutHour, minute: workoutMinute } = parseTimeString(reminder.time);
  const { hour: cookHour, minute: cookMinute } = parseTimeString(cooking.weeklyCookDayTime);
  const { hour: backupHour, minute: backupMinute } = parseTimeString(backupReminder.time);
  const { hour: reviewHour, minute: reviewMinute } = parseTimeString(weeklyReview.time);

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <ScreenHeader
        title="Settings"
        subtitle="Notifications and preferences"
        style={styles.header}
      />

      <AppearanceCard disabled={restoring} />

      <GymTrackingCard mode={gymTracking.mode} select={gymTracking.select} />

      {/* ── Workout reminder section ─────────────────────────────────── */}
      <Card style={styles.card}>
        <View style={styles.sectionLabelRow}>
          <Ionicons name="barbell-outline" size={16} color={colors.sageDeep} />
          <Text style={styles.sectionLabel}>Workout reminder</Text>
        </View>

        {/* Toggle row */}
        <View style={styles.toggleRow}>
          <View style={styles.toggleTextBlock}>
            <Text style={styles.toggleTitle}>Daily reminder</Text>
            <Text style={styles.toggleSubtitle}>
              Get a notification at your chosen time each day
            </Text>
          </View>
          <Switch
            value={reminder.enabled}
            onValueChange={handleWorkoutToggle}
            trackColor={{ false: colors.canvasSunken, true: colors.sage }}
            thumbColor={reminder.enabled ? colors.surface : colors.textMuted}
            ios_backgroundColor={colors.canvasSunken}
            accessibilityLabel="Enable daily workout reminder"
          />
        </View>

        {/* Permission denied notice */}
        {reminder.permissionDenied && (
          <View style={styles.noticeRow}>
            <Ionicons name="information-circle-outline" size={16} color={colors.clayDeep} />
            <Text style={styles.noticeText}>
              Enable notifications in your device settings to receive reminders.
            </Text>
          </View>
        )}

        {/* Time chooser (visible only when enabled) */}
        {reminder.enabled && (
          <View style={styles.timePicker}>
            <View style={styles.timePickerDivider} />
            <Text style={styles.timePickerHeading}>Reminder time</Text>
            <View style={styles.timeStepperRow}>
              <TimeStepper
                label="Hour"
                value={String(workoutHour).padStart(2, '0')}
                onDecrement={() => adjustWorkoutTime(-1, 0)}
                onIncrement={() => adjustWorkoutTime(1, 0)}
              />
              <Text style={styles.timeSeparator}>:</Text>
              <TimeStepper
                label="Minute"
                value={String(workoutMinute).padStart(2, '0')}
                onDecrement={() => adjustWorkoutTime(0, -1)}
                onIncrement={() => adjustWorkoutTime(0, 1)}
              />
            </View>
            <Text style={styles.timePreview}>
              Reminder set for {formatTimeString(workoutHour, workoutMinute)}
            </Text>
          </View>
        )}
      </Card>

      {/* ── Cooking reminders section (Unit 3b) ─────────────────────── */}
      <Card style={styles.card}>
        <View style={styles.sectionLabelRow}>
          <Ionicons name="restaurant-outline" size={16} color={colors.clayDeep} />
          <Text style={[styles.sectionLabel, styles.sectionLabelCooking]}>Cooking reminders</Text>
        </View>

        {/* Cooking permission denied notice (shared) */}
        {cooking.permissionDenied && (
          <View style={styles.noticeRow}>
            <Ionicons name="information-circle-outline" size={16} color={colors.clayDeep} />
            <Text style={styles.noticeText}>
              Enable notifications in your device settings to receive reminders.
            </Text>
          </View>
        )}

        {/* Cook-when-empty toggle */}
        <View style={styles.toggleRow}>
          <View style={styles.toggleTextBlock}>
            <Text style={styles.toggleTitle}>Cook when stock is empty</Text>
            <Text style={styles.toggleSubtitle}>
              Get a nudge when you run out of prepped meals
            </Text>
          </View>
          <Switch
            value={cooking.cookWhenEmptyEnabled}
            onValueChange={handleCookWhenEmptyToggle}
            trackColor={{ false: colors.canvasSunken, true: colors.clay }}
            thumbColor={cooking.cookWhenEmptyEnabled ? colors.surface : colors.textMuted}
            ios_backgroundColor={colors.canvasSunken}
            accessibilityLabel="Enable cook-when-empty reminder"
          />
        </View>

        <View style={styles.sectionDivider} />

        {/* Weekly cook-day toggle */}
        <View style={styles.toggleRow}>
          <View style={styles.toggleTextBlock}>
            <Text style={styles.toggleTitle}>Weekly cook day</Text>
            <Text style={styles.toggleSubtitle}>
              Recurring reminder on your chosen day and time
            </Text>
          </View>
          <Switch
            value={cooking.weeklyCookDayEnabled}
            onValueChange={handleWeeklyCookDayToggle}
            trackColor={{ false: colors.canvasSunken, true: colors.clay }}
            thumbColor={cooking.weeklyCookDayEnabled ? colors.surface : colors.textMuted}
            ios_backgroundColor={colors.canvasSunken}
            accessibilityLabel="Enable weekly cook-day reminder"
          />
        </View>

        {/* Weekday + time chooser (visible only when weekly cook-day is enabled) */}
        {cooking.weeklyCookDayEnabled && (
          <View style={styles.timePicker}>
            <View style={styles.timePickerDivider} />

            {/* Weekday chip selector */}
            <Text style={styles.timePickerHeading}>Cook day</Text>
            <View style={styles.weekdayRow}>
              {DAY_LABELS.map((label, idx) => {
                const selected = cooking.weeklyCookDay === idx;
                return (
                  <TouchableOpacity
                    key={label}
                    style={[styles.weekdayChip, selected && styles.weekdayChipSelected]}
                    onPress={() => handleWeekdaySelect(idx)}
                    accessibilityLabel={`Select ${label}`}
                    accessibilityRole="button"
                    activeOpacity={0.7}
                  >
                    <Text style={[styles.weekdayChipLabel, selected && styles.weekdayChipLabelSelected]}>
                      {label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Time stepper */}
            <Text style={[styles.timePickerHeading, styles.timePickerHeadingSpaced]}>Reminder time</Text>
            <View style={styles.timeStepperRow}>
              <TimeStepper
                label="Hour"
                value={String(cookHour).padStart(2, '0')}
                onDecrement={() => adjustCookDayTime(-1, 0)}
                onIncrement={() => adjustCookDayTime(1, 0)}
              />
              <Text style={styles.timeSeparator}>:</Text>
              <TimeStepper
                label="Minute"
                value={String(cookMinute).padStart(2, '0')}
                onDecrement={() => adjustCookDayTime(0, -1)}
                onIncrement={() => adjustCookDayTime(0, 1)}
              />
            </View>
            <Text style={styles.timePreview}>
              Reminder every {DAY_LABELS[cooking.weeklyCookDay]} at {formatTimeString(cookHour, cookMinute)}
            </Text>
          </View>
        )}
      </Card>

      {/* ── Meal reminders section (#287) ───────────────────────────── */}
      <Card style={styles.card}>
        <View style={styles.sectionLabelRow}>
          <Ionicons name="nutrition-outline" size={16} color={colors.clayDeep} />
          <Text style={[styles.sectionLabel, styles.sectionLabelCooking]}>Meal reminders</Text>
        </View>

        {/* Permission denied notice */}
        {mealReminders.permissionDenied && (
          <View style={styles.noticeRow}>
            <Ionicons name="information-circle-outline" size={16} color={colors.clayDeep} />
            <Text style={styles.noticeText}>
              Enable notifications in your device settings to receive reminders.
            </Text>
          </View>
        )}

        {MEAL_CONFIGS.map((cfg, idx) => {
          const row = mealReminders[cfg.meal];
          const { hour: mealHour, minute: mealMinute } = parseTimeString(row.time);
          return (
            <View key={cfg.meal}>
              {idx > 0 && <View style={styles.sectionDivider} />}

              {/* Toggle row */}
              <View style={styles.toggleRow}>
                <Ionicons name={cfg.icon} size={18} color={colors.clayDeep} style={styles.mealIcon} />
                <View style={styles.toggleTextBlock}>
                  <Text style={styles.toggleTitle}>{cfg.label}</Text>
                  <Text style={styles.toggleSubtitle}>
                    Daily reminder at {formatTimeString(mealHour, mealMinute)}
                  </Text>
                </View>
                <Switch
                  value={row.enabled}
                  onValueChange={(v) => handleMealReminderToggle(cfg.meal, v)}
                  trackColor={{ false: colors.canvasSunken, true: colors.clay }}
                  thumbColor={row.enabled ? colors.surface : colors.textMuted}
                  ios_backgroundColor={colors.canvasSunken}
                  accessibilityLabel={`Enable ${cfg.label} reminder`}
                />
              </View>

              {/* Time chooser (visible only when enabled) */}
              {row.enabled && (
                <View style={styles.timePicker}>
                  <View style={styles.timePickerDivider} />
                  <Text style={styles.timePickerHeading}>{cfg.label} time</Text>
                  <View style={styles.timeStepperRow}>
                    <TimeStepper
                      label="Hour"
                      value={String(mealHour).padStart(2, '0')}
                      onDecrement={() => adjustMealTime(cfg.meal, -1, 0)}
                      onIncrement={() => adjustMealTime(cfg.meal, 1, 0)}
                    />
                    <Text style={styles.timeSeparator}>:</Text>
                    <TimeStepper
                      label="Minute"
                      value={String(mealMinute).padStart(2, '0')}
                      onDecrement={() => adjustMealTime(cfg.meal, 0, -1)}
                      onIncrement={() => adjustMealTime(cfg.meal, 0, 1)}
                    />
                  </View>
                  <Text style={styles.timePreview}>
                    Reminder set for {formatTimeString(mealHour, mealMinute)}
                  </Text>
                </View>
              )}
            </View>
          );
        })}
      </Card>

      {/* ── Your profile section (#281) ─────────────────────────────── */}
      <Card style={styles.card}>
        <View style={styles.sectionLabelRow}>
          <Ionicons name="person-outline" size={16} color={colors.sageDeep} />
          <Text style={styles.sectionLabel}>Your profile</Text>
        </View>

        <Text style={styles.nutritionSubtitle}>
          Used to compute personalized calorie and protein goals.
        </Text>

        {/* Sex chips */}
        <Text style={styles.profileFieldLabel}>Biological sex</Text>
        <View style={styles.profileChipRow}>
          {(['male', 'female'] as Sex[]).map((s) => (
            <TouchableOpacity
              key={s}
              style={[styles.profileChip, profile.sex === s && styles.profileChipSelected]}
              onPress={() => handleProfileSex(s)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={s === 'male' ? 'Male' : 'Female'}
            >
              <Text style={[styles.profileChipLabel, profile.sex === s && styles.profileChipLabelSelected]}>
                {s === 'male' ? 'Male' : 'Female'}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Height */}
        <Text style={styles.profileFieldLabel}>Height (cm)</Text>
        <TextInput
          style={styles.profileInput}
          value={profileHeightStr}
          onChangeText={setProfileHeightStr}
          onBlur={handleProfileHeightBlur}
          keyboardType="decimal-pad"
          placeholder="e.g. 178"
          placeholderTextColor={colors.textMuted}
          accessibilityLabel="Height in centimetres"
          returnKeyType="done"
        />
        {profileHeightError != null && (
          <Text style={styles.profileFieldError}>{profileHeightError}</Text>
        )}

        {/* Age */}
        <Text style={styles.profileFieldLabel}>Age (years)</Text>
        <TextInput
          style={styles.profileInput}
          value={profileAgeStr}
          onChangeText={setProfileAgeStr}
          onBlur={handleProfileAgeBlur}
          keyboardType="number-pad"
          placeholder="e.g. 30"
          placeholderTextColor={colors.textMuted}
          accessibilityLabel="Age in years"
          returnKeyType="done"
        />
        {profileAgeError != null && (
          <Text style={styles.profileFieldError}>{profileAgeError}</Text>
        )}

        {/* Activity level chips */}
        <Text style={styles.profileFieldLabel}>Activity level</Text>
        <View style={styles.profileActivityGrid}>
          {(
            [
              { value: 'sedentary',   label: 'Sedentary' },
              { value: 'light',       label: 'Light' },
              { value: 'moderate',    label: 'Moderate' },
              { value: 'active',      label: 'Active' },
              { value: 'very_active', label: 'Very active' },
            ] as Array<{ value: ActivityLevel; label: string }>
          ).map((opt) => (
            <TouchableOpacity
              key={opt.value}
              style={[styles.profileActivityChip, profile.activityLevel === opt.value && styles.profileChipSelected]}
              onPress={() => handleProfileActivity(opt.value)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={opt.label}
            >
              <Text style={[styles.profileChipLabel, profile.activityLevel === opt.value && styles.profileChipLabelSelected]}>
                {opt.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Goal type chips */}
        <Text style={styles.profileFieldLabel}>Goal</Text>
        <View style={styles.profileChipRow}>
          {(
            [
              { value: 'cut',      label: 'Lose weight' },
              { value: 'maintain', label: 'Maintain' },
              { value: 'gain',     label: 'Build muscle' },
            ] as Array<{ value: GoalType; label: string }>
          ).map((opt) => (
            <TouchableOpacity
              key={opt.value}
              style={[styles.profileChip, profile.goalType === opt.value && styles.profileChipSelected]}
              onPress={() => handleProfileGoal(opt.value)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={opt.label}
            >
              <Text style={[styles.profileChipLabel, profile.goalType === opt.value && styles.profileChipLabelSelected]}>
                {opt.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        <View style={styles.sectionDivider} />

        {/* Recalculate button */}
        <TouchableOpacity
          style={[styles.recalcBtn, recalcBusy && styles.backupRowDisabled]}
          onPress={handleRecalcGoals}
          disabled={recalcBusy}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="Recalculate nutrition goals from profile"
        >
          {recalcBusy ? (
            <ActivityIndicator size="small" color={colors.sageDeep} />
          ) : (
            <Ionicons name="calculator-outline" size={16} color={colors.sageDeep} />
          )}
          <Text style={styles.recalcBtnLabel}>Recalculate goals from profile</Text>
        </TouchableOpacity>
      </Card>

      {/* ── Hydration goal section (#283) ────────────────────────────── */}
      <Card style={styles.card}>
        <View style={styles.sectionLabelRow}>
          <Ionicons name="water-outline" size={16} color={colors.skyDeep} />
          <Text style={[styles.sectionLabel, styles.sectionLabelHydration]}>Hydration goal</Text>
        </View>

        <Text style={styles.nutritionSubtitle}>
          Daily water intake target shown in the Today card
        </Text>

        <View style={styles.goalStepperRow}>
          <View style={styles.goalStepperLabelBlock}>
            <Text style={styles.goalStepperTitle}>Daily water goal</Text>
            <Text style={styles.goalStepperUnit}>ml / day</Text>
          </View>
          <View style={styles.goalStepperControls}>
            <TouchableOpacity
              style={[styles.goalStepperBtn, styles.goalStepperBtnHydration]}
              onPress={() => adjustHydrationGoal(-HYDRATION_STEP)}
              accessibilityLabel="Decrease hydration goal"
              accessibilityRole="button"
              activeOpacity={0.7}
            >
              <Ionicons name="remove-outline" size={18} color={colors.skyDeep} />
            </TouchableOpacity>
            <Text style={styles.goalStepperValue}>{hydrationGoalMl}</Text>
            <TouchableOpacity
              style={[styles.goalStepperBtn, styles.goalStepperBtnHydration]}
              onPress={() => adjustHydrationGoal(HYDRATION_STEP)}
              accessibilityLabel="Increase hydration goal"
              accessibilityRole="button"
              activeOpacity={0.7}
            >
              <Ionicons name="add-outline" size={18} color={colors.skyDeep} />
            </TouchableOpacity>
          </View>
        </View>
      </Card>

      {/* ── Nutrition goals section (#274) ──────────────────────────── */}
      <Card style={styles.card}>
        <View style={styles.sectionLabelRow}>
          <Ionicons name="nutrition-outline" size={16} color={colors.clayDeep} />
          <Text style={[styles.sectionLabel, styles.sectionLabelNutrition]}>Nutrition goals</Text>
        </View>

        <Text style={styles.nutritionSubtitle}>
          Daily targets used in the Analytics screen
        </Text>

        {/* Calories stepper */}
        <View style={styles.goalStepperRow}>
          <View style={styles.goalStepperLabelBlock}>
            <Text style={styles.goalStepperTitle}>Daily calories</Text>
            <Text style={styles.goalStepperUnit}>kcal / day</Text>
          </View>
          <View style={styles.goalStepperControls}>
            <TouchableOpacity
              style={styles.goalStepperBtn}
              onPress={() => adjustCalories(-CALORIES_STEP)}
              accessibilityLabel="Decrease calorie goal"
              accessibilityRole="button"
              activeOpacity={0.7}
            >
              <Ionicons name="remove-outline" size={18} color={colors.clayDeep} />
            </TouchableOpacity>
            <Text style={styles.goalStepperValue}>{goalCalories}</Text>
            <TouchableOpacity
              style={styles.goalStepperBtn}
              onPress={() => adjustCalories(CALORIES_STEP)}
              accessibilityLabel="Increase calorie goal"
              accessibilityRole="button"
              activeOpacity={0.7}
            >
              <Ionicons name="add-outline" size={18} color={colors.clayDeep} />
            </TouchableOpacity>
          </View>
        </View>

        <View style={styles.sectionDivider} />

        {/* Protein stepper */}
        <View style={styles.goalStepperRow}>
          <View style={styles.goalStepperLabelBlock}>
            <Text style={styles.goalStepperTitle}>Daily protein</Text>
            <Text style={styles.goalStepperUnit}>g / day</Text>
          </View>
          <View style={styles.goalStepperControls}>
            <TouchableOpacity
              style={styles.goalStepperBtn}
              onPress={() => adjustProtein(-PROTEIN_STEP)}
              accessibilityLabel="Decrease protein goal"
              accessibilityRole="button"
              activeOpacity={0.7}
            >
              <Ionicons name="remove-outline" size={18} color={colors.clayDeep} />
            </TouchableOpacity>
            <Text style={styles.goalStepperValue}>{goalProtein}</Text>
            <TouchableOpacity
              style={styles.goalStepperBtn}
              onPress={() => adjustProtein(PROTEIN_STEP)}
              accessibilityLabel="Increase protein goal"
              accessibilityRole="button"
              activeOpacity={0.7}
            >
              <Ionicons name="add-outline" size={18} color={colors.clayDeep} />
            </TouchableOpacity>
          </View>
        </View>
      </Card>

      {/* ── Data & backup section (#277) ──────────────────────────────── */}
      <Card style={styles.card}>
        <View style={styles.sectionLabelRow}>
          <Ionicons name="save-outline" size={16} color={colors.skyDeep} />
          <Text style={[styles.sectionLabel, styles.sectionLabelBackup]}>Data &amp; backup</Text>
        </View>

        <Text style={styles.backupSubtitle}>
          Save a copy of all your data to Files, iCloud, or Drive.
        </Text>

        {/* Back up data */}
        <TouchableOpacity
          style={[styles.backupRow, backupBusy && styles.backupRowDisabled]}
          onPress={handleBackupExport}
          disabled={backupBusy}
          accessibilityLabel="Back up data"
          accessibilityRole="button"
          activeOpacity={0.7}
        >
          <View style={styles.backupIconChip}>
            <Ionicons name="cloud-upload-outline" size={18} color={colors.skyDeep} />
          </View>
          <View style={styles.backupTextBlock}>
            <Text style={styles.backupRowTitle}>Back up data</Text>
            <Text style={styles.backupRowSubtitle}>
              Export all your data to a JSON file
            </Text>
          </View>
          <Ionicons name="chevron-forward-outline" size={16} color={colors.textMuted} />
        </TouchableOpacity>

        <View style={styles.sectionDivider} />

        {/* Export as CSV */}
        <TouchableOpacity
          style={[styles.backupRow, backupBusy && styles.backupRowDisabled]}
          onPress={handleCsvExport}
          disabled={backupBusy}
          accessibilityLabel="Export as CSV"
          accessibilityRole="button"
          activeOpacity={0.7}
        >
          <View style={styles.backupIconChip}>
            <Ionicons name="document-text-outline" size={18} color={colors.skyDeep} />
          </View>
          <View style={styles.backupTextBlock}>
            <Text style={styles.backupRowTitle}>Export as CSV</Text>
            <Text style={styles.backupRowSubtitle}>
              Workout sets, daily log, meals and quick add as four spreadsheet files
            </Text>
          </View>
          <Ionicons name="chevron-forward-outline" size={16} color={colors.textMuted} />
        </TouchableOpacity>

        <View style={styles.sectionDivider} />

        {/* Restore from backup */}
        <TouchableOpacity
          style={[styles.backupRow, backupBusy && styles.backupRowDisabled]}
          onPress={handleBackupRestore}
          disabled={backupBusy}
          accessibilityLabel="Restore from backup"
          accessibilityRole="button"
          activeOpacity={0.7}
        >
          <View style={[styles.backupIconChip, styles.backupIconChipRestore]}>
            <Ionicons name="cloud-download-outline" size={18} color={colors.clayDeep} />
          </View>
          <View style={styles.backupTextBlock}>
            <Text style={styles.backupRowTitle}>Restore from backup</Text>
            <Text style={styles.backupRowSubtitle}>
              Replace all data from a backup file
            </Text>
          </View>
          <Ionicons name="chevron-forward-outline" size={16} color={colors.textMuted} />
        </TouchableOpacity>

        <View style={styles.sectionDivider} />

        {/* Automatic backups */}
        <Text style={styles.backupRowTitle}>Automatic backups</Text>
        <Text style={styles.backupRowSubtitle}>
          Saved on this device once a day when you open the app. The newest 7 are kept.
        </Text>
        {autoBackupsFailed ? (
          <Text style={styles.autoBackupMessage}>Could not read the automatic backups.</Text>
        ) : autoBackups !== null && autoBackups.length === 0 ? (
          <Text style={styles.autoBackupMessage}>
            No automatic backups yet. The first one is saved the next time you open the app.
          </Text>
        ) : (
          (autoBackups ?? []).map((backup) =>
            renderBackupFileRow(
              backup,
              'automatic backup',
              formatBackupSize(backup.sizeBytes),
              () => handleBackupFileShare(backup, 'Save your HealthTracker backup'),
              () => handleAutoBackupRestore(backup)
            )
          )
        )}
        {safetySnapshotsFailed ? (
          <Text style={styles.autoBackupMessage}>
            Could not read the safety copies saved before a restore.
          </Text>
        ) : (
          (safetySnapshots ?? []).map((snapshot) =>
            renderBackupFileRow(
              snapshot,
              'safety copy',
              `Before restore · ${formatBackupSize(snapshot.sizeBytes)}`,
              () => handleBackupFileShare(snapshot, 'Save your safety backup'),
              () => handleSafetySnapshotRestore(snapshot)
            )
          )
        )}

        <View style={styles.sectionDivider} />

        {/* ── Backup reminder (#293) ──────────────────────────── */}
        <View style={styles.sectionLabelRow}>
          <Ionicons name="shield-checkmark-outline" size={16} color={colors.skyDeep} />
          <Text style={[styles.sectionLabel, styles.sectionLabelBackup]}>Backup reminder</Text>
        </View>

        {/* Permission denied notice */}
        {backupReminder.permissionDenied && (
          <View style={styles.noticeRow}>
            <Ionicons name="information-circle-outline" size={16} color={colors.clayDeep} />
            <Text style={styles.noticeText}>
              Enable notifications in your device settings to receive reminders.
            </Text>
          </View>
        )}

        {/* Toggle row */}
        <View style={styles.toggleRow}>
          <View style={styles.toggleTextBlock}>
            <Text style={styles.toggleTitle}>Weekly backup reminder</Text>
            <Text style={styles.toggleSubtitle}>
              A nudge to save a backup on your chosen day
            </Text>
          </View>
          <Switch
            value={backupReminder.enabled}
            onValueChange={handleBackupReminderToggle}
            trackColor={{ false: colors.canvasSunken, true: colors.sky }}
            thumbColor={backupReminder.enabled ? colors.surface : colors.textMuted}
            ios_backgroundColor={colors.canvasSunken}
            accessibilityLabel="Enable weekly backup reminder"
          />
        </View>

        {/* Weekday + time chooser (visible only when enabled) */}
        {backupReminder.enabled && (
          <View style={styles.timePicker}>
            <View style={styles.timePickerDivider} />

            {/* Weekday chip selector */}
            <Text style={styles.timePickerHeading}>Reminder day</Text>
            <View style={styles.weekdayRow}>
              {DAY_LABELS.map((label, idx) => {
                const selected = backupReminder.day === idx;
                return (
                  <TouchableOpacity
                    key={label}
                    style={[styles.weekdayChip, selected && styles.weekdayChipBackupSelected]}
                    onPress={() => handleBackupReminderDaySelect(idx)}
                    accessibilityLabel={`Select ${label}`}
                    accessibilityRole="button"
                    activeOpacity={0.7}
                  >
                    <Text style={[styles.weekdayChipLabel, selected && styles.weekdayChipLabelBackupSelected]}>
                      {label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Time stepper */}
            <Text style={[styles.timePickerHeading, styles.timePickerHeadingSpaced]}>Reminder time</Text>
            <View style={styles.timeStepperRow}>
              <TimeStepper
                label="Hour"
                value={String(backupHour).padStart(2, '0')}
                onDecrement={() => adjustBackupReminderTime(-1, 0)}
                onIncrement={() => adjustBackupReminderTime(1, 0)}
              />
              <Text style={styles.timeSeparator}>:</Text>
              <TimeStepper
                label="Minute"
                value={String(backupMinute).padStart(2, '0')}
                onDecrement={() => adjustBackupReminderTime(0, -1)}
                onIncrement={() => adjustBackupReminderTime(0, 1)}
              />
            </View>
            <Text style={styles.timePreview}>
              Reminder every {DAY_LABELS[backupReminder.day]} at {formatTimeString(backupHour, backupMinute)}
            </Text>
          </View>
        )}
      </Card>
      {/* ── Weekly review ──────────────────────────────────────────── */}
      <Card style={styles.card}>
        <View style={styles.sectionLabelRow}>
          <Ionicons name="calendar-number-outline" size={16} color={colors.sageDeep} />
          <Text style={styles.sectionLabel}>Weekly review</Text>
        </View>

        {weeklyReview.permissionDenied && (
          <View style={styles.noticeRow}>
            <Ionicons name="information-circle-outline" size={16} color={colors.clayDeep} />
            <Text style={styles.noticeText}>
              Enable notifications in your device settings to receive reminders.
            </Text>
          </View>
        )}

        <View style={styles.toggleRow}>
          <View style={styles.toggleTextBlock}>
            <Text style={styles.toggleTitle}>Weekly review</Text>
            <Text style={styles.toggleSubtitle}>
              A summary of the last 7 days on your chosen day
            </Text>
          </View>
          <Switch
            value={weeklyReview.enabled}
            onValueChange={handleWeeklyReviewToggle}
            trackColor={{ false: colors.canvasSunken, true: colors.sage }}
            thumbColor={weeklyReview.enabled ? colors.surface : colors.textMuted}
            ios_backgroundColor={colors.canvasSunken}
            accessibilityLabel="Enable weekly review"
          />
        </View>

        {weeklyReview.enabled && (
          <View style={styles.timePicker}>
            <View style={styles.timePickerDivider} />

            <Text style={styles.timePickerHeading}>Review day</Text>
            <View style={styles.weekdayRow}>
              {DAY_LABELS.map((label, idx) => {
                const selected = weeklyReview.day === idx;
                return (
                  <TouchableOpacity
                    key={label}
                    style={[styles.weekdayChip, selected && styles.weekdayChipReviewSelected]}
                    onPress={() => handleWeeklyReviewDaySelect(idx)}
                    accessibilityLabel={`Select ${label}`}
                    accessibilityRole="button"
                    activeOpacity={0.7}
                  >
                    <Text style={[styles.weekdayChipLabel, selected && styles.weekdayChipLabelReviewSelected]}>
                      {label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <Text style={[styles.timePickerHeading, styles.timePickerHeadingSpaced]}>Review time</Text>
            <View style={styles.timeStepperRow}>
              <TimeStepper
                label="Hour"
                value={String(reviewHour).padStart(2, '0')}
                onDecrement={() => adjustWeeklyReviewTime(-1, 0)}
                onIncrement={() => adjustWeeklyReviewTime(1, 0)}
              />
              <Text style={styles.timeSeparator}>:</Text>
              <TimeStepper
                label="Minute"
                value={String(reviewMinute).padStart(2, '0')}
                onDecrement={() => adjustWeeklyReviewTime(0, -1)}
                onIncrement={() => adjustWeeklyReviewTime(0, 1)}
              />
            </View>
            <Text style={styles.timePreview}>
              Review every {DAY_LABELS[weeklyReview.day]} at {formatTimeString(reviewHour, reviewMinute)}
            </Text>
          </View>
        )}
      </Card>
    </ScrollView>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const useStyles = makeStyles((colors) => ({
  scroll: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    paddingBottom: Spacing.xxl,
  },
  header: {
    paddingTop: Spacing.lg,
  },
  card: {
    marginHorizontal: Spacing.lg,
    marginTop: Spacing.md,
  },

  // Section heading
  sectionLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    marginBottom: Spacing.md,
  },
  sectionLabel: {
    fontFamily: Typography.label,
    fontSize: Typography.sizes.xs,
    color: colors.sageDeep,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },

  // Meal reminder icon (sits left of the toggle text block)
  mealIcon: {
    marginRight: Spacing.xs,
  },

  // Toggle row
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  toggleTextBlock: {
    flex: 1,
  },
  toggleTitle: {
    fontFamily: Typography.title,
    fontSize: Typography.sizes.sm,
    color: colors.textPrimary,
  },
  toggleSubtitle: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.xs,
    color: colors.textSecondary,
    marginTop: Spacing.xs,
    lineHeight: Typography.sizes.xs * 1.5,
  },

  // Permission denied notice
  noticeRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.xs,
    backgroundColor: colors.clayTint,
    borderRadius: Radius.sm,
    padding: Spacing.md,
    marginTop: Spacing.md,
  },
  noticeText: {
    flex: 1,
    fontFamily: Typography.body,
    fontSize: Typography.sizes.xs,
    color: colors.clayDeep,
    lineHeight: Typography.sizes.xs * 1.5,
  },

  // Time picker
  timePicker: {
    marginTop: Spacing.md,
  },
  timePickerDivider: {
    height: 1,
    backgroundColor: colors.line,
    marginBottom: Spacing.md,
  },
  timePickerHeading: {
    fontFamily: Typography.label,
    fontSize: Typography.sizes.xs,
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    marginBottom: Spacing.lg,
    textAlign: 'center',
  },
  timeStepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.md,
  },
  timeSeparator: {
    fontFamily: Typography.display,
    fontSize: Typography.sizes.xl,
    color: colors.textMuted,
    marginTop: Spacing.md, // visually align with the value text
  },
  timePreview: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.xs,
    color: colors.textMuted,
    textAlign: 'center',
    marginTop: Spacing.lg,
  },

  // Cooking section overrides
  sectionLabelCooking: {
    color: colors.clayDeep,
  },

  // Hydration section overrides (#283)
  sectionLabelHydration: {
    color: colors.skyDeep,
  },
  goalStepperBtnHydration: {
    backgroundColor: colors.skyTint,
  },
  sectionDivider: {
    height: 1,
    backgroundColor: colors.line,
    marginVertical: Spacing.md,
  },

  // Weekday chip selector
  weekdayRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: Spacing.xs,
    marginBottom: Spacing.md,
  },
  weekdayChip: {
    flex: 1,
    paddingVertical: Spacing.sm,
    borderRadius: Radius.sm,
    backgroundColor: colors.canvasSunken,
    alignItems: 'center',
  },
  weekdayChipSelected: {
    backgroundColor: colors.clayTint,
  },
  weekdayChipBackupSelected: {
    backgroundColor: colors.skyTint,
  },
  weekdayChipLabel: {
    fontFamily: Typography.label,
    fontSize: Typography.sizes.xs,
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: Typography.letterSpacing.caps,
  },
  weekdayChipLabelSelected: {
    color: colors.clayDeep,
  },
  weekdayChipLabelBackupSelected: {
    color: colors.skyDeep,
  },
  weekdayChipReviewSelected: {
    backgroundColor: colors.sageTint,
  },
  weekdayChipLabelReviewSelected: {
    color: colors.sageDeep,
  },
  appearanceRow: {
    marginBottom: 0,
  },
  gymTrackingRow: {
    marginTop: Spacing.md,
    marginBottom: 0,
  },
  timePickerHeadingSpaced: {
    marginTop: Spacing.md,
  },

  // Nutrition goals section
  sectionLabelNutrition: {
    color: colors.clayDeep,
  },
  nutritionSubtitle: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.xs,
    color: colors.textSecondary,
    marginBottom: Spacing.md,
    lineHeight: Typography.sizes.xs * 1.5,
  },
  goalStepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.md,
  },
  goalStepperLabelBlock: {
    flex: 1,
  },
  goalStepperTitle: {
    fontFamily: Typography.title,
    fontSize: Typography.sizes.sm,
    color: colors.textPrimary,
  },
  goalStepperUnit: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.xs,
    color: colors.textSecondary,
    marginTop: Spacing.xs,
  },
  goalStepperControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  goalStepperBtn: {
    width: 36,
    height: 36,
    borderRadius: Radius.sm,
    backgroundColor: colors.clayTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  goalStepperValue: {
    fontFamily: Typography.display,
    fontSize: Typography.sizes.xl,
    color: colors.textPrimary,
    minWidth: 52,
    textAlign: 'center',
  },

  // Data & backup section
  sectionLabelBackup: {
    color: colors.skyDeep,
  },
  backupSubtitle: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.xs,
    color: colors.textSecondary,
    marginBottom: Spacing.md,
    lineHeight: Typography.sizes.xs * 1.5,
  },
  backupRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  backupRowDisabled: {
    opacity: 0.5,
  },
  backupIconChip: {
    width: 36,
    height: 36,
    borderRadius: Radius.sm,
    backgroundColor: colors.skyTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backupIconChipRestore: {
    backgroundColor: colors.clayTint,
  },
  backupTextBlock: {
    flex: 1,
  },
  backupRowTitle: {
    fontFamily: Typography.title,
    fontSize: Typography.sizes.sm,
    color: colors.textPrimary,
  },
  backupRowSubtitle: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.xs,
    color: colors.textSecondary,
    marginTop: Spacing.xs,
  },
  autoBackupRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    marginTop: Spacing.md,
  },
  autoBackupMessage: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.xs,
    color: colors.textMuted,
    marginTop: Spacing.md,
  },
  autoBackupAction: {
    backgroundColor: colors.skyTint,
    borderRadius: Radius.sm,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.md,
  },
  autoBackupActionRestore: {
    backgroundColor: colors.clayTint,
  },
  autoBackupActionLabel: {
    fontFamily: Typography.title,
    fontSize: Typography.sizes.sm,
    color: colors.skyDeep,
  },
  autoBackupActionLabelRestore: {
    color: colors.clayDeep,
  },

  // ── Profile section (#281) ──────────────────────────────────────────────
  profileFieldLabel: {
    fontFamily: Typography.label,
    fontSize: Typography.sizes.xs,
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    marginTop: Spacing.md,
    marginBottom: Spacing.xs,
  },
  profileChipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  profileChip: {
    flex: 1,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.md,
    borderRadius: Radius.sm,
    backgroundColor: colors.canvasSunken,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'transparent',
    minWidth: 80,
  },
  profileChipSelected: {
    backgroundColor: colors.sageTint,
    borderColor: colors.sage,
  },
  profileChipLabel: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.xs,
    color: colors.textSecondary,
  },
  profileChipLabelSelected: {
    color: colors.sageDeep,
    fontFamily: Typography.title,
  },
  profileActivityGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  profileActivityChip: {
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.md,
    borderRadius: Radius.sm,
    backgroundColor: colors.canvasSunken,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'transparent',
  },
  profileInput: {
    backgroundColor: colors.background,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: colors.line2,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    fontFamily: Typography.body,
    fontSize: Typography.sizes.md,
    color: colors.textPrimary,
  },
  profileFieldError: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.xs,
    color: colors.danger,
    marginTop: Spacing.xs,
  },
  recalcBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    backgroundColor: colors.sageTint,
    borderRadius: Radius.sm,
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.lg,
    justifyContent: 'center',
  },
  recalcBtnLabel: {
    fontFamily: Typography.title,
    fontSize: Typography.sizes.sm,
    color: colors.sageDeep,
  },
}));
