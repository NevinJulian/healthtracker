/**
 * AnalyticsDashboardScreen
 *
 * Verdure redesign: Unit 10 (#245)
 * Extended with strength progression + longer trends & streaks: #265
 * Extended with nutrition adherence + meal & recipe insights: #267
 *
 * Behaviour-preserving restyle only. All DB queries and metric calculations
 * are unchanged. Presentation updated to the Verdure calm-wellness system
 * per design/verdure/DESIGN.md and code.html §7 Analytics board.
 *
 * Layout:
 *   - ScreenHeader (Fraunces title, "Last 30 days" subtitle)
 *   - Metric cards row: Weight delta | Workout count | Fasting streak
 *   - Weight trend card: flat View-based chart (faint weigh-in dots, sageDeep trend
 *                        line, sageTint area) with 30/90-day Pill toggle
 *   - Strength progression chart: step-line of gym weight over 90 days
 *   - Streaks card: current + longest for gym, walk, fasting
 *   - Consistency grid: 7-col rounded dot grid (sage/gold/canvasSunken) 30-day + legend
 *   - 7-day / 30-day rolling stats with ProgressBar rows
 *   - Nutrition section:
 *       · Daily calorie + protein trend (View-based chart, goal reference line)
 *       · Plan adherence ProgressBar
 *       · Most-eaten recipes ranked list
 *       · Average macros stat card
 *       · Most-cooked recipes (cook_log, builds over time) + inventory snapshot
 */
import React, { useState, useCallback, useMemo, useRef, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  ActivityIndicator,
  TouchableOpacity,
  Alert,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Spacing, Typography, Radius } from '../theme/tokens';
import { makeStyles, useTheme } from '../theme/ThemeProvider';
import {
  getDailyLogsBetween,
  getWeightHistory,
  getStartDate,
  toISODate,
  getConsumedMacrosByDay,
  getMealAdherence,
  getMostEatenRecipes,
  getAverageConsumedMacros,
  getMostCookedRecipes,
  getInventorySnapshot,
  getNutritionGoals,
  getWaterHistory,
  getBodyMeasurements,
  getHydrationGoal,
  getGymTrackingMode,
  getLoggedExercises,
  type GymTrackingMode,
  getWorkoutHistory,
  getUserProfile,
  getAdaptiveTdeeAppliedOn,
  applyAdaptiveCalorieGoal,
  type UserProfileData,
  type NutritionGoals,
  type DailyMacroTotals,
  type MealAdherenceSummary,
  type EatenRecipeRow,
  type AverageConsumedMacros,
  type CookedRecipeRow,
  type InventorySnapshot,
  type BodyMeasurement,
  type WorkoutSet,
} from '../db/database';
import { addDays as addDaysKey, daysBetween, todayKey, dateKeyToLocalDate } from '../utils/dates';
import { Card, ProgressBar, ScreenHeader, Pill, Row, Button } from '../components';
import LoadErrorView from '../components/LoadErrorView';
import {
  computeStreaks,
  computeStrengthProgression,
  progressionSteps,
  StreakSet,
  KG_PER_CYCLE,
  normaliseMacroSeries,
  macroChartDateLabel,
  hydrationAverage,
  hydrationGoalAdherence,
  measurementDelta,
  latestMeasurementValue,
  computePRs,
  bestSetPerDay,
  resolveSelectedExercise,
  plausibleWeights,
  ewmaTrend,
  visibleTrend,
  weightRatePerWeek,
  formatWeightRate,
  formatSignedChange,
  weightChange,
  type HydrationDay,
  type WorkoutSetSlice,
} from './analyticsHelpers';
import { NUTRITION_GOALS } from '../nutrition/goals';
import {
  computeAdaptiveTdee,
  suggestGoalCalories,
  canApply,
  type AdaptiveTdeeResult,
} from '../nutrition/adaptiveTdee';
import type { GoalType } from '../nutrition/tdee';

// ─── Types ────────────────────────────────────────────────────────────────────

interface RollingStats {
  walk: number;   // completion %
  gym: number;    // completion %
  extra: number;  // absolute count
  total: number;  // days in window
  fasting: number; // completion %
}

type DotState = 'complete' | 'partial' | 'missed';
type WeightWindow = 30 | 90;

// ─── Metric card ──────────────────────────────────────────────────────────────

function MetricCard({
  microLabel,
  bigNumber,
  subLabel,
}: {
  microLabel: string;
  bigNumber: string;
  subLabel: string;
}) {
  const styles = useStyles();
  return (
    <Card style={styles.metricCard}>
      <Text style={styles.metricMicroLabel}>{microLabel}</Text>
      <Text style={styles.metricBigNumber}>{bigNumber}</Text>
      <Text style={styles.metricSubLabel}>{subLabel}</Text>
    </Card>
  );
}

// ─── Weight trend (flat View-based chart with 30/90-day toggle) ───────────────

const WEIGHT_CHART_HEIGHT = 80;
const WEIGHT_DOT_SIZE = 6;
const WEIGHT_DOT_OPACITY = 0.35;
const TREND_LINE_THICKNESS = 2;

export function WeightTrendCard({
  history30,
  history90,
  todayISO,
}: {
  history30: { date: string; weight: number }[];
  history90: { date: string; weight: number }[];
  todayISO?: string;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [window, setWindow] = useState<WeightWindow>(30);
  const [chartWidth, setChartWidth] = useState(0);
  const history = window === 30 ? history30 : history90;

  if (history30.length === 0 && history90.length === 0) {
    return (
      <Card style={styles.sectionCard}>
        <View style={styles.cardTitleRow}>
          <Text style={styles.cardSectionTitle}>Body weight</Text>
        </View>
        <Text style={styles.emptyText}>No weight data logged yet.</Text>
      </Card>
    );
  }

  // getWeightHistory() only filters IS NOT NULL, so a mis-typed entry (e.g.
  // 9999 instead of 99.9) can still reach here. Keep the chart, the
  // current-weight label, and the Min/Max text limited to plausible points;
  // excluded points are surfaced as a small muted note below.
  const { valid: plausible, excludedCount } = plausibleWeights(history);

  const weights = plausible.length > 0 ? plausible.map((w) => w.weight) : [0];
  const minW = Math.min(...weights) - 2;
  const maxW = Math.max(...weights) + 2;
  const current = plausible.length > 0 ? weights[weights.length - 1] : null;

  const longest = history90.length >= history30.length ? history90 : history30;
  const trend = ewmaTrend(plausibleWeights(longest).valid);
  const firstDate = plausible.length > 0 ? plausible[0].date : '';
  const lastDate = plausible.length > 0 ? plausible[plausible.length - 1].date : '';
  const trendShown = visibleTrend(trend).filter((p) => p.date >= firstDate);

  const rateText = formatWeightRate(weightRatePerWeek(trend, todayISO ?? todayKey()));

  const yValues = [...weights, ...trendShown.map((p) => p.trend)];
  const yMin = Math.min(...yValues) - 2;
  const yRange = Math.max(...yValues) + 2 - yMin || 1;
  const spanDays = plausible.length > 0 ? daysBetween(firstDate, lastDate) : 0;
  const xPct = (date: string) =>
    spanDays > 0
      ? Math.min(100, Math.max(0, (daysBetween(firstDate, date) / spanDays) * 100))
      : 50;
  const yPct = (kg: number) => ((kg - yMin) / yRange) * 100;

  const segments =
    chartWidth > 0
      ? trendShown.slice(1).map((pt, i) => {
          const a = trendShown[i];
          const ax = (xPct(a.date) / 100) * chartWidth;
          const ay = (1 - yPct(a.trend) / 100) * WEIGHT_CHART_HEIGHT;
          const bx = (xPct(pt.date) / 100) * chartWidth;
          const by = (1 - yPct(pt.trend) / 100) * WEIGHT_CHART_HEIGHT;
          const length = Math.hypot(bx - ax, by - ay);
          return {
            left: (ax + bx) / 2 - length / 2,
            top: (ay + by) / 2 - TREND_LINE_THICKNESS / 2,
            width: length,
            angle: Math.atan2(by - ay, bx - ax),
          };
        })
      : [];

  return (
    <Card style={styles.sectionCard}>
      <View style={styles.cardTitleRow}>
        <Text style={styles.cardSectionTitle}>Body weight</Text>
        {current !== null && (
          <Text style={styles.currentWeightLabel}>{current.toFixed(1)} kg</Text>
        )}
      </View>

      {/* 30/90 day toggle */}
      <View style={styles.toggleRow}>
        <TouchableOpacity
          onPress={() => setWindow(30)}
          style={[
            styles.togglePill,
            window === 30 && styles.togglePillActive,
          ]}
          accessibilityRole="button"
          accessibilityLabel="Show 30 day history"
          accessibilityState={{ selected: window === 30 }}
        >
          <Text
            style={[
              styles.togglePillText,
              window === 30 && styles.togglePillTextActive,
            ]}
          >
            30d
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => setWindow(90)}
          style={[
            styles.togglePill,
            window === 90 && styles.togglePillActive,
          ]}
          accessibilityRole="button"
          accessibilityLabel="Show 90 day history"
          accessibilityState={{ selected: window === 90 }}
        >
          <Text
            style={[
              styles.togglePillText,
              window === 90 && styles.togglePillTextActive,
            ]}
          >
            90d
          </Text>
        </TouchableOpacity>
      </View>

      <Text style={styles.rateText} accessibilityLabel="Weight trend rate">
        {rateText}
      </Text>

      {plausible.length === 0 ? (
        <Text style={styles.emptyText}>No data for this period.</Text>
      ) : (
        <>
          {/* Raw weigh-ins as faint dots, trend as a solid line of rotated Views
              (no chart dependency). Dots are placed by calendar day. */}
          <View
            style={styles.chartContainer}
            testID="weight-chart"
            onLayout={(e) => setChartWidth(e.nativeEvent.layout.width)}
          >
            <View style={styles.areaBackground} />

            {plausible.map((pt, i) => (
              <View
                key={`dot-${i}`}
                testID={`weight-dot-${i}`}
                style={[
                  styles.weightDot,
                  { left: `${xPct(pt.date)}%`, bottom: `${yPct(pt.weight)}%` },
                ]}
              />
            ))}

            {segments.map((s, i) => (
              <View
                key={`seg-${i}`}
                testID={`trend-seg-${i}`}
                style={[
                  styles.trendSegment,
                  {
                    left: s.left,
                    top: s.top,
                    width: s.width,
                    transform: [{ rotate: `${s.angle}rad` }],
                  },
                ]}
              />
            ))}

            <Text style={[styles.barDateLabel, { left: 0 }]}>
              {firstDate.substring(8, 10)}/{firstDate.substring(5, 7)}
            </Text>
            <Text style={[styles.barDateLabel, { right: 0 }]}>
              {lastDate.substring(8, 10)}/{lastDate.substring(5, 7)}
            </Text>
          </View>

          <View style={styles.chartMeta}>
            <Text style={styles.chartMetaText}>
              Min {(minW + 2).toFixed(1)} kg
            </Text>
            <Text style={styles.chartMetaText}>
              Max {(maxW - 2).toFixed(1)} kg
            </Text>
          </View>
        </>
      )}

      {excludedCount > 0 && (
        <Text style={[styles.chartMetaText, { color: colors.textMuted }]}>
          {excludedCount === 1
            ? '1 entry hidden — out of range'
            : `${excludedCount} entries hidden — out of range`}
        </Text>
      )}
    </Card>
  );
}

