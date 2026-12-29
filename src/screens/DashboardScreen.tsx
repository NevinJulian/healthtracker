import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Linking,
  Alert,
  TextInput,
  Modal,
  KeyboardAvoidingView,
  Platform,
  AppState,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';

import { daysBetween } from '../utils/dates';
import {
  DailyLogEntry,
  Exercise,
  getLogByDate,
  upsertLogField,
  upsertExerciseCompleted,
  upsertBodyWeight,
  addAdditionalWorkout,
  toggleAdditionalWorkout,
  CorruptJsonError,
  resetCorruptDayColumn,
  syncRollingSchedule,
  toISODate,
  getTodaysMealsWithRecipe,
  getFoodLogForDate,
  type FoodLogEntry,
  MealPlanWithRecipe,
  toggleMealConsumed,
  getWaterForDay,
  addWater,
  getGymTrackingMode,
  getHydrationGoal,
  logBodyMeasurement,
  getLatestMeasurements,
  type LatestMeasurements,
  logWorkoutSet,
  getWorkoutSetsForDay,
  getLastSetForExercise,
  deleteWorkoutSet,
  type GymTrackingMode,
  type WorkoutSet,
  type CorruptJsonColumn,
} from '../db/database';
import { reportSaveFailure } from './reportSaveFailure';
import { Spacing, Typography, Radius } from '../theme/tokens';
import { makeStyles, useTheme } from '../theme/ThemeProvider';
import {
  Card,
  Row,
  IconChip,
  Pill,
  ProgressBar,
  Button,
  BioForceModal,
} from '../components';
import LoadErrorView from '../components/LoadErrorView';
import QuickAddSheet from '../components/QuickAddSheet';
import { formatEntrySummary } from '../components/quickAddInput';
import { requestWeeklyReviewPermissionIfNeeded } from '../services/notifications';

// ─── Verdure circle checkbox ──────────────────────────────────────────────────
// Replaces old square Checkbox: 24px circle, empty = line2 ring, done = sage fill

/**
 * CircleCheck — Verdure 24px circle checkbox (DESIGN.md §5).
 * When `label` is provided renders as a full tappable row (used for walk/fasting/session toggles).
 * When `label` is omitted renders as the bare circle only (for use as Row leading slot).
 */
function CircleCheck({
  checked,
  label,
  onToggle,
  accessibilityLabel: a11yLabel,
}: {
  checked: boolean;
  label?: string;
  onToggle: () => void;
  /** Accessibility label for bare (icon-only) usage. Falls back to label when provided. */
  accessibilityLabel?: string;
}) {
  const styles = useStyles();
  const circle = (
    <View
      style={[styles.circleCheck, checked && styles.circleCheckDone]}
      importantForAccessibility="no-hide-descendants"
    >
      {checked && <Text style={styles.circleCheckMark}>✓</Text>}
    </View>
  );

  if (!label) {
    return (
      <TouchableOpacity
        onPress={onToggle}
        activeOpacity={0.7}
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        accessibilityRole="checkbox"
        accessibilityLabel={a11yLabel ?? 'Toggle'}
        accessibilityState={{ checked }}
      >
        {circle}
      </TouchableOpacity>
    );
  }

  return (
    <TouchableOpacity
      style={styles.checkboxRow}
      onPress={onToggle}
      activeOpacity={0.7}
      accessibilityRole="checkbox"
      accessibilityLabel={a11yLabel ?? label}
      accessibilityState={{ checked }}
    >
      {circle}
      <Text style={[styles.checkboxLabel, checked && styles.checkboxLabelChecked]}>
        {label}
      </Text>
    </TouchableOpacity>
  );
}

// ─── Exercise Row ─────────────────────────────────────────────────────────────