// ─── Strength progression chart ───────────────────────────────────────────────

interface StrengthProgressionCardProps {
  startDateISO: string;
  todayISO: string;
}

export function StrengthProgressionCard({
  startDateISO,
  todayISO,
}: StrengthProgressionCardProps) {
  const styles = useStyles();
  const { colors } = useTheme();
  // Compute the 90-day window (or since start, whichever is shorter)
  const windowStart = (() => {
    const cutoff = addDaysKey(todayISO, -89);
    return cutoff > startDateISO ? cutoff : startDateISO;
  })();

  // computeStrengthProgression loops over up to 90 days — memoise it so it
  // only re-runs when the window it reads (windowStart, todayISO) actually
  // changes, not on every render (#327).
  const fullPoints = useMemo(
    () => computeStrengthProgression(windowStart, todayISO, 0),
    [windowStart, todayISO]
  );
  const steps = progressionSteps(fullPoints);

  // Current weight and cycle
  const lastPoint = fullPoints.length > 0 ? fullPoints[fullPoints.length - 1] : null;
  const currentCycle = lastPoint?.cycle ?? 0;
  const currentWeightAdded = lastPoint?.weightKg ?? 0;

  // Too early — first cycle not even started yet
  const isEarlyState = fullPoints.length > 0 && currentCycle === 0 && fullPoints.length < 7;

  if (fullPoints.length === 0) {
    return (
      <Card style={styles.sectionCard}>
        <View style={styles.cardTitleRow}>
          <Text style={styles.cardSectionTitle}>Strength progression</Text>
        </View>
        <Text style={styles.emptyText}>
          Start your first session to begin tracking progression.
        </Text>
      </Card>
    );
  }

  const subtitleLabel =
    currentCycle === 0
      ? 'Baseline — first cycle in progress'
      : `Cycle ${currentCycle} · +${currentWeightAdded}kg added`;

  // Chart sizing
  const maxWeight = steps.length > 0 ? Math.max(...steps.map((s) => s.weightKg)) : 0;
  const chartMax = Math.max(maxWeight + KG_PER_CYCLE, KG_PER_CYCLE);

  return (
    <Card style={styles.sectionCard}>
      <View style={styles.cardTitleRow}>
        <Text style={styles.cardSectionTitle}>Strength progression</Text>
        <Text style={styles.cardSectionTrailing}>{subtitleLabel}</Text>
      </View>

      {isEarlyState ? (
        <Text style={styles.emptyText}>
          Progression builds over your first cycle (21 days).
        </Text>
      ) : (
        <>
          {/* Step-line chart rendered as View-based bars.
              Each step segment spans from its start date to the next step.
              We render one bar per step point, width proportional to duration. */}
          <View style={styles.strengthChartContainer}>
            <View style={styles.areaBackground} />
            <View style={styles.lineLayer}>
              {steps.map((pt, i) => {
                const heightPct = Math.max(
                  6,
                  chartMax > 0 ? ((pt.weightKg) / chartMax) * 100 : 6
                );
                const isLast = i === steps.length - 1;
                return (
                  <View key={`step-${i}`} style={styles.barColumn}>
                    {isLast ? (
                      <View
                        style={[
                          styles.strengthLastDot,
                          {
                            marginBottom:
                              `${heightPct}%` as unknown as number,
                          },
                        ]}
                      />
                    ) : null}
                    <View
                      style={[
                        styles.bar,
                        {
                          height: `${heightPct}%`,
                          backgroundColor: isLast
                            ? colors.sageDeep
                            : colors.sage,
                        },
                      ]}
                    />
                    {(i === 0 || isLast) && (
                      <Text style={styles.barDateLabel}>
                        {pt.date.substring(8, 10)}/{pt.date.substring(5, 7)}
                      </Text>
                    )}
                  </View>
                );
              })}
            </View>
          </View>

          {/* Cycle labels */}
          <View style={styles.chartMeta}>
            <Text style={styles.chartMetaText}>Baseline</Text>
            {currentCycle > 0 && (
              <Text style={[styles.chartMetaText, { color: colors.sageDeep }]}>
                +{currentWeightAdded}kg now
              </Text>
            )}
          </View>
        </>
      )}
    </Card>
  );
}

// ─── Streaks card ─────────────────────────────────────────────────────────────

function StreaksCard({ streaks }: { streaks: StreakSet }) {
  const styles = useStyles();
  return (
    <Card style={styles.sectionCard}>
      <Text style={styles.cardSectionTitle}>Streaks</Text>

      {/* Column headers */}
      <View style={[styles.streakRow, styles.streakHeaderRow]}>
        <Text style={[styles.streakLabel, styles.streakHeaderText]} />
        <Text style={[styles.streakValueLabel, styles.streakHeaderText]}>
          Current
        </Text>
        <Text style={[styles.streakValueLabel, styles.streakHeaderText]}>
          Best
        </Text>
      </View>

      {/* Gym */}
      <View style={styles.streakRow}>
        <Text style={styles.streakLabel}>Gym</Text>
        <View style={styles.streakValueCell}>
          <Pill
            label={`${streaks.gym.current}d`}
            accent={streaks.gym.current > 0 ? 'sage' : 'gold'}
          />
        </View>
        <View style={styles.streakValueCell}>
          <Pill label={`${streaks.gym.longest}d`} accent="sage" />
        </View>
      </View>

      {/* Walking */}
      <View style={styles.streakRow}>
        <Text style={styles.streakLabel}>Walking</Text>
        <View style={styles.streakValueCell}>
          <Pill
            label={`${streaks.walk.current}d`}
            accent={streaks.walk.current > 0 ? 'sage' : 'gold'}
          />
        </View>
        <View style={styles.streakValueCell}>
          <Pill label={`${streaks.walk.longest}d`} accent="sage" />
        </View>
      </View>

      {/* Fasting */}
      <View style={[styles.streakRow, { marginBottom: 0 }]}>
        <Text style={styles.streakLabel}>Fasting</Text>
        <View style={styles.streakValueCell}>
          <Pill
            label={`${streaks.fasting.current}d`}
            accent={streaks.fasting.current > 0 ? 'sky' : 'gold'}
          />
        </View>
        <View style={styles.streakValueCell}>
          <Pill label={`${streaks.fasting.longest}d`} accent="sky" />
        </View>
      </View>
    </Card>
  );
}

// ─── Consistency dot grid (30-day) ────────────────────────────────────────────

function ConsistencyGrid({ dots }: { dots: DotState[] }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const DOT_COLORS: Record<DotState, string> = {
    complete: colors.sage,
    partial: colors.gold,
    missed: colors.canvasSunken,
  };

  return (
    <Card style={styles.sectionCard}>
      <View style={styles.cardTitleRow}>
        <Text style={styles.cardSectionTitle}>Consistency</Text>
        <Text style={styles.cardSectionTrailing}>Last 30 days</Text>
      </View>

      <View style={styles.dotGrid}>
        {dots.map((state, i) => (
          <View
            key={i}
            style={[styles.dot, { backgroundColor: DOT_COLORS[state] }]}
          />
        ))}
      </View>

      {/* Legend */}
      <View style={styles.legend}>
        <View style={styles.legendItem}>
          <View style={[styles.legendSwatch, { backgroundColor: colors.sage }]} />
          <Text style={styles.legendLabel}>Complete</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.legendSwatch, { backgroundColor: colors.gold }]} />
          <Text style={styles.legendLabel}>Partial</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.legendSwatch, { backgroundColor: colors.canvasSunken }]} />
          <Text style={styles.legendLabel}>Missed</Text>
        </View>
      </View>
    </Card>
  );
}

// ─── Rolling stats card ───────────────────────────────────────────────────────

function RollingStatsCard({
  title,
  stats,
}: {
  title: string;
  stats: RollingStats;
}) {
  const styles = useStyles();
  return (
    <Card style={styles.sectionCard}>
      <Text style={styles.cardSectionTitle} numberOfLines={1}>
        {title}
      </Text>

      {/* Walk */}
      <View style={styles.statRow}>
        <Text style={styles.statLabel}>Walking</Text>
        <ProgressBar
          progress={stats.walk / 100}
          height={7}
          style={styles.statBar}
        />
        <Pill label={`${stats.walk}%`} accent="sage" />
      </View>

      {/* Gym */}
      <View style={styles.statRow}>
        <Text style={styles.statLabel}>Gym</Text>
        <ProgressBar
          progress={stats.gym / 100}
          height={7}
          style={styles.statBar}
        />
        <Pill label={`${stats.gym}%`} accent="sage" />
      </View>

      {/* Fasting */}
      <View style={styles.statRow}>
        <Text style={styles.statLabel}>Fasting</Text>
        <ProgressBar
          progress={stats.fasting / 100}
          height={7}
          style={styles.statBar}
        />
        <Pill label={`${stats.fasting}%`} accent="sky" />
      </View>

      {/* Extra workouts count */}
      <View style={[styles.statRow, { marginBottom: 0 }]}>
        <Text style={styles.statLabel}>Extra workouts</Text>
        <View style={styles.statBarSpacer} />
        <Pill label={`${stats.extra} done`} accent="clay" />
      </View>
    </Card>
  );
}

// ─── Nutrition: Daily macro trend chart ───────────────────────────────────────

function MacroTrendChart({
  macros,
  macroKey,
  goal,
  label,
  accentColor,
}: {
  macros: DailyMacroTotals[];
  macroKey: 'calories' | 'protein';
  goal: number;
  label: string;
  accentColor: string;
}) {
  const styles = useStyles();
  if (macros.length === 0) return null;

  const normalised = normaliseMacroSeries(
    macros.map((m) => ({ date: m.date, calories: m.calories, protein: m.protein })),
    macroKey,
    goal
  );
  const total = macros.length;
  const latest = macros[total - 1][macroKey];

  return (
    <View style={styles.macroChartBlock}>
      <View style={styles.macroChartHeader}>
        <Text style={styles.macroChartLabel}>{label}</Text>
        <Text style={styles.macroChartValue}>
          {latest} {macroKey === 'calories' ? 'kcal' : 'g'} today
        </Text>
      </View>

      {/* Bar chart area */}
      <View style={styles.macroChartContainer}>
        {/* Soft tint background */}
        <View style={[styles.macroChartBg, { backgroundColor: accentColor + '18' }]} />

        {/* Goal reference line — positioned at 100% height (top) */}
        <View style={styles.macroGoalLine} />

        {/* Bars */}
        <View style={styles.macroBarsLayer}>
          {normalised.map((ratio, i) => {
            const heightPct = Math.max(4, ratio * 100);
            const isLast = i === total - 1;
            const dateLabel = macroChartDateLabel(i, total, macros[i].date);
            return (
              <View key={`mbar-${macroKey}-${i}`} style={styles.macroBarCol}>
                <View
                  style={[
                    styles.macroBar,
                    {
                      height: `${heightPct}%`,
                      backgroundColor: isLast ? accentColor : accentColor + 'AA',
                    },
                  ]}
                />
                {dateLabel !== '' && (
                  <Text style={styles.macroBarDateLabel}>{dateLabel}</Text>
                )}
              </View>
            );
          })}
        </View>
      </View>

      {/* Goal annotation */}
      <Text style={styles.macroGoalAnnotation}>
        Goal: {goal} {macroKey === 'calories' ? 'kcal' : 'g'}
      </Text>
    </View>
  );
}

// ─── Hydration summary card (#283) ───────────────────────────────────────────