function ExerciseRow({
  exercise,
  loggedSets,
  onToggle,
  onOpenLogger,
}: {
  exercise: Exercise;
  loggedSets: WorkoutSet[];
  onToggle: () => void;
  onOpenLogger: () => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const handleWatch = async () => {
    if (!exercise.videoUrl) return;
    const supported = await Linking.canOpenURL(exercise.videoUrl);
    if (supported) {
      await Linking.openURL(exercise.videoUrl);
    } else {
      Alert.alert('Cannot open URL', exercise.videoUrl);
    }
  };

  const logCount = loggedSets.length;

  const trailing = (
    <View style={styles.exerciseTrailing}>
      {exercise.videoUrl ? (
        <TouchableOpacity
          style={styles.watchBtn}
          onPress={handleWatch}
          activeOpacity={0.75}
          accessibilityRole="button"
          accessibilityLabel={`Watch tutorial for ${exercise.name}`}
        >
          <Text style={styles.watchBtnLabel}>Watch</Text>
        </TouchableOpacity>
      ) : null}
      <TouchableOpacity
        style={[styles.logSetsBtn, logCount > 0 && styles.logSetsBtnActive]}
        onPress={onOpenLogger}
        activeOpacity={0.75}
        accessibilityLabel={`Log sets for ${exercise.name}`}
        accessibilityRole="button"
      >
        <Ionicons
          name="barbell-outline"
          size={13}
          color={logCount > 0 ? colors.sageDeep : colors.textMuted}
        />
        <Text style={[styles.logSetsBtnLabel, logCount > 0 && styles.logSetsBtnLabelActive]}>
          {logCount > 0 ? `${logCount} set${logCount > 1 ? 's' : ''}` : 'Log sets'}
        </Text>
      </TouchableOpacity>
    </View>
  );

  return (
    <Row
      leading={
        <CircleCheck
          checked={exercise.completed}
          onToggle={onToggle}
          accessibilityLabel={`Mark ${exercise.name} ${exercise.completed ? 'incomplete' : 'complete'}`}
        />
      }
      title={exercise.name}
      subtitle={`${exercise.sets} sets × ${exercise.reps} reps`}
      trailing={trailing}
      style={[
        styles.exerciseRowInCard,
        exercise.completed && styles.exerciseRowDone,
      ]}
    />
  );
}

function UnreadableNotice({
  resetLabel,
  onReset,
}: {
  resetLabel: string;
  onReset: () => void;
}) {
  const styles = useStyles();
  return (
    <View>
      <Text style={styles.noExercisesHint}>This day's data can't be read</Text>
      <Button
        title="Reset this day"
        variant="ghost"
        accessibilityLabel={resetLabel}
        onPress={onReset}
      />
    </View>
  );
}

// ─── Hammer Section ───────────────────────────────────────────────────────────

function HammerSection({
  entry,
  workoutSets,
  onExerciseToggle,
  onSessionToggle,
  onOpenLogger,
  onResetUnreadable,
  attendanceOnly,
}: {
  entry: DailyLogEntry;
  workoutSets: Record<string, WorkoutSet[]>;
  onExerciseToggle: (id: string, value: boolean) => void;
  onSessionToggle: () => void;
  onOpenLogger: (exerciseName: string) => void;
  onResetUnreadable: () => void;
  attendanceOnly: boolean;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const doneCount = entry.exercises.filter((e) => e.completed).length;
  const total = entry.exercises.length;
  const allDone = total > 0 && doneCount === total;
  const totalSetsLogged = Object.values(workoutSets).reduce((s, arr) => s + arr.length, 0);

  return (
    <View style={styles.section}>
      {/* Section header card */}
      <Card style={styles.sectionHeaderCard}>
        <View style={styles.sectionHeaderRow}>
          <IconChip
            icon={<Ionicons name="barbell-outline" size={20} color={colors.sageDeep} />}
            accent="sage"
          />
          <View style={styles.sectionHeaderText}>
            <Text style={styles.sectionLabel}>HAMMER MULTI-GYM</Text>
            {!attendanceOnly && <Text style={styles.sectionSub}>{entry.hammer_task}</Text>}
          </View>
          {!attendanceOnly && (
            <View style={styles.hammerPillGroup}>
              {total > 0 && (
                <Pill
                  label={`${doneCount}/${total}`}
                  accent={allDone ? 'sage' : 'gold'}
                />
              )}
              {totalSetsLogged > 0 && (
                <Pill
                  label={`${totalSetsLogged} logged`}
                  accent="sage"
                />
              )}
            </View>
          )}
        </View>
      </Card>

      {/* Exercise list */}
      {attendanceOnly ? null : entry.unreadable?.includes('exercises') ? (
        <UnreadableNotice resetLabel="Reset this day's exercises" onReset={onResetUnreadable} />
      ) : entry.exercises.length > 0 ? (
        <Card style={styles.exerciseListCard}>
          {entry.exercises.map((ex, idx) => (
            <React.Fragment key={ex.id}>
              <ExerciseRow
                exercise={ex}
                loggedSets={workoutSets[ex.name] ?? []}
                onToggle={() => onExerciseToggle(ex.id, !ex.completed)}
                onOpenLogger={() => onOpenLogger(ex.name)}
              />
              {idx < entry.exercises.length - 1 && (
                <View style={styles.exerciseDivider} />
              )}
            </React.Fragment>
          ))}
        </Card>
      ) : (
        <Text style={styles.noExercisesHint}>
          No individual exercises configured — use the Template Editor to add them.
        </Text>
      )}

      {/* Session-level completion */}
      <CircleCheck
        checked={entry.hammer_completed}
        label={attendanceOnly ? 'Went to the gym' : 'Mark full gym session complete'}
        onToggle={onSessionToggle}
      />
    </View>
  );
}

// ─── Main Screen ──────────────────────────────────────────────────────────────

export default function DashboardScreen() {
  const styles = useStyles();
  const { colors } = useTheme();
  const [entry, setEntry] = useState<DailyLogEntry | null>(null);
  const [todaysMeals, setTodaysMeals] = useState<MealPlanWithRecipe[]>([]);
  const [todaysEntries, setTodaysEntries] = useState<FoodLogEntry[]>([]);
  const [quickAdd, setQuickAdd] = useState<{ entry: FoodLogEntry | null } | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<'initial' | 'refresh' | null>(null);

  // Mirrors `todaysMeals` synchronously (#330). handleToggleMeal reads this
  // instead of a render-closure value: React applies setState updates on its
  // own schedule, so a second tap issued before the first has re-rendered
  // must not derive its "new" value from a stale render (the #313
  // stale-closure bug). This assignment runs every render, picking up any
  // DB-truth reload from loadToday(); handleToggleMeal also writes it
  // eagerly and synchronously so a same-tick second tap sees the first
  // tap's optimistic result immediately.
  const todaysMealsRef = useRef<MealPlanWithRecipe[]>(todaysMeals);
  todaysMealsRef.current = todaysMeals;

  // New features state
  const [weightInput, setWeightInput] = useState('');
  const [isExtraModalVisible, setExtraModalVisible] = useState(false);

  // Hydration state
  const [waterMl, setWaterMl] = useState(0);
  const [hydrationGoal, setHydrationGoal] = useState(2000);

  // Measurements state
  const [measurementsModalVisible, setMeasurementsModalVisible] = useState(false);
  const [latestMeasurements, setLatestMeasurements] = useState<LatestMeasurements | null>(null);

  // Workout set logging state (#285)
  // workoutSets maps exercise name -> sets logged today
  const [gymMode, setGymMode] = useState<GymTrackingMode>('full');
  const [workoutSets, setWorkoutSets] = useState<Record<string, WorkoutSet[]>>({});
  // activeSetLogger holds the exercise name currently open in the logger modal, or null
  const [activeSetLogger, setActiveSetLogger] = useState<string | null>(null);

  const today = toISODate();

  // Forces a re-render with a fresh `today` whenever a focus/AppState
  // trigger fires, independent of whether the reload that follows below
  // succeeds or fails (#304 round 2). A failed `loadToday` makes no state
  // change of its own (`setLoading(false)` is a same-value no-op on a
  // non-first load), so without this nothing would re-render, and every
  // handler below would keep closing over yesterday's `today` until some
  // later trigger happened to succeed -- exactly the silent wrong-day write
  // #304 exists to kill. `today` itself stays the single per-render
  // `toISODate()` above; this piece of state is never read, only written,
  // purely to make React re-render. Because `useState`'s setter bails out
  // on a same-value update, an ordinary same-day focus/active event costs
  // no extra render.
  const [, setDayKeyTick] = useState(() => toISODate());

  // Tracks whether the screen has completed its first load. Several handlers
  // below call loadToday() again as an error-recovery reload (e.g.
  // handleToggle's catch). Only the very first load should show the
  // full-screen spinner (`if (loading) return <ActivityIndicator />` unmounts
  // this whole subtree, including any open modal) -- a background reload
  // must not do that, or it silently wipes out in-progress state in any
  // mounted child, such as text being typed in the measurements modal (#325).
  const hasLoadedOnceRef = useRef(false);

  // mountedRef reflects the component's real lifetime; it is cleared only on
  // true unmount below -- NOT on blur, which also runs the focus effect's
  // cleanup (the #312 lesson: don't conflate the two).
  const mountedRef = useRef(true);
  useEffect(() => {
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // runIdRef guards against overlapping loads (the #312/#329 pattern, also
  // used by MealPrepScreen): bumped at the start of every loadToday() call,
  // and again when the focus effect's cleanup runs (i.e. on blur). A load
  // only commits its results if it is still the current run when it
  // resolves, so a stale in-flight load -- whether superseded by a newer
  // load or abandoned via blur -- can never clobber newer state.
  const runIdRef = useRef(0);

  const loadToday = useCallback(async () => {
    const runId = ++runIdRef.current;
    // Read the date at call time, not the outer per-render `today`
    // (#304 round 2): a focus/AppState trigger's own reload must land on
    // whatever day it is the moment it actually runs, without depending on
    // react-navigation re-invoking `useFocusEffect`'s callback when its
    // identity changes (it does in the real library, but this screen's own
    // tests deliberately don't model that, and correctness shouldn't lean
    // on it either).
    const date = toISODate();
    setLoadError(null);
    if (!hasLoadedOnceRef.current) {
      setLoading(true);
    }
    try {
      await syncRollingSchedule();
      const [data, meals, entries, water, goal, measurements, setsToday, mode] = await Promise.all([
        getLogByDate(date),
        getTodaysMealsWithRecipe(date),
        getFoodLogForDate(date),
        getWaterForDay(date),
        getHydrationGoal(),
        getLatestMeasurements(),
        getWorkoutSetsForDay(date),
        getGymTrackingMode(),
      ]);
      if (!mountedRef.current || runIdRef.current !== runId) return;

      setEntry(data);
      setGymMode(mode);
      setTodaysMeals(meals);
      setTodaysEntries(entries);
      setWaterMl(water);
      setHydrationGoal(goal);
      setLatestMeasurements(measurements);
      if (data?.body_weight) {
        setWeightInput(data.body_weight.toString());
      }

      // Group sets by exercise name for easy lookup in ExerciseRow
      const grouped: Record<string, WorkoutSet[]> = {};
      for (const s of setsToday) {
        if (!grouped[s.exercise]) grouped[s.exercise] = [];
        grouped[s.exercise].push(s);
      }
      setWorkoutSets(grouped);
      if (!hasLoadedOnceRef.current) void requestWeeklyReviewPermissionIfNeeded();
      hasLoadedOnceRef.current = true;
    } catch (err) {
      if (!mountedRef.current || runIdRef.current !== runId) return;
      console.error('DashboardScreen: loadToday error', err);
      setLoadError(hasLoadedOnceRef.current ? 'refresh' : 'initial');
    } finally {
      if (mountedRef.current && runIdRef.current === runId) {
        setLoading(false);
      }
    }
    // No `today`/date dependency: the date is read fresh at call time above,
    // so this callback's identity is stable across renders.
  }, []);

  // Reload on every focus (navigating back to Dashboard) -- this REPLACES
  // the old mount-only `useEffect(() => { loadToday(); }, [loadToday])`
  // rather than adding a second load: `useFocusEffect` also fires on the
  // screen's first focus, so keeping both would double-load on mount (#304).
  useFocusEffect(
    useCallback(() => {
      // Force a fresh `today` on this render pass regardless of how the
      // reload below turns out (#304 round 2 -- see setDayKeyTick above).
      setDayKeyTick(toISODate());
      loadToday();
      return () => {
        runIdRef.current++;
      };
    }, [loadToday])
  );

  // Reload when the app comes back to the foreground. The drawer keeps this
  // screen mounted indefinitely, so a focus effect alone misses the
  // overnight case: leaving the app open (or backgrounded) across local
  // midnight and returning never re-focuses Dashboard, so `today` and every
  // writer that closes over it silently stay on yesterday's date (#304).
  // Note: a screen that stays focused AND foregrounded across midnight still
  // gets no trigger -- that residual gap is accepted rather than adding a
  // timer.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        // Force a fresh `today` regardless of how the reload turns out
        // (#304 round 2 -- see setDayKeyTick above).
        setDayKeyTick(toISODate());
        loadToday();
      }
    });
    return () => {
      subscription.remove();
    };
  }, [loadToday]);

  const reloadTodaysEntries = async () => {
    try {
      setTodaysEntries(await getFoodLogForDate(toISODate()));
    } catch (err) {
      console.error('DashboardScreen: getFoodLogForDate error', err);
      setLoadError('refresh');
    }
  };

  const handleToggle = async (
    field: 'walk_completed' | 'hammer_completed' | 'fasting_completed'
  ) => {
    if (!entry) return;
    const newValue = !entry[field];
    setEntry((prev) => (prev ? { ...prev, [field]: newValue } : prev));
    try {
      await upsertLogField(today, field, newValue);
    } catch (err) {
      console.error('upsertLogField error', err);
      loadToday();
      reportSaveFailure();
    }
  };

  const resetInFlightRef = useRef(false);

  const resetCorruptDay = async (date: string, column: CorruptJsonColumn) => {
    if (resetInFlightRef.current) return;
    resetInFlightRef.current = true;
    try {
      try {
        await resetCorruptDayColumn(date, column);
      } catch (err) {
        console.error('resetCorruptDayColumn error', err);
        Alert.alert('Reset failed', 'This day could not be reset. Nothing was changed.');
      }
      await loadToday();
    } finally {
      resetInFlightRef.current = false;
    }
  };

  const offerCorruptDayReset = (err: CorruptJsonError) => {
    const what =
      err.column === 'exercises'
        ? 'The exercise list for this day is stored in a form the app cannot read, so your change was not saved. Reset this day replaces it with the exercises from your template, all unchecked.'
        : 'The additional workouts for this day are stored in a form the app cannot read, so your change was not saved. Reset this day replaces them with an empty list.';
    Alert.alert('Cannot save: unreadable data', `${what} The unreadable data is kept in your backups.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Reset this day',
        style: 'destructive',
        onPress: () => {
          void resetCorruptDay(err.date, err.column);
        },
      },
    ]);
  };

  const handleExerciseToggle = async (exerciseId: string, value: boolean) => {
    if (!entry) return;
    setEntry((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        exercises: prev.exercises.map((ex) =>
          ex.id === exerciseId ? { ...ex, completed: value } : ex
        ),
      };
    });
    try {
      await upsertExerciseCompleted(today, exerciseId, value);
    } catch (err) {
      console.error('upsertExerciseCompleted error', err);
      loadToday();
      if (err instanceof CorruptJsonError) offerCorruptDayReset(err);
      else reportSaveFailure();
    }
  };

  const handleSaveWeight = async () => {
    const trimmed = weightInput.trim();
    if (trimmed === '') {
      Alert.alert('Invalid Weight', 'Enter a weight before saving');
      return;
    }
    // A comma decimal separator ("78,4") is plausible input here: the
    // numeric/decimal-pad keyboard's separator key is locale-aware, and
    // fr-CH / it-CH (both official Swiss locales) use a comma.
    const val = Number(trimmed.replace(',', '.'));
    if (isNaN(val)) {
      Alert.alert('Invalid Weight', 'Please enter a valid number');
      return;
    }
    if (val < 20 || val > 400) {
      Alert.alert('Invalid Weight', 'Enter a weight between 20 and 400 kg');
      return;
    }
    try {
      await upsertBodyWeight(today, val);
      setEntry((prev) => (prev ? { ...prev, body_weight: val } : prev));
    } catch (err) {
      console.error('upsertBodyWeight error', err);
      Alert.alert('Error', 'Failed to save weight.');
    }
  };

  const handleAddExtraWorkout = async (workout: {
    id: string;
    name: string;
    muscle_group: string;
    sets: string;
    reps: string;
    completed: boolean;
  }) => {
    setEntry((prev) =>
      prev ? { ...prev, additional_workouts: [...(prev.additional_workouts || []), workout] } : prev
    );
    try {
      await addAdditionalWorkout(today, workout);
    } catch (err) {
      console.error('addAdditionalWorkout error', err);
      loadToday();
      if (err instanceof CorruptJsonError) offerCorruptDayReset(err);
      else reportSaveFailure();
    }
  };

  const handleToggleExtraWorkout = async (id: string) => {
    setEntry((prev) =>
      prev
        ? {
            ...prev,
            additional_workouts: (prev.additional_workouts || []).map((w) =>
              w.id === id ? { ...w, completed: !w.completed } : w
            ),
          }
        : prev
    );
    try {
      await toggleAdditionalWorkout(today, id);
    } catch (err) {
      console.error('toggleAdditionalWorkout error', err);
      loadToday();
      if (err instanceof CorruptJsonError) offerCorruptDayReset(err);
      else reportSaveFailure();
    }
  };

  const handleToggleMeal = async (planId: number) => {
    const meal = todaysMealsRef.current.find((m) => m.id === planId);
    if (!meal) return;
    const newValue = !meal.is_consumed;
    const next = todaysMealsRef.current.map((m) =>
      m.id === planId ? { ...m, is_consumed: newValue } : m
    );
    todaysMealsRef.current = next;
    setTodaysMeals(next);
    try {
      await toggleMealConsumed(planId, newValue);
    } catch (err) {
      console.error('toggleMeal error', err);
      loadToday();
      reportSaveFailure();
    }
  };

  // ── Hydration handlers ────────────────────────────────────────────────────────

  const handleAddWater = async (ml: number) => {
    try {
      await addWater(today, ml);
      setWaterMl((prev) => Math.max(0, prev + ml));
    } catch (err) {
      console.error('addWater error', err);
      reportSaveFailure();
    }
  };

  // ── Measurement handlers ──────────────────────────────────────────────────────

  const handleSaveMeasurements = async (fields: MeasurementFields): Promise<boolean> => {
    try {
      await logBodyMeasurement(today, fields);
    } catch (err) {
      console.error('logBodyMeasurement error', err);
      Alert.alert('Error', 'Failed to save your measurements. Please try again.');
      return false;
    }
    try {
      const updated = await getLatestMeasurements();
      setLatestMeasurements(updated);
    } catch (err) {
      console.error('getLatestMeasurements error', err);
      setLoadError('refresh');
    }
    return true;
  };

  // ── Workout set logging handlers (#285) ──────────────────────────────────────

  const handleLogSet = async (
    exerciseName: string,
    reps: number,
    weightKg: number,
    setType?: 'warmup'
  ): Promise<boolean> => {
    try {
      await logWorkoutSet(
        today,
        exerciseName,
        setType ? { reps, weightKg, setType } : { reps, weightKg }
      );
    } catch (err) {
      console.error('logWorkoutSet error', err);
      Alert.alert('Error', 'Failed to save your set. Please try again.');
      return false;
    }
    try {
      const updated = await getWorkoutSetsForDay(today);
      const grouped: Record<string, WorkoutSet[]> = {};
      for (const s of updated) {
        if (!grouped[s.exercise]) grouped[s.exercise] = [];
        grouped[s.exercise].push(s);
      }
      setWorkoutSets(grouped);
    } catch (err) {
      console.error('getWorkoutSetsForDay error', err);
      setLoadError('refresh');
    }
    return true;
  };

  const handleDeleteSet = async (setId: number) => {
    try {
      await deleteWorkoutSet(setId);
    } catch (err) {
      console.error('deleteWorkoutSet error', err);
      reportSaveFailure();
      return;
    }
    try {
      const updated = await getWorkoutSetsForDay(today);
      const grouped: Record<string, WorkoutSet[]> = {};
      for (const s of updated) {
        if (!grouped[s.exercise]) grouped[s.exercise] = [];
        grouped[s.exercise].push(s);
      }
      setWorkoutSets(grouped);
    } catch (err) {
      console.error('getWorkoutSetsForDay error', err);
      setLoadError('refresh');
    }
  };

  // ── Helpers ──────────────────────────────────────────────────────────────────

  const formatDate = () =>
    new Date().toLocaleDateString('en-GB', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
    });

  const completionCount = () => {
    if (!entry) return 0;
    return (
      (entry.walk_completed ? 1 : 0) +
      (entry.hammer_completed ? 1 : 0) +
      (entry.fasting_completed ? 1 : 0)
    );
  };

  const completionProgress = () => (entry ? completionCount() / 3 : 0);

  // ── Render ───────────────────────────────────────────────────────────────────

  if (loading) {
    return (
      <View style={styles.centred}>
        <ActivityIndicator size="large" color={colors.sage} />
        <Text style={styles.loadingText}>Syncing schedule…</Text>
      </View>
    );
  }

  if (loadError && !entry) {
    return (
      <View style={styles.centred}>
        <LoadErrorView variant="screen" title="Couldn't load today" onRetry={loadToday} />
      </View>
    );
  }

  if (!entry) {
    return (
      <View style={styles.centred}>
        <Text style={styles.loadingText}>
          No entry for today — try reopening the app.
        </Text>
      </View>
    );
  }

  const progress = completionProgress();
  const count = completionCount();
  const isAllDone = progress === 1;

  return (
    <View style={styles.container}>
      {/* ── Hero day card ────────────────────────────────────────────────── */}
      <View style={styles.hero}>
        <View style={styles.heroLeft}>
          <Text style={styles.headerDate}>{formatDate()}</Text>
          <Text style={styles.headerTitle}>
            {isAllDone ? 'All done today!' : "Today's Training"}
          </Text>
          {entry.is_meal_prep_day && (
            <View style={styles.mealPrepPill}>
              <Text style={styles.mealPrepPillText}>Meal Prep Day</Text>
            </View>
          )}
        </View>
        <View style={styles.heroRight}>
          <Text style={styles.heroCount}>{count}</Text>
          <Text style={styles.heroCountLabel}>of 3</Text>
        </View>
      </View>

      {/* ── Progress bar ─────────────────────────────────────────────────── */}
      <View style={styles.progressContainer}>
        <ProgressBar
          progress={progress}
          height={8}
          accessibilityLabel={`Daily progress: ${count} of 3 tasks complete`}
        />
        <Text style={styles.progressLabel}>
          {count} / 3 tasks complete
        </Text>
      </View>

      {/* ── Rest day banner ───────────────────────────────────────────────── */}
      {entry.is_rest_day && gymMode === 'full' && (
        <View style={styles.restBanner}>
          <Text style={styles.restBannerText}>
            Rest / Recovery Day — lighter weights, focus on form
          </Text>
        </View>
      )}

      {loadError && <LoadErrorView variant="banner" onRetry={loadToday} />}

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* ── Walking task ─────────────────────────────────────────────────── */}
        <View style={styles.section}>
          <Card style={styles.sectionHeaderCard}>
            <View style={styles.sectionHeaderRow}>
              <IconChip
                icon={<Ionicons name="walk-outline" size={20} color={colors.skyDeep} />}
                accent="sky"
              />
              <View style={styles.sectionHeaderText}>
                <Text style={styles.sectionLabel}>WALKING</Text>
                <Text style={styles.sectionSub}>{entry.walking_task}</Text>
              </View>
            </View>
          </Card>
          <CircleCheck
            checked={entry.walk_completed}
            label="Walk completed"
            onToggle={() => handleToggle('walk_completed')}
          />
        </View>

        {/* ── Hammer / Gym task ────────────────────────────────────────────── */}
        <HammerSection
          entry={entry}
          workoutSets={workoutSets}
          onExerciseToggle={handleExerciseToggle}
          onSessionToggle={() => handleToggle('hammer_completed')}
          onOpenLogger={(name) => setActiveSetLogger(name)}
          onResetUnreadable={() => void resetCorruptDay(entry.date, 'exercises')}
          attendanceOnly={gymMode === 'attendance'}
        />

        {/* ── Intermittent fasting ─────────────────────────────────────────── */}
        <View style={styles.section}>
          <Card style={styles.sectionHeaderCard}>
            <View style={styles.sectionHeaderRow}>
              <IconChip
                icon={<Ionicons name="time-outline" size={20} color={colors.goldDeep} />}
                accent="gold"
              />
              <View style={styles.sectionHeaderText}>
                <Text style={styles.sectionLabel}>INTERMITTENT FASTING</Text>
                <Text style={styles.sectionSub}>
                  16:8 protocol — eating window: 12 pm → 8 pm
                </Text>
              </View>
            </View>
          </Card>
          <CircleCheck
            checked={entry.fasting_completed}
            label="Fasting window completed"
            onToggle={() => handleToggle('fasting_completed')}
          />
        </View>

        {/* ── Today's Meals ───────────────────────────────────────────────── */}
        <View style={styles.section}>
          <Card style={styles.sectionHeaderCard}>
            <View style={styles.sectionHeaderRow}>
              <IconChip
                icon={<Ionicons name="restaurant-outline" size={20} color={colors.clayDeep} />}
                accent="clay"
              />
              <View style={styles.sectionHeaderText}>
                <Text style={styles.sectionLabel}>TODAY'S MEAL PLAN</Text>
                <Text style={styles.sectionSub}>Your configured meals for today</Text>
              </View>
            </View>
          </Card>
          {todaysMeals.length > 0 ? (
            todaysMeals.map((meal) => (
              <Row
                key={meal.id}
                leading={
                  <CircleCheck
                    checked={meal.is_consumed}
                    onToggle={() => handleToggleMeal(meal.id)}
                    accessibilityLabel={`Mark ${meal.recipe?.title ?? meal.meal_type} ${meal.is_consumed ? 'not consumed' : 'consumed'}`}
                  />
                }
                title={
                  meal.recipe?.title
                    ? `${meal.meal_type}: ${meal.recipe.title}`
                    : `${meal.meal_type}: Unknown`
                }
                subtitle={
                  meal.recipe
                    ? `${meal.recipe.calories} kcal · ${meal.recipe.protein}g protein`
                    : undefined
                }
                dimmed={meal.is_consumed}
              />
            ))
          ) : (
            <Text style={styles.emptyHint}>No meals planned for today.</Text>
          )}
          {todaysEntries.map((item) => {
            const title = item.label ?? 'Quick add';
            return (
              <TouchableOpacity
                key={item.id}
                onPress={() => setQuickAdd({ entry: item })}
                activeOpacity={0.75}
                accessibilityRole="button"
                accessibilityLabel={`Edit ${title}`}
              >
                <Row title={title} subtitle={formatEntrySummary(item)} />
              </TouchableOpacity>
            );
          })}
          <Button title="+ Quick add" variant="ghost" onPress={() => setQuickAdd({ entry: null })} />
        </View>

        {/* ── Body Weight Logging ──────────────────────────────────────────── */}
        <View style={styles.section}>
          <Card style={styles.weightCard}>
            <View style={styles.sectionHeaderRow}>
              <IconChip
                icon={<Ionicons name="scale-outline" size={20} color={colors.sageDeep} />}
                accent="sage"
              />
              <View style={styles.weightContent}>
                <Text style={styles.sectionLabel}>BODY WEIGHT</Text>
                <TextInput
                  style={styles.weightInput}
                  placeholder="0.0"
                  placeholderTextColor={colors.textMuted}
                  keyboardType="numeric"
                  value={weightInput}
                  onChangeText={setWeightInput}
                  onSubmitEditing={handleSaveWeight}
                  returnKeyType="done"
                />
              </View>
              <TouchableOpacity
                style={styles.weightLogBtn}
                onPress={handleSaveWeight}
                activeOpacity={0.75}
                accessibilityRole="button"
                accessibilityLabel="Log body weight"
              >
                <Text style={styles.weightLogBtnText}>Log</Text>
              </TouchableOpacity>
            </View>
          </Card>
        </View>

        {/* ── Hydration ────────────────────────────────────────────────────── */}
        <View style={styles.section}>
          <Card style={styles.sectionHeaderCard}>
            <View style={styles.sectionHeaderRow}>
              <IconChip
                icon={<Ionicons name="water-outline" size={20} color={colors.skyDeep} />}
                accent="sky"
              />
              <View style={styles.sectionHeaderText}>
                <Text style={styles.sectionLabel}>HYDRATION</Text>
                <Text style={styles.sectionSub}>
                  {waterMl} / {hydrationGoal} ml today
                </Text>
              </View>
              <Pill
                label={waterMl >= hydrationGoal ? 'Goal met' : `${Math.round((waterMl / hydrationGoal) * 100)}%`}
                accent={waterMl >= hydrationGoal ? 'sage' : 'sky'}
              />
            </View>
            <ProgressBar
              progress={Math.min(1, waterMl / Math.max(1, hydrationGoal))}
              height={6}
              style={styles.hydrationBar}
              accessibilityLabel={`Hydration: ${waterMl} of ${hydrationGoal} ml`}
            />
            <View style={styles.hydrationButtons}>
              <TouchableOpacity
                style={styles.hydrationBtn}
                onPress={() => handleAddWater(250)}
                activeOpacity={0.75}
                accessibilityLabel="Add 250 ml"
                accessibilityRole="button"
              >
                <Ionicons name="add-outline" size={14} color={colors.skyDeep} />
                <Text style={styles.hydrationBtnLabel}>+250 ml</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.hydrationBtn}
                onPress={() => handleAddWater(500)}
                activeOpacity={0.75}
                accessibilityLabel="Add 500 ml"
                accessibilityRole="button"
              >
                <Ionicons name="add-outline" size={14} color={colors.skyDeep} />
                <Text style={styles.hydrationBtnLabel}>+500 ml</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.hydrationBtn, styles.hydrationBtnUndo]}
                onPress={() => handleAddWater(-250)}
                activeOpacity={0.75}
                accessibilityLabel="Remove 250 ml"
                accessibilityRole="button"
              >
                <Ionicons name="remove-outline" size={14} color={colors.textMuted} />
                <Text style={[styles.hydrationBtnLabel, styles.hydrationBtnUndoLabel]}>-250 ml</Text>
              </TouchableOpacity>
            </View>
          </Card>
        </View>

        {/* ── Body Measurements ────────────────────────────────────────────── */}
        <View style={styles.section}>
          <Card style={styles.sectionHeaderCard}>
            <View style={styles.sectionHeaderRow}>
              <IconChip
                icon={<Ionicons name="body-outline" size={20} color={colors.clayDeep} />}
                accent="clay"
              />
              <View style={styles.sectionHeaderText}>
                <Text style={styles.sectionLabel}>MEASUREMENTS</Text>
                {!latestMeasurements && (
                  <Text style={styles.sectionSub}>No measurements logged yet</Text>
                )}
              </View>
              <TouchableOpacity
                style={styles.measureLogBtn}
                onPress={() => setMeasurementsModalVisible(true)}
                activeOpacity={0.75}
                accessibilityLabel="Log measurements"
                accessibilityRole="button"
              >
                <Ionicons name="add-outline" size={16} color={colors.clayDeep} />
                <Text style={styles.measureLogBtnLabel}>Log</Text>
              </TouchableOpacity>
            </View>
            {latestMeasurements && (
              <View style={styles.measurementPills}>
                {MEASUREMENT_PILLS.map(({ field, label }) => {
                  const measurement = latestMeasurements[field];
                  if (!measurement) return null;
                  return (
                    <View key={field} style={styles.measurePill}>
                      <Text style={styles.measurePillLabel}>{label}</Text>
                      <Text style={styles.measurePillValue}>{measurement.value} cm</Text>
                      <Text style={styles.measurePillDate}>{measurement.date}</Text>
                    </View>
                  );
                })}
              </View>
            )}
          </Card>
        </View>

        {/* ── Extra Workouts ───────────────────────────────────────────────── */}
        <View style={styles.section}>
          <Text style={styles.extraWorkoutsTitle}>Bonuses / Ad-hoc</Text>

          {entry.unreadable?.includes('additional_workouts') && (
            <UnreadableNotice
              resetLabel="Reset this day's extra workouts"
              onReset={() => void resetCorruptDay(entry.date, 'additional_workouts')}
            />
          )}

          {(entry.additional_workouts || []).map((aw) => (
            <Row
              key={aw.id}
              leading={
                <CircleCheck
                  checked={aw.completed}
                  onToggle={() => handleToggleExtraWorkout(aw.id)}
                  accessibilityLabel={`Mark ${aw.name} ${aw.completed ? 'incomplete' : 'complete'}`}
                />
              }
              title={aw.name}
              subtitle={
                aw.muscle_group
                  ? `${aw.muscle_group} · ${aw.sets} sets × ${aw.reps} reps`
                  : undefined
              }
              dimmed={aw.completed}
            />
          ))}

          <Button
            title="+ Add Extra Workout"
            variant="ghost"
            onPress={() => setExtraModalVisible(true)}
          />
        </View>

        <View style={{ height: Spacing.xl }} />
      </ScrollView>

      {/* ── Add Extra Workout Modal ──────────────────────────────────────── */}
      <BioForceModal
        isVisible={isExtraModalVisible}
        onClose={() => setExtraModalVisible(false)}
        onAddWorkout={handleAddExtraWorkout}
      />

      <QuickAddSheet
        visible={quickAdd !== null}
        today={today}
        entry={quickAdd?.entry ?? null}
        onClose={() => setQuickAdd(null)}
        onChanged={() => void reloadTodaysEntries()}
      />

      {/* ── Body Measurements Modal ──────────────────────────────────────── */}
      {measurementsModalVisible && (
        <MeasurementsModal
          visible={measurementsModalVisible}
          onClose={() => setMeasurementsModalVisible(false)}
          onSave={handleSaveMeasurements}
          latest={latestMeasurements}
        />
      )}

      {/* ── Set Logger Modal (#285) ──────────────────────────────────────── */}
      {activeSetLogger !== null && (
        <SetLoggerModal
          exerciseName={activeSetLogger}
          sets={workoutSets[activeSetLogger] ?? []}
          today={today}
          onClose={() => setActiveSetLogger(null)}
          onAddSet={(reps, weightKg, setType) =>
            handleLogSet(activeSetLogger, reps, weightKg, setType)
          }
          onDeleteSet={handleDeleteSet}
        />
      )}
    </View>
  );
}

// ─── Body Measurements Modal ──────────────────────────────────────────────────

const MEASUREMENT_PILLS: { field: keyof LatestMeasurements; label: string }[] = [
  { field: 'waist_cm', label: 'Waist' },
  { field: 'chest_cm', label: 'Chest' },
  { field: 'hips_cm', label: 'Hips' },
  { field: 'thigh_cm', label: 'Thigh' },
  { field: 'arm_cm', label: 'Arm' },
];

/** Valid cm range per measurement field. */
const MEASUREMENT_RANGES = {
  waist_cm: [40, 200],
  chest_cm: [40, 200],
  hips_cm: [40, 200],
  thigh_cm: [20, 100],
  arm_cm: [15, 70],
} as const;

type MeasurementKey = keyof typeof MEASUREMENT_RANGES;

type MeasurementFields = Partial<Record<MeasurementKey, number>>;

/**
 * Parse one measurement field's raw text. Blank is not an error and yields
 * `value: undefined`, as does an invalid entry, which also sets `isError`.
 */
function parseMeasurementField(
  raw: string,
  key: MeasurementKey
): { value: number | undefined; isError: boolean } {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return { value: undefined, isError: false };
  }
  const [min, max] = MEASUREMENT_RANGES[key];
  const parsed = Number(trimmed.replace(',', '.'));
  if (Number.isNaN(parsed) || parsed < min || parsed > max) {
    return { value: undefined, isError: true };
  }
  return { value: parsed, isError: false };
}

function MeasurementsModal({
  visible,
  onClose,
  onSave,
  latest,
}: {
  visible: boolean;
  onClose: () => void;
  onSave: (fields: MeasurementFields) => Promise<boolean>;
  latest: LatestMeasurements | null;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [waist, setWaist] = useState('');
  const [chest, setChest] = useState('');
  const [hips, setHips] = useState('');
  const [thigh, setThigh] = useState('');
  const [arm, setArm] = useState('');
  const savingRef = useRef(false);

  const waistResult = parseMeasurementField(waist, 'waist_cm');
  const chestResult = parseMeasurementField(chest, 'chest_cm');
  const hipsResult = parseMeasurementField(hips, 'hips_cm');
  const thighResult = parseMeasurementField(thigh, 'thigh_cm');
  const armResult = parseMeasurementField(arm, 'arm_cm');

  const fieldResults = {
    waist_cm: waistResult,
    chest_cm: chestResult,
    hips_cm: hipsResult,
    thigh_cm: thighResult,
    arm_cm: armResult,
  };

  const handleSave = async () => {
    if (savingRef.current) return;
    const keys = Object.keys(fieldResults) as MeasurementKey[];
    const hasError = keys.some((k) => fieldResults[k].isError);
    const hasValue = keys.some((k) => fieldResults[k].value !== undefined);

    if (hasValue) {
      savingRef.current = true;
      let saved: boolean;
      try {
        saved = await onSave({
          waist_cm: waistResult.value,
          chest_cm: chestResult.value,
          hips_cm: hipsResult.value,
          thigh_cm: thighResult.value,
          arm_cm: armResult.value,
        });
      } finally {
        savingRef.current = false;
      }
      if (!saved) return;
    }

    if (!hasError) {
      onClose();
    }
  };

  const fields = [
    { key: 'waist_cm' as const, label: 'Waist', value: waist, onChange: setWaist, result: waistResult, testID: 'measurement-waist-input' },
    { key: 'chest_cm' as const, label: 'Chest', value: chest, onChange: setChest, result: chestResult, testID: 'measurement-chest-input' },
    { key: 'hips_cm' as const, label: 'Hips', value: hips, onChange: setHips, result: hipsResult, testID: 'measurement-hips-input' },
    { key: 'thigh_cm' as const, label: 'Thigh', value: thigh, onChange: setThigh, result: thighResult, testID: 'measurement-thigh-input' },
    { key: 'arm_cm' as const, label: 'Arm', value: arm, onChange: setArm, result: armResult, testID: 'measurement-arm-input' },
  ];

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.modalOverlay}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.modalSheet}>
          <View style={styles.modalHandle} />
          <Text style={styles.modalTitle}>Body Measurements</Text>
          <Text style={styles.modalSubtitle}>Enter values in cm — leave a field blank to skip it</Text>
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.modalScroll}>
            {fields.map((field) => {
              const [min, max] = MEASUREMENT_RANGES[field.key];
              return (
                <View key={field.key} style={styles.measureField}>
                  <Text style={styles.measureFieldLabel}>{field.label} (cm)</Text>
                  <TextInput
                    testID={field.testID}
                    style={styles.measureFieldInput}
                    value={field.value}
                    onChangeText={field.onChange}
                    keyboardType="decimal-pad"
                    placeholder={latest?.[field.key] != null ? String(latest[field.key]?.value) : '—'}
                    placeholderTextColor={colors.textMuted}
                    returnKeyType="next"
                  />
                  {field.result.isError && (
                    <Text style={styles.measureFieldError}>
                      Enter {min}–{max} cm
                    </Text>
                  )}
                </View>
              );
            })}
          </ScrollView>
          <View style={styles.modalFooter}>
            <Button title="Cancel" variant="ghost" onPress={onClose} />
            <Button title="Save" variant="primary" onPress={handleSave} />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

// ─── Set Logger Modal (#285) ──────────────────────────────────────────────────

/**
 * SetLoggerModal — bottom-sheet modal for logging actual sets for one exercise.
 *
 * Shows today's already-logged sets with a delete affordance, and a simple
 * form to add a new set (reps + weight in kg), a set type toggle (working or
 * warm-up) and the last working set from an earlier session.  Weight starts
 * from today's last logged set, or empty if there is none.  Uses Verdure
 * tokens throughout; no emoji, outline Ionicons only.
 */
function SetLoggerModal({
  exerciseName,
  sets,
  today,
  onClose,
  onAddSet,
  onDeleteSet,
}: {
  exerciseName: string;
  sets: WorkoutSet[];
  today: string;
  onClose: () => void;
  onAddSet: (reps: number, weightKg: number, setType?: 'warmup') => Promise<boolean>;
  onDeleteSet: (id: number) => Promise<void>;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const lastSet = sets.length > 0 ? sets[sets.length - 1] : null;
  const [isWarmup, setIsWarmup] = useState(false);
  const [repsInput, setRepsInput] = useState('');
  const [weightInput, setWeightInput] = useState(
    lastSet ? String(lastSet.weight_kg) : ''
  );
  const [saving, setSaving] = useState(false);
  const addingRef = useRef(false);
  const [previous, setPrevious] = useState<WorkoutSet | null>(null);

  useEffect(() => {
    let cancelled = false;
    setPrevious(null);
    (async () => {
      try {
        const set = await getLastSetForExercise(exerciseName, today);
        if (!cancelled) setPrevious(set);
      } catch (err) {
        if (!cancelled) console.error('getLastSetForExercise error', err);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [exerciseName, today]);

  const daysAgo = previous ? daysBetween(previous.date, today) : 0;
  const when = daysAgo === 1 ? 'yesterday' : daysAgo > 1 ? `${daysAgo} days ago` : '';

  const handleAdd = async () => {
    const repsText = repsInput.trim();
    const weightText = weightInput.trim();
    const reps = repsText === '' ? NaN : Number(repsText.replace(',', '.'));
    const weight = weightText === '' ? NaN : Number(weightText.replace(',', '.'));
    if (!Number.isInteger(reps) || reps < 1 || reps > 100) {
      Alert.alert('Invalid reps', 'Enter a whole number of reps between 1 and 100.');
      return;
    }
    if (!Number.isFinite(weight) || weight < 0.5 || weight > 500) {
      Alert.alert('Invalid weight', 'Enter a weight between 0.5 and 500 kg.');
      return;
    }
    if (addingRef.current) return;
    addingRef.current = true;
    setSaving(true);
    try {
      if (await onAddSet(reps, weight, isWarmup ? 'warmup' : undefined)) setRepsInput('');
      // Keep weight for the next set (common UX pattern)
    } finally {
      addingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <Modal visible animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.modalOverlay}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.modalSheet}>
          <View style={styles.modalHandle} />

          {/* Header */}
          <View style={styles.setLoggerHeader}>
            <Ionicons name="barbell-outline" size={18} color={colors.sageDeep} importantForAccessibility="no-hide-descendants" />
            <Text style={styles.setLoggerTitle}>{exerciseName}</Text>
            <TouchableOpacity
              onPress={onClose}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              accessibilityRole="button"
              accessibilityLabel="Close set logger"
            >
              <Ionicons name="close-outline" size={22} color={colors.textMuted} importantForAccessibility="no-hide-descendants" />
            </TouchableOpacity>
          </View>
          <Text style={styles.setLoggerSubtitle}>Log actual sets — plan stays unchanged</Text>

          {/* Logged sets list */}
          {sets.length > 0 && (
            <View style={styles.setList}>
              <Text style={styles.setListHeading}>Today</Text>
              {sets.map((s, i) => (
                <View key={s.id} style={styles.setRow}>
                  <View style={styles.setIndexBadge}>
                    <Text style={styles.setIndexText}>{i + 1}</Text>
                  </View>
                  <Text style={styles.setDetail}>
                    {s.reps} reps @ {s.weight_kg} kg
                  </Text>
                  {s.set_type === 'warmup' && (
                    <Pill label="Warm-up" accent="gold" accessibilityLabel="Warm-up set" />
                  )}
                  <TouchableOpacity
                    onPress={() => onDeleteSet(s.id)}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    accessibilityLabel={`Remove set ${i + 1}`}
                    accessibilityRole="button"
                  >
                    <Ionicons name="trash-outline" size={16} color={colors.textMuted} />
                  </TouchableOpacity>
                </View>
              ))}
            </View>
          )}

          {/* Add a new set */}
          <View style={styles.setInputArea}>
            <Text style={styles.setInputHeading}>Add set</Text>
            <View style={styles.setTypeRow}>
              {([
                { label: 'Working', warmup: false },
                { label: 'Warm-up', warmup: true },
              ] as const).map(({ label, warmup }) => {
                const selected = isWarmup === warmup;
                return (
                  <TouchableOpacity
                    key={label}
                    style={[styles.setTypeSegment, selected && styles.setTypeSegmentSelected]}
                    onPress={() => setIsWarmup(warmup)}
                    activeOpacity={0.75}
                    accessibilityRole="radio"
                    accessibilityLabel={label}
                    accessibilityState={{ selected }}
                  >
                    <Text style={[styles.setTypeText, selected && styles.setTypeTextSelected]}>
                      {label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            {previous && (
              <TouchableOpacity
                onPress={() => {
                  setRepsInput(String(previous.reps));
                  setWeightInput(String(previous.weight_kg));
                }}
                activeOpacity={0.75}
                accessibilityRole="button"
                accessibilityLabel={`Use last time: ${previous.reps} reps at ${previous.weight_kg} kg${when ? `, ${when}` : ''}`}
              >
                <Text style={styles.lastTimeText}>
                  {`Last time: ${previous.weight_kg} kg × ${previous.reps}${when ? ` · ${when}` : ''}`}
                </Text>
              </TouchableOpacity>
            )}
            <View style={styles.setInputRow}>
              <View style={styles.setInputField}>
                <Text style={styles.setInputLabel}>Reps</Text>
                <TextInput
                  style={styles.setInput}
                  value={repsInput}
                  onChangeText={setRepsInput}
                  keyboardType="number-pad"
                  placeholder={previous ? String(previous.reps) : '—'}
                  placeholderTextColor={colors.textMuted}
                  returnKeyType="next"
                  selectTextOnFocus
                />
              </View>
              <View style={styles.setInputField}>
                <Text style={styles.setInputLabel}>Weight (kg)</Text>
                <TextInput
                  style={styles.setInput}
                  value={weightInput}
                  onChangeText={setWeightInput}
                  keyboardType="decimal-pad"
                  placeholder={previous ? String(previous.weight_kg) : '—'}
                  placeholderTextColor={colors.textMuted}
                  returnKeyType="done"
                  selectTextOnFocus
                />
              </View>
              <TouchableOpacity
                style={[styles.setAddBtn, saving && styles.setAddBtnDisabled]}
                onPress={handleAdd}
                disabled={saving}
                activeOpacity={0.75}
                accessibilityLabel="Add set"
                accessibilityRole="button"
              >
                <Ionicons name="add-outline" size={20} color={colors.textOnSage} />
              </TouchableOpacity>
            </View>
          </View>

          {/* Footer */}
          <View style={styles.setLoggerFooter}>
            <Button title="Done" variant="primary" onPress={onClose} />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const useStyles = makeStyles((colors) => ({
  container: { flex: 1, backgroundColor: colors.background },

  centred: {
    flex: 1,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.md,
  },
  loadingText: {
    color: colors.textSecondary,
    fontFamily: Typography.body,
    fontSize: Typography.sizes.md,
    textAlign: 'center',
    paddingHorizontal: Spacing.lg,
  },

  // ── Hero card ─────────────────────────────────────────────────────────────
  hero: {
    backgroundColor: colors.sageDeepFill,
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.lg,
    paddingBottom: Spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  heroLeft: {
    flex: 1,
    gap: Spacing.xs,
  },
  heroRight: {
    alignItems: 'center',
    marginLeft: Spacing.lg,
  },
  heroCount: {
    fontFamily: Typography.display,
    fontSize: Typography.sizes.hero,
    color: colors.textOnAccent,
    lineHeight: Typography.sizes.hero,
    letterSpacing: -1,
  },
  heroCountLabel: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.xs,
    color: colors.textOnAccentMuted,
    letterSpacing: 0.4,
  },

  // Header text (inside hero)
  headerDate: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.xs,
    color: colors.textOnAccentMuted,
    letterSpacing: 0.4,
  },
  headerTitle: {
    fontFamily: Typography.display,
    fontSize: Typography.sizes.xl,
    color: colors.textOnAccent,
    letterSpacing: -0.5,
    lineHeight: Typography.sizes.xl * 1.2,
  },
  mealPrepPill: {
    alignSelf: 'flex-start',
    backgroundColor: colors.fillOnAccent,
    borderRadius: Radius.full,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs,
    marginTop: Spacing.xs,
  },
  mealPrepPillText: {
    fontFamily: Typography.label,
    fontSize: Typography.sizes.xs,
    color: colors.textOnAccent,
    letterSpacing: Typography.letterSpacing.caps,
  },

  // ── Progress bar strip ────────────────────────────────────────────────────
  progressContainer: {
    backgroundColor: colors.surface,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    gap: Spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  progressLabel: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.xs,
    color: colors.textMuted,
  },

  // ── Rest banner ───────────────────────────────────────────────────────────
  restBanner: {
    backgroundColor: colors.skyTint,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
  },
  restBannerText: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.sm,
    color: colors.skyDeep,
  },

  // ── Scroll ────────────────────────────────────────────────────────────────
  scroll: { flex: 1 },
  scrollContent: {
    padding: Spacing.lg,
    gap: Spacing.md,
  },

  // ── Section ───────────────────────────────────────────────────────────────
  section: { gap: Spacing.sm },

  // ── Section header card ───────────────────────────────────────────────────
  sectionHeaderCard: {
    padding: Spacing.md,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.md,
  },
  sectionHeaderText: {
    flex: 1,
    gap: Spacing.xs,
    justifyContent: 'center',
  },
  sectionLabel: {
    fontFamily: Typography.label,
    fontSize: Typography.sizes.xs,
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 1.2,
  },
  sectionSub: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.sm,
    color: colors.textPrimary,
    lineHeight: Typography.sizes.sm * 1.45,
  },

  // ── Verdure circle checkbox ───────────────────────────────────────────────
  checkboxRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.md,
    backgroundColor: colors.surface,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  circleCheck: {
    width: 24,
    height: 24,
    borderRadius: Radius.full,
    borderWidth: 2,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },
  circleCheckDone: {
    backgroundColor: colors.sageFill,
    borderColor: colors.sageFill,
  },
  circleCheckMark: {
    color: colors.textOnSage,
    fontSize: 13,
    fontFamily: Typography.title,
    lineHeight: 16,
  },
  checkboxLabel: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.md,
    color: colors.textSecondary,
    flex: 1,
  },
  checkboxLabelChecked: {
    color: colors.textMuted,
    textDecorationLine: 'line-through',
  },

  // ── Exercise rows inside Card ─────────────────────────────────────────────
  exerciseListCard: {
    padding: 0,
    overflow: 'hidden',
  },
  exerciseRowInCard: {
    borderRadius: 0,
    minHeight: 48,
  },
  exerciseRowDone: {
    backgroundColor: colors.sageTint,
  },
  exerciseDivider: {
    height: 1,
    backgroundColor: colors.border,
    marginHorizontal: Spacing.lg,
  },

  // ── Watch tutorial button ─────────────────────────────────────────────────
  watchBtn: {
    backgroundColor: colors.sageTint,
    borderRadius: Radius.sm,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs,
    borderWidth: 1,
    borderColor: colors.border,
  },
  watchBtnLabel: {
    fontFamily: Typography.title,
    fontSize: Typography.sizes.xs,
    color: colors.sageDeep,
  },

  // ── No exercises hint ─────────────────────────────────────────────────────
  noExercisesHint: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.sm,
    color: colors.textMuted,
    fontStyle: 'italic',
    textAlign: 'center',
    paddingVertical: Spacing.md,
  },

  // ── Empty meal hint ───────────────────────────────────────────────────────
  emptyHint: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.sm,
    color: colors.textMuted,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },

  // ── Weight card ───────────────────────────────────────────────────────────
  weightCard: {
    padding: Spacing.md,
  },
  weightContent: {
    flex: 1,
    gap: Spacing.xs,
  },
  weightInput: {
    fontFamily: Typography.display,
    fontSize: Typography.sizes.xl,
    color: colors.textPrimary,
    letterSpacing: -0.5,
    padding: 0,
  },
  weightLogBtn: {
    backgroundColor: colors.sageTint,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    alignSelf: 'center',
  },
  weightLogBtnText: {
    fontFamily: Typography.title,
    fontSize: Typography.sizes.sm,
    color: colors.sageDeep,
  },

  // ── Extra workouts ────────────────────────────────────────────────────────
  extraWorkoutsTitle: {
    fontFamily: Typography.label,
    fontSize: Typography.sizes.xs,
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 1.2,
    paddingHorizontal: Spacing.xs,
    paddingBottom: Spacing.xs,
  },

  // ── Hydration ─────────────────────────────────────────────────────────────
  hydrationBar: {
    marginTop: Spacing.md,
  },
  hydrationButtons: {
    flexDirection: 'row',
    gap: Spacing.sm,
    marginTop: Spacing.md,
  },
  hydrationBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.xs,
    backgroundColor: colors.skyTint,
    borderRadius: Radius.sm,
    paddingVertical: Spacing.sm,
    borderWidth: 1,
    borderColor: colors.sky,
  },
  hydrationBtnLabel: {
    fontFamily: Typography.title,
    fontSize: Typography.sizes.xs,
    color: colors.skyDeep,
  },
  hydrationBtnUndo: {
    backgroundColor: colors.canvasSunken,
    borderColor: colors.line2,
  },
  hydrationBtnUndoLabel: {
    color: colors.textMuted,
  },

  // ── Measurements ──────────────────────────────────────────────────────────
  measureLogBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    backgroundColor: colors.clayTint,
    borderRadius: Radius.sm,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderWidth: 1,
    borderColor: colors.clay,
    alignSelf: 'center',
  },
  measureLogBtnLabel: {
    fontFamily: Typography.title,
    fontSize: Typography.sizes.xs,
    color: colors.clayDeep,
  },
  measurementPills: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
    marginTop: Spacing.md,
  },
  measurePill: {
    backgroundColor: colors.clayTint,
    borderRadius: Radius.sm,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    alignItems: 'center',
    minWidth: 64,
  },
  measurePillLabel: {
    fontFamily: Typography.label,
    fontSize: Typography.sizes.xs - 1,
    color: colors.clayDeep,
    textTransform: 'uppercase',
    letterSpacing: Typography.letterSpacing.caps,
  },
  measurePillValue: {
    fontFamily: Typography.title,
    fontSize: Typography.sizes.sm,
    color: colors.textPrimary,
    marginTop: 2,
  },
  measurePillDate: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.xs - 1,
    color: colors.textSecondary,
    marginTop: 2,
  },

  // ── Measurements modal ────────────────────────────────────────────────────
  modalOverlay: {
    flex: 1,
    backgroundColor: colors.scrimStrong,
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: Radius.xl,
    borderTopRightRadius: Radius.xl,
    paddingTop: Spacing.md,
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.xl,
    maxHeight: '75%',
  },
  modalHandle: {
    width: 36,
    height: 4,
    backgroundColor: colors.line2,
    borderRadius: Radius.full,
    alignSelf: 'center',
    marginBottom: Spacing.md,
  },
  modalTitle: {
    fontFamily: Typography.display,
    fontSize: Typography.sizes.xl,
    color: colors.textPrimary,
    letterSpacing: -0.5,
    marginBottom: Spacing.xs,
  },
  modalSubtitle: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.xs,
    color: colors.textMuted,
    marginBottom: Spacing.md,
  },
  modalScroll: {
    paddingBottom: Spacing.md,
  },
  modalFooter: {
    flexDirection: 'row',
    gap: Spacing.md,
    paddingTop: Spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  measureField: {
    gap: Spacing.xs,
    marginBottom: Spacing.md,
  },
  measureFieldLabel: {
    fontFamily: Typography.label,
    fontSize: Typography.sizes.xs,
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  measureFieldInput: {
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
  measureFieldError: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.xs,
    color: colors.danger,
    marginTop: Spacing.xs,
  },

  // ── Exercise row trailing area ─────────────────────────────────────────────
  exerciseTrailing: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    flexShrink: 0,
  },
  logSetsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    backgroundColor: colors.canvasSunken,
    borderRadius: Radius.sm,
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs,
    borderWidth: 1,
    borderColor: colors.line2,
  },
  logSetsBtnActive: {
    backgroundColor: colors.sageTint,
    borderColor: colors.sage,
  },
  logSetsBtnLabel: {
    fontFamily: Typography.title,
    fontSize: Typography.sizes.xs - 1,
    color: colors.textMuted,
  },
  logSetsBtnLabelActive: {
    color: colors.sageDeep,
  },

  // ── Hammer section pill group ──────────────────────────────────────────────
  hammerPillGroup: {
    flexDirection: 'column',
    alignItems: 'flex-end',
    gap: Spacing.xs,
    flexShrink: 0,
  },

  // ── Set Logger Modal ───────────────────────────────────────────────────────
  setLoggerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    marginBottom: Spacing.xs,
  },
  setLoggerTitle: {
    fontFamily: Typography.display,
    fontSize: Typography.sizes.xl,
    color: colors.textPrimary,
    letterSpacing: -0.5,
    flex: 1,
  },
  setLoggerSubtitle: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.xs,
    color: colors.textMuted,
    marginBottom: Spacing.md,
  },
  setList: {
    marginBottom: Spacing.md,
  },
  setListHeading: {
    fontFamily: Typography.label,
    fontSize: Typography.sizes.micro,
    fontWeight: '700',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    color: colors.textMuted,
    marginBottom: Spacing.xs,
  },
  setRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingVertical: Spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  setIndexBadge: {
    width: 22,
    height: 22,
    borderRadius: Radius.full,
    backgroundColor: colors.sageTint,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  setIndexText: {
    fontFamily: Typography.label,
    fontSize: Typography.sizes.micro,
    fontWeight: '700',
    color: colors.sageDeep,
  },
  setDetail: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.sm,
    color: colors.textSecondary,
    flex: 1,
  },
  setInputArea: {
    backgroundColor: colors.background,
    borderRadius: Radius.md,
    padding: Spacing.md,
    marginBottom: Spacing.md,
  },
  setInputHeading: {
    fontFamily: Typography.label,
    fontSize: Typography.sizes.micro,
    fontWeight: '700',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    color: colors.textMuted,
    marginBottom: Spacing.sm,
  },
  lastTimeText: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.sm,
    color: colors.sageDeep,
    marginBottom: Spacing.sm,
  },
  setTypeRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
    marginBottom: Spacing.sm,
  },
  setTypeSegment: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: Spacing.xs,
    borderRadius: Radius.full,
    backgroundColor: colors.surface,
  },
  setTypeSegmentSelected: {
    backgroundColor: colors.sageTint,
  },
  setTypeText: {
    fontFamily: Typography.label,
    fontSize: Typography.sizes.xs,
    color: colors.textMuted,
  },
  setTypeTextSelected: {
    color: colors.sageDeep,
  },
  setInputRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: Spacing.sm,
  },
  setInputField: {
    flex: 1,
    gap: Spacing.xs,
  },
  setInputLabel: {
    fontFamily: Typography.label,
    fontSize: Typography.sizes.xs - 1,
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: Typography.letterSpacing.caps,
  },
  setInput: {
    backgroundColor: colors.surface,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: colors.line2,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    fontFamily: Typography.display,
    fontSize: Typography.sizes.lg,
    color: colors.textPrimary,
    textAlign: 'center',
  },
  setAddBtn: {
    backgroundColor: colors.sageFill,
    borderRadius: Radius.sm,
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    alignSelf: 'flex-end',
  },
  setAddBtnDisabled: {
    opacity: 0.5,
  },
  setLoggerFooter: {
    paddingTop: Spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
}));