function HydrationSummaryCard({
  days,
  goalMl,
}: {
  days: HydrationDay[];
  goalMl: number;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const avg = hydrationAverage(days);
  const adherence = hydrationGoalAdherence(days, goalMl);
  const adherencePct = Math.round(adherence * 100);

  return (
    <>
      <View style={styles.sectionDivider}>
        <Text style={styles.sectionDividerText}>Hydration</Text>
      </View>

      <Card style={styles.sectionCard}>
        <View style={styles.cardTitleRow}>
          <Text style={styles.cardSectionTitle}>7-day hydration</Text>
          <Text style={styles.cardSectionTrailing}>Last 7 days</Text>
        </View>

        {days.length === 0 || days.every((d) => d.water_ml === 0) ? (
          <Text style={styles.emptyText}>No hydration data logged yet.</Text>
        ) : (
          <>
            {/* Metric row */}
            <View style={styles.hydAvgRow}>
              <View style={styles.hydAvgCell}>
                <Text style={styles.hydAvgValue}>{avg}</Text>
                <Text style={styles.hydAvgUnit}>ml avg / day</Text>
              </View>
              <View style={styles.hydAvgCell}>
                <Text style={[styles.hydAvgValue, { color: adherence >= 1 ? colors.sageDeep : colors.skyDeep }]}>
                  {adherencePct}%
                </Text>
                <Text style={styles.hydAvgUnit}>days met goal</Text>
              </View>
              <View style={styles.hydAvgCell}>
                <Text style={styles.hydAvgValue}>{goalMl}</Text>
                <Text style={styles.hydAvgUnit}>ml goal</Text>
              </View>
            </View>

            {/* Goal progress bar */}
            <View style={styles.hydAdherenceRow}>
              <Text style={styles.hydAdherenceLabel}>Goal adherence</Text>
              <ProgressBar
                progress={adherence}
                height={7}
                style={styles.hydAdherenceBar}
              />
              <Pill
                label={`${adherencePct}%`}
                accent={adherence >= 0.8 ? 'sage' : adherence >= 0.5 ? 'gold' : 'sky'}
              />
            </View>

            {/* Per-day bar chart */}
            <View style={styles.hydChartContainer}>
              {days.map((d, i) => {
                const ratio = goalMl > 0 ? Math.min(1, d.water_ml / goalMl) : 0;
                const heightPct = Math.max(4, ratio * 100);
                const isLast = i === days.length - 1;
                return (
                  <View key={d.date} style={styles.hydBarCol}>
                    <View
                      style={[
                        styles.hydBar,
                        {
                          height: `${heightPct}%`,
                          backgroundColor: isLast ? colors.sky : colors.sky + 'AA',
                        },
                      ]}
                    />
                    {(i === 0 || isLast) && (
                      <Text style={styles.hydBarLabel}>
                        {d.date.substring(8, 10)}/{d.date.substring(5, 7)}
                      </Text>
                    )}
                  </View>
                );
              })}
            </View>
          </>
        )}
      </Card>
    </>
  );
}

// ─── Body measurements trend card (#283) ──────────────────────────────────────

function MeasurementsTrendCard({
  measurements,
}: {
  measurements: BodyMeasurement[];
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const FIELDS: Array<{ key: keyof Omit<BodyMeasurement, 'id' | 'date'>; label: string }> = [
    { key: 'waist_cm',  label: 'Waist'  },
    { key: 'chest_cm',  label: 'Chest'  },
    { key: 'hips_cm',   label: 'Hips'   },
    { key: 'thigh_cm',  label: 'Thigh'  },
    { key: 'arm_cm',    label: 'Arm'    },
  ];

  const hasData = measurements.length > 0;

  return (
    <>
      <View style={styles.sectionDivider}>
        <Text style={styles.sectionDividerText}>Body Measurements</Text>
      </View>

      <Card style={styles.sectionCard}>
        <View style={styles.cardTitleRow}>
          <Text style={styles.cardSectionTitle}>Measurement trends</Text>
          {hasData && (
            <Text style={styles.cardSectionTrailing}>
              {measurements.length} {measurements.length === 1 ? 'entry' : 'entries'}
            </Text>
          )}
        </View>

        {!hasData ? (
          <Text style={styles.emptyText}>
            Log body measurements on the Today screen to track trends here.
          </Text>
        ) : (
          <View style={styles.measureTrendGrid}>
            {FIELDS.map(({ key, label }) => {
              const latest = latestMeasurementValue(measurements, key);
              const delta = measurementDelta(measurements, key);
              if (latest === null) return null;
              const deltaStr = delta === null ? null : `${formatSignedChange(delta)} cm`;
              const deltaAccent =
                delta === null ? colors.textMuted :
                delta < 0 ? colors.sageDeep : colors.clayDeep;

              return (
                <View key={key} style={styles.measureTrendCell}>
                  <Text style={styles.measureTrendLabel}>{label}</Text>
                  <Text style={styles.measureTrendValue}>{latest.toFixed(1)}</Text>
                  <Text style={styles.measureTrendUnit}>cm</Text>
                  {deltaStr != null && (
                    <Text style={[styles.measureTrendDelta, { color: deltaAccent }]}>
                      {deltaStr}
                    </Text>
                  )}
                </View>
              );
            })}
          </View>
        )}

        {hasData && measurements.length > 0 && (
          <Text style={styles.measureLastDate}>
            Latest: {measurements[measurements.length - 1].date}
          </Text>
        )}
      </Card>
    </>
  );
}

// ─── Strength / Lifts section (#285) ─────────────────────────────────────────

/**
 * PRSummaryCard — per-exercise personal records (best weight, best estimated
 * 1RM, best single-set volume) with the date each was achieved.
 */
function PRSummaryCard({
  exercise,
  history,
}: {
  exercise: string;
  history: WorkoutSetSlice[];
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const prs = computePRs(history);
  const hasData = prs.bestWeight !== null;

  return (
    <View style={styles.prExerciseBlock}>
      <Text style={styles.prExerciseName}>{exercise}</Text>
      {!hasData ? (
        <Text style={styles.emptyText}>No sets logged yet.</Text>
      ) : (
        <View style={styles.prStatsRow}>
          {prs.bestWeight && (
            <View style={styles.prStatCell}>
              <Text style={styles.prStatValue}>{prs.bestWeight.value} kg</Text>
              <Text style={styles.prStatLabel}>Best weight</Text>
              <Text style={styles.prStatDate}>{prs.bestWeight.date}</Text>
            </View>
          )}
          {prs.best1RM && (
            <View style={styles.prStatCell}>
              <Text style={[styles.prStatValue, { color: colors.sageDeep }]}>
                {Math.round(prs.best1RM.value)} kg
              </Text>
              <Text style={styles.prStatLabel}>Est. 1RM</Text>
              <Text style={styles.prStatDate}>{prs.best1RM.date}</Text>
            </View>
          )}
          {prs.bestVolume && (
            <View style={styles.prStatCell}>
              <Text style={[styles.prStatValue, { color: colors.goldDeep }]}>
                {Math.round(prs.bestVolume.value)}
              </Text>
              <Text style={styles.prStatLabel}>Best vol (kg)</Text>
              <Text style={styles.prStatDate}>{prs.bestVolume.date}</Text>
            </View>
          )}
        </View>
      )}
    </View>
  );
}

/**
 * LiftingProgressChart — View-based bar chart of best set per day for one exercise.
 * Shows weight_kg on the y-axis; each bar = one logged day's best set.
 */
function LiftingProgressChart({
  points,
}: {
  points: ReturnType<typeof bestSetPerDay>;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  if (points.length === 0) return null;

  const weights = points.map((p) => p.weight_kg);
  const minW = Math.min(...weights);
  const maxW = Math.max(...weights);
  const range = maxW - minW || 1;

  return (
    <View style={styles.liftChartContainer}>
      <View style={styles.areaBackground} />
      <View style={styles.lineLayer}>
        {points.map((pt, i) => {
          const heightPct = Math.max(6, ((pt.weight_kg - minW) / range) * 100);
          const isLast = i === points.length - 1;
          return (
            <View key={`lbar-${i}`} style={styles.barColumn}>
              {isLast ? (
                <View style={styles.lastDot} />
              ) : (
                <View
                  style={[
                    styles.bar,
                    { height: `${heightPct}%`, backgroundColor: colors.sage },
                  ]}
                />
              )}
              {(i === 0 || isLast) && (
                <Text style={styles.barDateLabel}>
                  {pt.date.substring(8, 10)}/{pt.date.substring(5, 7)}
                </Text>
              )}
            </View>
          );
        })}
      </View>
    </View>
  );
}

// Shared stable identity for "no history" so a useMemo keyed on the
// selected exercise's history isn't defeated by a fresh [] literal on
// every render when there's nothing logged yet (#327).
const EMPTY_HISTORY: WorkoutSetSlice[] = [];

/**
 * LiftingSectionCard — the top-level "Strength / Lifts" card shown in Analytics.
 *
 * - Shows PRs per logged exercise (best weight + estimated 1RM)
 * - Shows a progression chart for the currently selected exercise
 */
export function LiftingSectionCard({
  loggedExercises,
  historyByExercise,
}: {
  loggedExercises: string[];
  historyByExercise: Record<string, WorkoutSetSlice[]>;
}) {
  const styles = useStyles();
  // `selectedExercise` only ever holds the user's explicit pill tap — it
  // starts null and is never re-initialised. `loggedExercises` is `[]` on
  // first render and populated asynchronously, so the active exercise must
  // be derived on every render rather than trusted from the useState
  // initializer (which only sees the first render's value).
  const [selectedExercise, setSelectedExercise] = useState<string | null>(null);
  const activeExercise = resolveSelectedExercise(selectedExercise, loggedExercises);

  const selectedHistory = activeExercise
    ? (historyByExercise[activeExercise] ?? EMPTY_HISTORY)
    : EMPTY_HISTORY;

  // bestSetPerDay is a Map scan of the exercise history — memoise it so it
  // only re-runs when the selected exercise's history actually changes,
  // not on every render (#327). EMPTY_HISTORY above keeps a stable
  // identity for the "nothing logged" case so this memo isn't silently
  // defeated by a fresh [] literal each render.
  const chartPoints = useMemo(
    () => bestSetPerDay(selectedHistory),
    [selectedHistory]
  );

  // Math.min/max spread over chartPoints.map(...) allocates a fresh array
  // and re-scans it every render; memoise alongside chartPoints (#327).
  const chartWeightRange = useMemo(() => {
    const weights = chartPoints.map((p) => p.weight_kg);
    return {
      min: weights.length > 0 ? Math.min(...weights) : 0,
      max: weights.length > 0 ? Math.max(...weights) : 0,
    };
  }, [chartPoints]);

  return (
    <>
      <View style={styles.sectionDivider}>
        <Text style={styles.sectionDividerText}>Strength / Lifts</Text>
      </View>

      <Card style={styles.sectionCard}>
        <View style={styles.cardTitleRow}>
          <Text style={styles.cardSectionTitle}>Personal records</Text>
          <Text style={styles.cardSectionTrailing}>
            {loggedExercises.length} exercise{loggedExercises.length !== 1 ? 's' : ''}
          </Text>
        </View>

        {loggedExercises.length === 0 ? (
          <Text style={styles.emptyText}>
            Log sets on the Today screen to see your personal records here.
          </Text>
        ) : (
          <>
            {loggedExercises.map((ex) => (
              <PRSummaryCard
                key={ex}
                exercise={ex}
                history={historyByExercise[ex] ?? []}
              />
            ))}
          </>
        )}
      </Card>

      {loggedExercises.length > 0 && (
        <Card style={styles.sectionCard}>
          <View style={styles.cardTitleRow}>
            <Text style={styles.cardSectionTitle}>Progression</Text>
            <Text style={styles.cardSectionTrailing}>Best set per day</Text>
          </View>

          {/* Exercise picker pills */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.exercisePickerRow}
            contentContainerStyle={styles.exercisePickerContent}
          >
            {loggedExercises.map((ex) => (
              <TouchableOpacity
                key={ex}
                style={[
                  styles.exercisePickerPill,
                  activeExercise === ex && styles.exercisePickerPillActive,
                ]}
                onPress={() => setSelectedExercise(ex)}
                activeOpacity={0.75}
                accessibilityRole="button"
                accessibilityLabel={`View progression for ${ex}`}
                accessibilityState={{ selected: activeExercise === ex }}
              >
                <Text
                  style={[
                    styles.exercisePickerPillText,
                    activeExercise === ex && styles.exercisePickerPillTextActive,
                  ]}
                >
                  {ex}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>

          {chartPoints.length === 0 ? (
            <Text style={styles.emptyText}>No data for this exercise yet.</Text>
          ) : (
            <>
              <LiftingProgressChart points={chartPoints} />
              <View style={styles.chartMeta}>
                <Text style={styles.chartMetaText}>
                  Min {chartWeightRange.min.toFixed(1)} kg
                </Text>
                <Text style={styles.chartMetaText}>
                  Max {chartWeightRange.max.toFixed(1)} kg
                </Text>
              </View>
            </>
          )}
        </Card>
      )}
    </>
  );
}

// ─── Nutrition: Energy expenditure card ───────────────────────────────────────

export function EnergyExpenditureCard({
  result,
  currentGoal,
  goalType,
  appliedOn,
  todayISO,
  onApply,
}: {
  result: AdaptiveTdeeResult;
  currentGoal: number;
  goalType: GoalType | null;
  appliedOn: string | null;
  todayISO: string;
  onApply: (kcal: number) => Promise<void>;
}) {
  const styles = useStyles();
  const formula =
    result.formulaTdee !== null ? `Formula estimate: ${Math.round(result.formulaTdee)} kcal/day` : null;

  let reasonText: string | null = null;
  if (result.status === 'insufficient') {
    if (result.reason === 'logged_days' && result.progress) {
      reasonText = `Need ${result.progress.need} logged days. You have ${result.progress.have}.`;
    } else if (result.reason === 'weigh_ins' && result.progress) {
      reasonText = `Need ${result.progress.need} weigh-ins in the last 28 days. You have ${result.progress.have}.`;
    } else if (result.reason === 'profile') {
      reasonText = 'Fill in your profile in Settings to compare with the formula.';
    } else if (result.reason === 'out_of_range') {
      reasonText = 'Far from the formula estimate. Usually meals are missing from the log.';
    }
  }

  const showInputs =
    result.status === 'estimate' ||
    (result.status === 'insufficient' && result.reason === 'out_of_range');

  const suggestion =
    result.status === 'estimate' && goalType !== null
      ? suggestGoalCalories({ estimate: result.estimate, goalType, currentGoal })
      : null;
  const availability =
    suggestion !== null
      ? canApply({ suggestion, currentGoal, todayISO, appliedOn })
      : { show: false, returnsOn: null };

  const confirmApply = () => {
    if (suggestion === null) return;
    Alert.alert(
      'Change calorie goal?',
      `Set your daily goal to ${suggestion} kcal. Protein stays the same.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Apply',
          onPress: async () => {
            try {
              await onApply(suggestion);
            } catch (err) {
              console.error('Failed to apply calorie goal', err);
              Alert.alert("Couldn't change goal", 'Your goal was not changed. Try again.');
            }
          },
        },
      ]
    );
  };

  const change = result.weightChangeKg;

  return (
    <Card style={styles.sectionCard}>
      <View style={styles.cardTitleRow}>
        <Text style={styles.cardSectionTitle}>Energy expenditure</Text>
        <Text style={styles.cardSectionTrailing}>Last 28 days</Text>
      </View>

      {result.status === 'estimate' && (
        <Text style={styles.energyHeadline}>{`${result.estimate} kcal/day`}</Text>
      )}
      {formula !== null && <Text style={styles.rateText}>{formula}</Text>}
      {reasonText !== null && <Text style={styles.emptyText}>{reasonText}</Text>}

      {showInputs && (
        <View style={styles.energyRows}>
          {result.meanIntake !== null && (
            <Row title={`Mean intake: ${Math.round(result.meanIntake)} kcal/day`} />
          )}
          <Row
            title={`Logged days: ${result.loggedDays} of 28 (${result.leftOutDays} left out, under 1000 kcal)`}
          />
          {change !== null && (
            <Row
              title={`Trend weight change (28 days): ${formatSignedChange(change)} kg`}
            />
          )}
          <Row title={`Weigh-ins: ${result.weighIns}`} />
        </View>
      )}

      {suggestion !== null && (
        <Text style={styles.energySuggestion}>
          {`Suggested goal ${suggestion} kcal (now ${currentGoal})`}
        </Text>
      )}
      {availability.show && <Button title="Apply" onPress={confirmApply} />}
      {availability.returnsOn !== null && (
        <Text style={styles.emptyText}>
          {`Apply is available again on ${dateKeyToLocalDate(availability.returnsOn).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}`}
        </Text>
      )}
    </Card>
  );
}

// ─── Nutrition: Section card ──────────────────────────────────────────────────

function NutritionSectionCard({
  macros,
  adherence,
  mostEaten,
  avgMacros,
  mostCooked,
  inventory,
  nutritionGoals,
  energy,
}: {
  macros: DailyMacroTotals[];
  adherence: MealAdherenceSummary;
  mostEaten: EatenRecipeRow[];
  avgMacros: AverageConsumedMacros;
  mostCooked: CookedRecipeRow[];
  inventory: InventorySnapshot;
  nutritionGoals: NutritionGoals;
  energy: React.ReactNode;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const hasConsumedHistory = macros.length > 0;
  const hasMostEaten = mostEaten.length > 0;
  const hasCookLog = mostCooked.length > 0;

  return (
    <>
      {/* Section divider header */}
      <View style={styles.sectionDivider}>
        <Text style={styles.sectionDividerText}>Nutrition</Text>
      </View>

      {energy}

      {/* 1. Nutrition adherence card */}
      <Card style={styles.sectionCard}>
        <View style={styles.cardTitleRow}>
          <Text style={styles.cardSectionTitle}>Nutrition adherence</Text>
          <Text style={styles.cardSectionTrailing}>Last 30 days</Text>
        </View>

        {!hasConsumedHistory ? (
          <Text style={styles.emptyText}>
            Log meals as consumed to see adherence.
          </Text>
        ) : (
          <>
            {/* Calorie trend chart */}
            <MacroTrendChart
              macros={macros}
              macroKey="calories"
              goal={nutritionGoals.calories}
              label="Calories"
              accentColor={colors.clay}
            />

            {/* Protein trend chart */}
            <MacroTrendChart
              macros={macros}
              macroKey="protein"
              goal={nutritionGoals.protein}
              label="Protein"
              accentColor={colors.sage}
            />
          </>
        )}

        {/* Plan adherence bar — available whenever there are any planned meals */}
        {adherence.planned > 0 ? (
          <View style={styles.adherenceRow}>
            <Text style={styles.adherenceLabel}>Plan adherence</Text>
            <ProgressBar
              progress={adherence.adherenceRatio}
              height={7}
              style={styles.adherenceBar}
            />
            <Pill
              label={`${Math.round(adherence.adherenceRatio * 100)}%`}
              accent="clay"
            />
          </View>
        ) : (
          <Text style={[styles.emptyText, hasConsumedHistory ? { marginTop: Spacing.md } : {}]}>
            Plan meals to track adherence.
          </Text>
        )}
      </Card>

      {/* 2. Recipe insights card */}
      <Card style={styles.sectionCard}>
        <Text style={styles.cardSectionTitle}>Meal insights</Text>

        {/* Most-eaten recipes */}
        <Text style={styles.insightSubheading}>Most eaten</Text>
        {!hasMostEaten ? (
          <Text style={styles.emptyText}>
            Mark meals as consumed to see your top recipes.
          </Text>
        ) : (
          <View style={styles.recipeRankList}>
            {mostEaten.map((r, i) => (
              <View key={r.recipe_id} style={styles.recipeRankRow}>
                <View style={styles.recipeRankBadge}>
                  <Text style={styles.recipeRankNum}>{i + 1}</Text>
                </View>
                <Text style={styles.recipeRankTitle} numberOfLines={1}>
                  {r.title}
                </Text>
                <Pill label={`${r.count}x`} accent="clay" />
              </View>
            ))}
          </View>
        )}

        {/* Average macros */}
        {avgMacros.sampleSize > 0 && (
          <>
            <Text style={[styles.insightSubheading, { marginTop: Spacing.md }]}>
              Average per meal
            </Text>
            <View style={styles.avgMacrosRow}>
              <View style={styles.avgMacroCell}>
                <Text style={styles.avgMacroValue}>{avgMacros.calories}</Text>
                <Text style={styles.avgMacroUnit}>kcal</Text>
              </View>
              <View style={styles.avgMacroCell}>
                <Text style={[styles.avgMacroValue, { color: colors.sageDeep }]}>
                  {avgMacros.protein}g
                </Text>
                <Text style={styles.avgMacroUnit}>protein</Text>
              </View>
              <View style={styles.avgMacroCell}>
                <Text style={[styles.avgMacroValue, { color: colors.goldDeep }]}>
                  {avgMacros.carbs}g
                </Text>
                <Text style={styles.avgMacroUnit}>carbs</Text>
              </View>
              <View style={styles.avgMacroCell}>
                <Text style={[styles.avgMacroValue, { color: colors.skyDeep }]}>
                  {avgMacros.fat}g
                </Text>
                <Text style={styles.avgMacroUnit}>fat</Text>
              </View>
            </View>
            <Text style={styles.avgMacroSample}>
              Based on {avgMacros.sampleSize} consumed{' '}
              {avgMacros.sampleSize === 1 ? 'meal' : 'meals'}
            </Text>
          </>
        )}
      </Card>

      {/* 3. Cook history & inventory card */}
      <Card style={styles.sectionCard}>
        <Text style={styles.cardSectionTitle}>Cook history & stock</Text>

        {/* Most cooked — only once cook_log has data */}
        <Text style={styles.insightSubheading}>Most cooked</Text>
        {!hasCookLog ? (
          <Text style={styles.emptyText}>
            Builds as you cook — finish cooking tasks to start tracking.
          </Text>
        ) : (
          <View style={styles.recipeRankList}>
            {mostCooked.map((r, i) => (
              <View key={r.recipe_id} style={styles.recipeRankRow}>
                <View style={[styles.recipeRankBadge, styles.recipeRankBadgeSage]}>
                  <Text style={[styles.recipeRankNum, styles.recipeRankNumSage]}>
                    {i + 1}
                  </Text>
                </View>
                <Text style={styles.recipeRankTitle} numberOfLines={1}>
                  {r.title}
                </Text>
                <Pill label={`${r.totalPortions}p`} accent="sage" />
              </View>
            ))}
          </View>
        )}

        {/* Current inventory snapshot — always shown */}
        <Text style={[styles.insightSubheading, { marginTop: Spacing.md }]}>
          Current stock
        </Text>
        {inventory.recipesInStock === 0 ? (
          <Text style={styles.emptyText}>No meals in stock right now.</Text>
        ) : (
          <>
            <View style={styles.inventorySummaryRow}>
              <View style={styles.inventoryStatCell}>
                <Text style={styles.inventoryStatValue}>
                  {inventory.recipesInStock}
                </Text>
                <Text style={styles.inventoryStatLabel}>recipes</Text>
              </View>
              <View style={styles.inventoryStatCell}>
                <Text style={[styles.inventoryStatValue, { color: colors.sageDeep }]}>
                  {inventory.totalPortions}
                </Text>
                <Text style={styles.inventoryStatLabel}>portions</Text>
              </View>
            </View>
            {inventory.items.slice(0, 4).map((item) => (
              <View key={item.recipe_id} style={styles.inventoryItemRow}>
                <Text style={styles.inventoryItemTitle} numberOfLines={1}>
                  {item.title}
                </Text>
                <Pill label={`${item.portionsAvailable}p`} accent="sage" />
              </View>
            ))}
            {inventory.items.length > 4 && (
              <Text style={styles.inventoryMoreLabel}>
                +{inventory.items.length - 4} more
              </Text>
            )}
          </>
        )}
      </Card>
    </>
  );
}

// ─── Screen ───────────────────────────────────────────────────────────────────

export default function AnalyticsDashboardScreen() {
  const styles = useStyles();
  const { colors } = useTheme();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<'initial' | 'refresh' | null>(null);
  const [stats7Day, setStats7Day] = useState<RollingStats>({
    walk: 0, gym: 0, extra: 0, total: 0, fasting: 0,
  });
  const [stats30Day, setStats30Day] = useState<RollingStats>({
    walk: 0, gym: 0, extra: 0, total: 0, fasting: 0,
  });
  const [weightHistory30, setWeightHistory30] = useState<{ date: string; weight: number }[]>([]);
  const [weightHistory90, setWeightHistory90] = useState<{ date: string; weight: number }[]>([]);
  const [consistencyDots, setConsistencyDots] = useState<DotState[]>([]);
  const [startDateISO, setStartDateISO] = useState<string>('');
  const [todayISO, setTodayISO] = useState<string>('');
  const [streaks, setStreaks] = useState<StreakSet>({
    gym: { current: 0, longest: 0 },
    walk: { current: 0, longest: 0 },
    fasting: { current: 0, longest: 0 },
  });

  // Metrics derived from 30-day window
  const [weightDelta, setWeightDelta] = useState<number | null>(null);
  const [workoutCount30, setWorkoutCount30] = useState(0);
  const [fastingStreak, setFastingStreak] = useState(0);

  // ── Hydration analytics state (#283) ────────────────────────────────────────
  const [hydrationDays, setHydrationDays] = useState<HydrationDay[]>([]);
  const [hydrationGoalMl, setHydrationGoalMl] = useState(2000);

  // ── Body measurements state (#283) ────────────────────────────────────────
  const [bodyMeasurements, setBodyMeasurements] = useState<BodyMeasurement[]>([]);

  // ── Lifting / workout-set-log state (#285) ─────────────────────────────────
  const [gymMode, setGymMode] = useState<GymTrackingMode | null>(null);
  const [loggedExercises, setLoggedExercises] = useState<string[]>([]);
  const [liftHistoryByExercise, setLiftHistoryByExercise] = useState<
    Record<string, WorkoutSetSlice[]>
  >({});

  // ── Nutrition analytics state ────────────────────────────────────────────────
  const [nutritionGoals, setNutritionGoals] = useState<NutritionGoals>(NUTRITION_GOALS);
  const [consumedMacros, setConsumedMacros] = useState<DailyMacroTotals[]>([]);
  const [userProfile, setUserProfile] = useState<UserProfileData | null>(null);
  const [adaptiveAppliedOn, setAdaptiveAppliedOn] = useState<string | null>(null);
  const [mealAdherence, setMealAdherence] = useState<MealAdherenceSummary>({
    planned: 0,
    consumed: 0,
    adherenceRatio: 0,
  });
  const [mostEatenRecipes, setMostEatenRecipes] = useState<EatenRecipeRow[]>([]);
  const [avgMacros, setAvgMacros] = useState<AverageConsumedMacros>({
    calories: 0,
    protein: 0,
    carbs: 0,
    fat: 0,
    sampleSize: 0,
  });
  const [mostCookedRecipes, setMostCookedRecipes] = useState<CookedRecipeRow[]>([]);
  const [inventorySnapshot, setInventorySnapshot] = useState<InventorySnapshot>({
    recipesInStock: 0,
    totalPortions: 0,
    items: [],
  });

  // ── Cancellation guard (#312) ───────────────────────────────────────────
  // `loadData` can be in flight more than once at a time (focus fires again
  // before a previous load finishes, or pull-to-refresh triggers a new load
  // while one is still pending). `runIdRef` is a monotonic run-sequence
  // counter: each call captures its own id, and every setter batch checks
  // it's still the current run before committing. `mountedRef` tracks real
  // unmount only — the focus-effect cleanup below runs on blur too (not
  // only unmount), so it must not be the thing that flips `mountedRef`, or
  // the screen would silently stop updating after navigating away and back.
  const runIdRef = useRef(0);
  const mountedRef = useRef(true);
  const hasLoadedOnceRef = useRef(false);

  useEffect(() => {
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const energyResult = useMemo(() => {
    if (todayISO === '') return null;
    const trend = ewmaTrend(plausibleWeights(weightHistory90).valid);
    return computeAdaptiveTdee({
      todayISO,
      intake: consumedMacros.map((d) => ({ date: d.date, calories: d.calories })),
      trend: trend.map((t) => ({ date: t.date, trend: t.trend })),
      profile: userProfile ?? {
        sex: null,
        age: null,
        heightCm: null,
        activityLevel: null,
        goalType: null,
      },
    });
  }, [todayISO, weightHistory90, consumedMacros, userProfile]);

  const loadData = useCallback(async () => {
    runIdRef.current += 1;
    const myRunId = runIdRef.current;
    const isCurrent = () => mountedRef.current && runIdRef.current === myRunId;

    setLoading(true);
    setLoadError(null);
    try {
      const mode = await getGymTrackingMode();
      if (isCurrent()) setGymMode(mode);
      // `logs` below feeds computeStats(7/30), the fasting-streak scan,
      // computeStreaks, and the 30-day consistency grid — every one of
      // which only ever looks at dates <= today, unlike getRollingWindow()
      // (which also reaches today+DAYS_AHEAD for OverviewScreen's own
      // rolling-schedule needs, and — after #300 bounded it to ±7 days —
      // no longer has enough history for the 30-day stats/grid on this
      // screen). Bound explicitly to the last 90 days instead: wide enough
      // for the 30-day consumers with headroom, and consistent with the
      // other 90-day windows already used on this screen (getWeightHistory
      // (90), the strength progression chart) (#300).
      const logs = await getDailyLogsBetween(addDaysKey(toISODate(), -90), toISODate());
      const weightData30 = await getWeightHistory(30);
      const weightData90 = await getWeightHistory(90);
      const startDate = await getStartDate();

      const todayStr = toISODate();

      if (isCurrent()) {
        setStartDateISO(startDate);
        setTodayISO(todayStr);
      }

      const computeStats = (days: number): RollingStats => {
        const cutoffIso = addDaysKey(todayStr, -days);

        const relevant = logs.filter(
          (l) => l.date >= cutoffIso && l.date <= todayStr
        );
        const total = relevant.length;
        if (total === 0) return { walk: 0, gym: 0, extra: 0, total: 0, fasting: 0 };

        const walkCount = relevant.filter((l) => l.walk_completed).length;
        const gymCount = relevant.filter((l) => l.hammer_completed).length;
        const fastingCount = relevant.filter((l) => l.fasting_completed).length;
        const extraCount = relevant.reduce(
          (sum, l) =>
            sum + (l.additional_workouts?.filter((aw) => aw.completed).length ?? 0),
          0
        );

        return {
          walk: Math.round((walkCount / total) * 100),
          gym: Math.round((gymCount / total) * 100),
          fasting: Math.round((fastingCount / total) * 100),
          extra: extraCount,
          total,
        };
      };

      const s7 = computeStats(7);
      const s30 = computeStats(30);

      const weightDelta = weightChange(weightData90, weightData30);

      // Total workouts (gym sessions + extra) in 30 days
      const gymDays30 = s30.total > 0 ? Math.round((s30.gym / 100) * s30.total) : 0;

      // Fasting streak — consecutive days from today going back
      const sortedDesc = [...logs]
        .filter((l) => l.date <= todayStr)
        .sort((a, b) => (a.date > b.date ? -1 : 1));
      let streak = 0;
      for (const l of sortedDesc) {
        if (l.fasting_completed) streak++;
        else break;
      }

      // ── Streaks (gym, walk, fasting) ────────────────────────────────────────
      const computedStreaks = computeStreaks(logs, todayStr);

      // ── Consistency dots (last 30 days) ────────────────────────────────────
      const dots: DotState[] = [];
      for (let i = 29; i >= 0; i--) {
        const iso = addDaysKey(todayStr, -i);
        const log = logs.find((l) => l.date === iso);
        if (!log) {
          dots.push('missed');
        } else {
          const allComplete = log.walk_completed && log.hammer_completed;
          const anyComplete = log.walk_completed || log.hammer_completed;
          if (allComplete) dots.push('complete');
          else if (anyComplete) dots.push('partial');
          else dots.push('missed');
        }
      }

      if (isCurrent()) {
        setStats7Day(s7);
        setStats30Day(s30);
        setWeightHistory30(weightData30);
        setWeightHistory90(weightData90);
        setWeightDelta(weightDelta);
        setWorkoutCount30(gymDays30 + s30.extra);
        setFastingStreak(streak);
        setStreaks(computedStreaks);
        setConsistencyDots(dots);
      }

      // ── Nutrition analytics (#267) ──────────────────────────────────────────
      const since7Days = addDaysKey(todayStr, -6); // last 7 days inclusive
      const [
        macrosByDay,
        adherence,
        topEaten,
        avgM,
        topCooked,
        invSnapshot,
        storedGoals,
        waterRows,
        measurementRows,
        hydGoal,
        liftExercises,
        profile,
        appliedOn,
      ] = await Promise.all([
        getConsumedMacrosByDay(30),
        getMealAdherence(30),
        getMostEatenRecipes(5),
        getAverageConsumedMacros(),
        getMostCookedRecipes(5),
        getInventorySnapshot(),
        getNutritionGoals(),
        getWaterHistory(since7Days),
        getBodyMeasurements(),
        getHydrationGoal(),
        getLoggedExercises(),
        getUserProfile(),
        getAdaptiveTdeeAppliedOn(),
      ]);

      if (isCurrent()) {
        setConsumedMacros(macrosByDay);
        setMealAdherence(adherence);
        setMostEatenRecipes(topEaten);
        setAvgMacros(avgM);
        setMostCookedRecipes(topCooked);
        setInventorySnapshot(invSnapshot);
        setNutritionGoals(storedGoals);
        setHydrationDays(waterRows);
        setBodyMeasurements(measurementRows);
        setHydrationGoalMl(hydGoal);
        setLoggedExercises(liftExercises);
        setUserProfile(profile);
        setAdaptiveAppliedOn(appliedOn);
      }

      // ── Lifting history (#285) ──────────────────────────────────────────────
      if (liftExercises.length > 0) {
        const historyArrays = await Promise.all(
          liftExercises.map((ex) => getWorkoutHistory(ex))
        );
        const byEx: Record<string, WorkoutSetSlice[]> = {};
        liftExercises.forEach((ex, i) => {
          byEx[ex] = historyArrays[i].map((s: WorkoutSet) => ({
            id: s.id,
            date: s.date,
            exercise: s.exercise,
            reps: s.reps,
            weight_kg: s.weight_kg,
            set_type: s.set_type,
          }));
        });
        if (isCurrent()) setLiftHistoryByExercise(byEx);
      } else {
        if (isCurrent()) setLiftHistoryByExercise({});
      }
      if (isCurrent()) hasLoadedOnceRef.current = true;
    } catch (err) {
      if (isCurrent()) {
        console.error('Failed to load analytics', err);
        setLoadError(hasLoadedOnceRef.current ? 'refresh' : 'initial');
      }
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, []);

  const applyEnergyGoal = useCallback(
    async (kcal: number) => {
      await applyAdaptiveCalorieGoal(kcal, toISODate());
      await loadData();
    },
    [loadData]
  );

  useFocusEffect(
    useCallback(() => {
      loadData();
      return () => {
        // Blur (which also fires on unmount) invalidates any run still in
        // flight so its setters become no-ops. This does NOT touch
        // `mountedRef` — blur is not unmount, and the screen must resume
        // applying fresh loads on re-focus (#312).
        runIdRef.current += 1;
      };
    }, [loadData])
  );

  // Format weight delta for metric card
  const weightDeltaStr = weightDelta === null ? '—' : formatSignedChange(weightDelta);

  if (loadError === 'initial') {
    return (
      <View style={styles.screen}>
        <ScreenHeader title="Progress" subtitle="Last 30 days" />
        <LoadErrorView variant="screen" title="Couldn't load your progress" onRetry={loadData} />
      </View>
    );
  }

  const firstLoad = loading && !hasLoadedOnceRef.current;
  const refreshControl = (
    <RefreshControl
      refreshing={loading && !firstLoad}
      onRefresh={loadData}
      tintColor={colors.sage}
    />
  );

  if (firstLoad) {
    return (
      <View style={styles.screen}>
        <ScrollView contentContainerStyle={styles.scrollContent} refreshControl={refreshControl}>
          <ScreenHeader title="Progress" subtitle="Last 30 days" />
          <ActivityIndicator size="large" color={colors.sage} />
        </ScrollView>
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.scrollContent} refreshControl={refreshControl}>
        <ScreenHeader title="Progress" subtitle="Last 30 days" />

        {loadError === 'refresh' && <LoadErrorView variant="banner" onRetry={loadData} />}

        {/* Metric cards row */}
        <View style={styles.metricsRow}>
          <MetricCard
            microLabel="Weight"
            bigNumber={weightDeltaStr}
            subLabel="kg this month"
          />
          <MetricCard
            microLabel="Workouts"
            bigNumber={String(workoutCount30)}
            subLabel={`of ${stats30Day.total} days`}
          />
          <MetricCard
            microLabel="Fasting"
            bigNumber={String(fastingStreak)}
            subLabel="day streak"
          />
        </View>

        {/* Weight trend (30/90-day toggle) */}
        <WeightTrendCard
          history30={weightHistory30}
          history90={weightHistory90}
          todayISO={todayISO || undefined}
        />

        {/* Strength progression */}
        {gymMode === 'full' && startDateISO !== '' && todayISO !== '' && (
          <StrengthProgressionCard
            startDateISO={startDateISO}
            todayISO={todayISO}
          />
        )}

        {/* Streaks */}
        <StreaksCard streaks={streaks} />

        {/* Consistency grid (30 days) */}
        <ConsistencyGrid dots={consistencyDots} />

        {/* Rolling stats */}
        <RollingStatsCard title="7-Day Rolling Stats" stats={stats7Day} />
        <RollingStatsCard title="30-Day Rolling Stats" stats={stats30Day} />

        {/* Strength / Lifts — logged actuals PRs + progression (#285) */}
        {gymMode === 'full' && (
          <LiftingSectionCard
            loggedExercises={loggedExercises}
            historyByExercise={liftHistoryByExercise}
          />
        )}

        {/* Nutrition adherence + meal & recipe insights */}
        <NutritionSectionCard
          macros={consumedMacros}
          adherence={mealAdherence}
          mostEaten={mostEatenRecipes}
          avgMacros={avgMacros}
          mostCooked={mostCookedRecipes}
          inventory={inventorySnapshot}
          nutritionGoals={nutritionGoals}
          energy={
            energyResult !== null ? (
              <EnergyExpenditureCard
                result={energyResult}
                currentGoal={nutritionGoals.calories}
                goalType={userProfile?.goalType ?? null}
                appliedOn={adaptiveAppliedOn}
                todayISO={todayISO}
                onApply={applyEnergyGoal}
              />
            ) : null
          }
        />

        {/* Hydration summary (#283) */}
        <HydrationSummaryCard
          days={hydrationDays}
          goalMl={hydrationGoalMl}
        />

        {/* Body measurements trend (#283) */}
        <MeasurementsTrendCard measurements={bodyMeasurements} />

        <View style={{ height: Spacing.xl }} />
      </ScrollView>
    </View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const useStyles = makeStyles((colors) => ({
  screen: {
    flex: 1,
    backgroundColor: colors.canvas,
  },
  scrollContent: {
    paddingBottom: Spacing.xl,
    gap: Spacing.md,
  },

  // ── Metric cards ────────────────────────────────────────────────────────────
  metricsRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.lg,
  },
  metricCard: {
    flex: 1,
    padding: Spacing.md,
  },
  /** DESIGN.md §3 micro-label: Jakarta 700, 10px, uppercase, +0.12em tracking, mute */
  metricMicroLabel: {
    fontFamily: Typography.label,
    fontSize: 8,
    fontWeight: Typography.weights.bold,
    letterSpacing: 0.7,
    textTransform: 'uppercase',
    color: colors.textMuted,
    marginBottom: Spacing.xs + 2,
  },
  /** Fraunces 600 21px — matches code.html .metric b spec */
  metricBigNumber: {
    fontFamily: Typography.display,
    fontSize: 21,
    fontWeight: Typography.weights.semibold,
    color: colors.textPrimary,
    lineHeight: 21,
  },
  /** sageDeep sub-caption: 9px bold per code.html .metric .mt */
  metricSubLabel: {
    fontFamily: Typography.label,
    fontSize: Typography.sizes.micro,
    fontWeight: Typography.weights.bold,
    color: colors.sageDeep,
    marginTop: Spacing.xs,
  },

  // ── Shared card layout ───────────────────────────────────────────────────────
  sectionCard: {
    marginHorizontal: Spacing.lg,
  },
  cardTitleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.md,
  },
  cardSectionTitle: {
    fontFamily: Typography.title,
    fontSize: Typography.sizes.sm,
    fontWeight: Typography.weights.bold,
    color: colors.textPrimary,
  },
  cardSectionTrailing: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.xs,
    fontWeight: Typography.weights.semibold,
    color: colors.textMuted,
    flexShrink: 1,
    marginLeft: Spacing.sm,
    textAlign: 'right',
  },

  // ── 30/90-day toggle ─────────────────────────────────────────────────────────
  toggleRow: {
    flexDirection: 'row',
    gap: Spacing.xs,
    marginBottom: Spacing.md,
    alignSelf: 'flex-start',
  },
  energyHeadline: {
    fontFamily: Typography.display,
    fontSize: Typography.sizes.xxl,
    color: colors.textPrimary,
    marginBottom: Spacing.xs,
  },
  energyRows: {
    gap: Spacing.xs,
    marginBottom: Spacing.md,
  },
  energySuggestion: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.sm,
    fontWeight: Typography.weights.semibold,
    color: colors.textPrimary,
    marginBottom: Spacing.md,
  },
  rateText: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.sm,
    color: colors.sageDeep,
    marginBottom: Spacing.md,
  },
  togglePill: {
    borderRadius: Radius.full,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs,
    backgroundColor: colors.canvasSunken,
  },
  togglePillActive: {
    backgroundColor: colors.sageFill,
  },
  togglePillText: {
    fontFamily: Typography.label,
    fontSize: Typography.sizes.xs,
    fontWeight: Typography.weights.bold,
    color: colors.textMuted,
    letterSpacing: 0.3,
  },
  togglePillTextActive: {
    color: colors.textOnSage,
  },

  // ── Weight chart ─────────────────────────────────────────────────────────────
  currentWeightLabel: {
    fontFamily: Typography.display,
    fontSize: Typography.sizes.md,
    fontWeight: Typography.weights.semibold,
    color: colors.sageDeep,
  },
  chartContainer: {
    height: WEIGHT_CHART_HEIGHT,
    marginBottom: Spacing.lg,
  },
  weightDot: {
    position: 'absolute',
    width: WEIGHT_DOT_SIZE,
    height: WEIGHT_DOT_SIZE,
    marginLeft: -WEIGHT_DOT_SIZE / 2,
    marginBottom: -WEIGHT_DOT_SIZE / 2,
    borderRadius: Radius.full,
    backgroundColor: colors.sage,
    opacity: WEIGHT_DOT_OPACITY,
  },
  trendSegment: {
    position: 'absolute',
    height: TREND_LINE_THICKNESS,
    borderRadius: Radius.full,
    backgroundColor: colors.sageDeep,
  },
  strengthChartContainer: {
    height: 80,
    marginBottom: Spacing.lg,
  },
  /** Full-width sage-tint background — represents the area fill under the line */
  areaBackground: {
    ...StyleSheet.absoluteFill,
    backgroundColor: colors.sageTint,
    borderRadius: Radius.sm,
    opacity: 0.55,
  },
  lineLayer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    top: 0,
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
  },
  barColumn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'flex-end',
    height: '100%',
    marginHorizontal: 1,
  },
  bar: {
    width: '80%',
    maxWidth: 8,
    borderTopLeftRadius: 3,
    borderTopRightRadius: 3,
  },
  /** sageDeep circle — the last/current data point dot per DESIGN.md §5 */
  lastDot: {
    width: 9,
    height: 9,
    borderRadius: Radius.full,
    backgroundColor: colors.sageDeep,
    marginBottom: Spacing.xs,
  },
  strengthLastDot: {
    width: 9,
    height: 9,
    borderRadius: Radius.full,
    backgroundColor: colors.sageDeep,
    position: 'absolute',
    top: Spacing.sm,
  },
  barDateLabel: {
    position: 'absolute',
    bottom: -16,
    fontFamily: Typography.body,
    fontSize: Typography.sizes.micro,
    color: colors.textMuted,
  },
  chartMeta: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: Spacing.lg,
  },
  chartMetaText: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.xs,
    color: colors.textSecondary,
  },
  emptyText: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.sm,
    color: colors.textMuted,
    fontStyle: 'italic',
  },

  // ── Consistency grid ─────────────────────────────────────────────────────────
  dotGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm - 2,
    marginBottom: Spacing.md,
  },
  dot: {
    width: 30,
    aspectRatio: 1,
    borderRadius: Radius.sm - 4,
  },
  legend: {
    flexDirection: 'row',
    gap: Spacing.md,
    flexWrap: 'wrap',
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  legendSwatch: {
    width: 9,
    height: 9,
    borderRadius: 3,
  },
  legendLabel: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.xs,
    fontWeight: Typography.weights.semibold,
    color: colors.textSecondary,
  },

  // ── Streaks card ─────────────────────────────────────────────────────────────
  streakRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: Spacing.sm,
  },
  streakHeaderRow: {
    marginBottom: Spacing.xs,
  },
  streakLabel: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.xs,
    color: colors.textSecondary,
    flex: 1,
  },
  streakHeaderText: {
    fontFamily: Typography.label,
    fontSize: Typography.sizes.micro,
    fontWeight: Typography.weights.bold,
    letterSpacing: Typography.letterSpacing.caps,
    textTransform: 'uppercase',
    color: colors.textMuted,
  },
  streakValueLabel: {
    fontFamily: Typography.label,
    fontSize: Typography.sizes.micro,
    fontWeight: Typography.weights.bold,
    color: colors.textMuted,
    width: 56,
    textAlign: 'center',
  },
  streakValueCell: {
    width: 56,
    alignItems: 'center',
  },

  // ── Rolling stats card ────────────────────────────────────────────────────────
  statRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: Spacing.sm,
    gap: Spacing.sm,
  },
  statLabel: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.xs,
    color: colors.textSecondary,
    width: 90,
  },
  statBar: {
    flex: 1,
  },
  statBarSpacer: {
    flex: 1,
  },

  // ── Nutrition section divider ──────────────────────────────────────────────
  sectionDivider: {
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.xs,
  },
  sectionDividerText: {
    fontFamily: Typography.label,
    fontSize: 10,
    fontWeight: Typography.weights.bold,
    letterSpacing: 1.1,
    textTransform: 'uppercase',
    color: colors.textMuted,
  },

  // ── Macro trend chart ──────────────────────────────────────────────────────
  macroChartBlock: {
    marginBottom: Spacing.md,
  },
  macroChartHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.xs,
  },
  macroChartLabel: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.xs,
    fontWeight: Typography.weights.semibold,
    color: colors.textSecondary,
  },
  macroChartValue: {
    fontFamily: Typography.label,
    fontSize: Typography.sizes.xs,
    fontWeight: Typography.weights.bold,
    color: colors.textMuted,
  },
  macroChartContainer: {
    height: 56,
    position: 'relative',
    marginBottom: Spacing.xs,
  },
  macroChartBg: {
    ...StyleSheet.absoluteFill,
    borderRadius: Radius.sm,
  },
  /** Hairline reference at the top of the chart = 100% of goal */
  macroGoalLine: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: colors.line2,
  },
  macroBarsLayer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    top: 0,
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
  },
  macroBarCol: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'flex-end',
    height: '100%',
    marginHorizontal: 1,
  },
  macroBar: {
    width: '75%',
    maxWidth: 10,
    borderTopLeftRadius: 3,
    borderTopRightRadius: 3,
  },
  macroBarDateLabel: {
    position: 'absolute',
    bottom: -14,
    fontFamily: Typography.body,
    fontSize: 8,
    color: colors.textMuted,
  },
  macroGoalAnnotation: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.micro,
    color: colors.textMuted,
    textAlign: 'right',
    marginTop: Spacing.lg,
  },

  // ── Plan adherence row ─────────────────────────────────────────────────────
  adherenceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: Spacing.sm,
    gap: Spacing.sm,
  },
  adherenceLabel: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.xs,
    color: colors.textSecondary,
    width: 90,
  },
  adherenceBar: {
    flex: 1,
  },

  // ── Insight subheading ─────────────────────────────────────────────────────
  insightSubheading: {
    fontFamily: Typography.label,
    fontSize: Typography.sizes.micro,
    fontWeight: Typography.weights.bold,
    letterSpacing: Typography.letterSpacing.caps,
    textTransform: 'uppercase',
    color: colors.textMuted,
    marginTop: Spacing.sm,
    marginBottom: Spacing.xs,
  },

  // ── Recipe rank list ───────────────────────────────────────────────────────
  recipeRankList: {
    gap: Spacing.xs,
  },
  recipeRankRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  recipeRankBadge: {
    width: 20,
    height: 20,
    borderRadius: Radius.full,
    backgroundColor: colors.clayTint,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  recipeRankBadgeSage: {
    backgroundColor: colors.sageTint,
  },
  recipeRankNum: {
    fontFamily: Typography.label,
    fontSize: Typography.sizes.micro,
    fontWeight: Typography.weights.bold,
    color: colors.clayDeep,
  },
  recipeRankNumSage: {
    color: colors.sageDeep,
  },
  recipeRankTitle: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.xs,
    color: colors.textSecondary,
    flex: 1,
  },

  // ── Average macros stat row ────────────────────────────────────────────────
  avgMacrosRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
    marginTop: Spacing.xs,
  },
  avgMacroCell: {
    flex: 1,
    alignItems: 'center',
    backgroundColor: colors.canvasSunken,
    borderRadius: Radius.sm,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.xs,
  },
  avgMacroValue: {
    fontFamily: Typography.display,
    fontSize: Typography.sizes.md,
    fontWeight: Typography.weights.semibold,
    color: colors.clayDeep,
    lineHeight: 18,
  },
  avgMacroUnit: {
    fontFamily: Typography.label,
    fontSize: 8,
    fontWeight: Typography.weights.bold,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    color: colors.textMuted,
    marginTop: 2,
  },
  avgMacroSample: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.micro,
    color: colors.textMuted,
    marginTop: Spacing.xs,
    textAlign: 'right',
  },

  // ── Inventory snapshot ─────────────────────────────────────────────────────
  inventorySummaryRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
    marginTop: Spacing.xs,
    marginBottom: Spacing.sm,
  },
  inventoryStatCell: {
    flex: 1,
    backgroundColor: colors.sageTint,
    borderRadius: Radius.sm,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.xs,
    alignItems: 'center',
  },
  inventoryStatValue: {
    fontFamily: Typography.display,
    fontSize: Typography.sizes.lg,
    fontWeight: Typography.weights.semibold,
    color: colors.sageDeep,
    lineHeight: 20,
  },
  inventoryStatLabel: {
    fontFamily: Typography.label,
    fontSize: 8,
    fontWeight: Typography.weights.bold,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    color: colors.textMuted,
    marginTop: 2,
  },
  inventoryItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: Spacing.xs,
    gap: Spacing.sm,
  },
  inventoryItemTitle: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.xs,
    color: colors.textSecondary,
    flex: 1,
  },
  inventoryMoreLabel: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.xs,
    color: colors.textMuted,
    fontStyle: 'italic',
    marginTop: Spacing.xs,
  },

  // ── Hydration summary card (#283) ──────────────────────────────────────────
  hydAvgRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
    marginBottom: Spacing.md,
  },
  hydAvgCell: {
    flex: 1,
    backgroundColor: colors.skyTint,
    borderRadius: Radius.sm,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.xs,
    alignItems: 'center',
  },
  hydAvgValue: {
    fontFamily: Typography.display,
    fontSize: Typography.sizes.md,
    fontWeight: Typography.weights.semibold,
    color: colors.skyDeep,
    lineHeight: 18,
  },
  hydAvgUnit: {
    fontFamily: Typography.label,
    fontSize: 8,
    fontWeight: Typography.weights.bold,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    color: colors.textMuted,
    marginTop: 2,
  },
  hydAdherenceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    marginBottom: Spacing.md,
  },
  hydAdherenceLabel: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.xs,
    color: colors.textSecondary,
    width: 90,
  },
  hydAdherenceBar: {
    flex: 1,
  },
  hydChartContainer: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    backgroundColor: colors.skyTint,
    borderRadius: Radius.sm,
    padding: Spacing.xs,
    overflow: 'hidden',
  },
  hydBarCol: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'flex-end',
    height: '100%',
    marginHorizontal: 1,
  },
  hydBar: {
    width: '80%',
    maxWidth: 10,
    borderTopLeftRadius: 3,
    borderTopRightRadius: 3,
  },
  hydBarLabel: {
    position: 'absolute',
    bottom: -14,
    fontFamily: Typography.body,
    fontSize: 8,
    color: colors.textMuted,
  },

  // ── Body measurements trend card (#283) ───────────────────────────────────
  measureTrendGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
    marginBottom: Spacing.sm,
  },
  measureTrendCell: {
    flex: 1,
    minWidth: 56,
    backgroundColor: colors.clayTint,
    borderRadius: Radius.sm,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.xs,
    alignItems: 'center',
  },
  measureTrendLabel: {
    fontFamily: Typography.label,
    fontSize: 8,
    fontWeight: Typography.weights.bold,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    color: colors.clayDeep,
    marginBottom: 2,
  },
  measureTrendValue: {
    fontFamily: Typography.display,
    fontSize: Typography.sizes.md,
    fontWeight: Typography.weights.semibold,
    color: colors.textPrimary,
    lineHeight: 18,
  },
  measureTrendUnit: {
    fontFamily: Typography.label,
    fontSize: 8,
    fontWeight: Typography.weights.bold,
    textTransform: 'uppercase',
    letterSpacing: 0.3,
    color: colors.textMuted,
    marginTop: 1,
  },
  measureTrendDelta: {
    fontFamily: Typography.title,
    fontSize: Typography.sizes.micro,
    marginTop: 2,
  },
  measureLastDate: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.micro,
    color: colors.textMuted,
    textAlign: 'right',
    marginTop: Spacing.xs,
  },

  // ── Lifting / PRs section (#285) ──────────────────────────────────────────
  prExerciseBlock: {
    marginBottom: Spacing.md,
    paddingBottom: Spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  prExerciseName: {
    fontFamily: Typography.title,
    fontSize: Typography.sizes.sm,
    fontWeight: Typography.weights.semibold,
    color: colors.textPrimary,
    marginBottom: Spacing.sm,
  },
  prStatsRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  prStatCell: {
    flex: 1,
    backgroundColor: colors.sageTint,
    borderRadius: Radius.sm,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.xs,
    alignItems: 'center',
  },
  prStatValue: {
    fontFamily: Typography.display,
    fontSize: Typography.sizes.md,
    fontWeight: Typography.weights.semibold,
    color: colors.textPrimary,
    lineHeight: 18,
  },
  prStatLabel: {
    fontFamily: Typography.label,
    fontSize: 8,
    fontWeight: Typography.weights.bold,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    color: colors.textMuted,
    marginTop: 2,
    textAlign: 'center',
  },
  prStatDate: {
    fontFamily: Typography.body,
    fontSize: 8,
    color: colors.textMuted,
    marginTop: 2,
    textAlign: 'center',
  },
  liftChartContainer: {
    height: 72,
    marginBottom: Spacing.lg,
  },
  exercisePickerRow: {
    marginBottom: Spacing.md,
  },
  exercisePickerContent: {
    gap: Spacing.sm,
    paddingVertical: Spacing.xs,
  },
  exercisePickerPill: {
    borderRadius: Radius.full,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs,
    backgroundColor: colors.canvasSunken,
    borderWidth: 1,
    borderColor: colors.line2,
  },
  exercisePickerPillActive: {
    backgroundColor: colors.sageFill,
    borderColor: colors.sageFill,
  },
  exercisePickerPillText: {
    fontFamily: Typography.label,
    fontSize: Typography.sizes.xs,
    fontWeight: Typography.weights.bold,
    color: colors.textMuted,
    letterSpacing: 0.3,
  },
  exercisePickerPillTextActive: {
    color: colors.textOnSage,
  },
}));
