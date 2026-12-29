import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  ActivityIndicator,
  Image,
  TouchableOpacity,
  Alert,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Spacing, Typography, Radius } from '../theme/tokens';
import { makeStyles, useTheme } from '../theme/ThemeProvider';
import { fetchMealById, MealDetail } from '../api/mealdb';
import { useRoute } from '@react-navigation/native';
import { Card, Row, Pill } from '../components';
import { importRecipe as dbImportRecipe, getRecipeById } from '../db/database';
import { buildImportResult, mealDbRecipeId } from '../nutrition/importRecipe';

// ─── Section label ────────────────────────────────────────────────────────────

function SectionLabel({ text }: { text: string }) {
  const styles = useStyles();
  return <Text style={styles.sectionLabel}>{text}</Text>;
}

// ─── Loading / error states ───────────────────────────────────────────────────

function LoadingView() {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <View style={styles.centred}>
      <ActivityIndicator size="large" color={colors.sage} />
    </View>
  );
}

function ErrorView({ onRetry }: { onRetry: () => void }) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <View style={styles.centred}>
      <Ionicons name="cloud-offline-outline" size={40} color={colors.textMuted} />
      <Text style={styles.errorTitle}>Couldn&rsquo;t load this recipe</Text>
      <Text style={styles.errorSubtitle}>Check your connection and try again</Text>
      <TouchableOpacity
        style={styles.retryBtn}
        onPress={onRetry}
        activeOpacity={0.78}
        accessibilityRole="button"
        accessibilityLabel="Retry loading recipe"
      >
        <Text style={styles.retryBtnText}>Retry</Text>
      </TouchableOpacity>
    </View>
  );
}

function notLookedUpSentence(count: number): string {
  if (count === 1) {
    return "1 ingredient couldn't be looked up right now and counts as 0. Open the recipe in the editor later and save it to look it up.";
  }
  return `${count} ingredients couldn't be looked up right now and count as 0. Open the recipe in the editor later and save it to look them up.`;
}

// ─── Main Screen ──────────────────────────────────────────────────────────────

export default function DiscoverDetailScreen() {
  const { colors } = useTheme();
  const styles = useStyles();
  const route = useRoute<any>();
  const { mealId } = route.params || {};

  const [meal, setMeal] = useState<MealDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  // Import state
  const [importing, setImporting] = useState(false);
  const [importDone, setImportDone] = useState(false);
  const [alreadyInLibrary, setAlreadyInLibrary] = useState(false);
  const [importEstimated, setImportEstimated] = useState<string[]>([]);
  const [importNotLookedUp, setImportNotLookedUp] = useState<string[]>([]);

  const loadController = useRef<AbortController | null>(null);
  const importController = useRef<AbortController | null>(null);

  useEffect(
    () => () => {
      loadController.current?.abort();
      importController.current?.abort();
    },
    [],
  );

  const load = async (id: string) => {
    loadController.current?.abort();
    const controller = new AbortController();
    loadController.current = controller;
    setLoading(true);
    setError(false);
    try {
      const data = await fetchMealById(id, controller.signal);
      if (controller.signal.aborted) return;
      setMeal(data);
    } catch {
      if (controller.signal.aborted) return;
      setError(true);
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  };

  const handleCancelImport = () => {
    importController.current?.abort();
  };

  const handleImport = async () => {
    if (!meal || importing || importDone) return;
    const controller = new AbortController();
    importController.current = controller;
    setImporting(true);
    try {
      const result = await buildImportResult(meal, undefined, controller.signal);
      if (controller.signal.aborted) return;
      const wasNew = await dbImportRecipe(result.recipe);
      if (!wasNew) {
        Alert.alert(
          'Already in your library',
          `"${meal.name}" is already in your recipe library.`,
        );
        setAlreadyInLibrary(true);
        setImportDone(true);
        return;
      }
      setImportEstimated(result.estimatedIngredients);
      setImportNotLookedUp(result.notLookedUpIngredients);
      setImportDone(true);
      const macros = result.recipe;
      const estimatedNote =
        result.estimatedIngredients.length > 0
          ? `\n\nNote: macros are estimated — ${result.estimatedIngredients.length} ingredient${result.estimatedIngredients.length === 1 ? '' : 's'} had no nutritional data.`
          : '';
      const notLookedUpNote =
        result.notLookedUpIngredients.length > 0
          ? `${estimatedNote ? '\n' : '\n\n'}${notLookedUpSentence(result.notLookedUpIngredients.length)}`
          : '';
      Alert.alert(
        'Imported!',
        `"${meal.name}" has been added to your recipe library.\n\n${macros.calories} kcal · ${macros.protein}g protein · ${macros.carbs}g carbs · ${macros.fat}g fat (per serving)${estimatedNote}${notLookedUpNote}`,
      );
    } catch {
      if (!controller.signal.aborted) {
        Alert.alert('Import failed', 'Something went wrong. Please try again.');
      }
    } finally {
      if (importController.current === controller) importController.current = null;
      setImporting(false);
    }
  };

  useEffect(() => {
    if (mealId) load(mealId);
  }, [mealId]);

  // When a meal loads, check if it is already in the library
  useEffect(() => {
    if (!meal) return;
    const checkAlreadyImported = async () => {
      try {
        const existing = await getRecipeById(mealDbRecipeId(meal.id));
        if (existing) {
          setAlreadyInLibrary(true);
          setImportDone(true);
        }
      } catch {
        // Non-fatal — worst case the button shows and the user gets the "already imported" alert
      }
    };
    checkAlreadyImported();
  }, [meal]);

  if (loading) return <LoadingView />;
  if (error) return <ErrorView onRetry={() => load(mealId)} />;
  if (!meal) {
    return (
      <View style={styles.centred}>
        <Text style={styles.errorTitle}>Recipe not found</Text>
      </View>
    );
  }

  // Split instructions into paragraphs (TheMealDB uses \r\n or \n)
  const instructionSteps = meal.instructions
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  return (
    <View style={styles.container}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* ── Hero image ──────────────────────────────────────────────────── */}
        {meal.thumb ? (
          <View style={styles.heroImageContainer}>
            <Image
              source={{ uri: meal.thumb }}
              style={styles.heroImage}
              resizeMode="cover"
            />
          </View>
        ) : (
          <View style={[styles.heroImage, styles.heroImagePlaceholder]}>
            <Ionicons name="restaurant-outline" size={48} color={colors.textMuted} />
          </View>
        )}

        {/* ── Title + category/area pills ─────────────────────────────────── */}
        <Card style={styles.heroCard}>
          <Text style={styles.heroTitle}>{meal.name}</Text>
          <View style={styles.pillRow}>
            {meal.category ? <Pill label={meal.category} accent="sage" /> : null}
            {meal.area ? <Pill label={meal.area} accent="clay" /> : null}
            {meal.tags.map((tag) => (
              <Pill key={tag} label={tag} accent="gold" />
            ))}
          </View>
        </Card>

        {/* ── Ingredients ─────────────────────────────────────────────────── */}
        {meal.ingredients.length > 0 && (
          <View style={styles.section}>
            <SectionLabel text="INGREDIENTS" />
            <Card style={styles.listCard}>
              {meal.ingredients.map((ing, idx) => (
                <React.Fragment key={idx}>
                  <Row
                    title={ing.ingredient}
                    trailing={
                      ing.measure ? (
                        <Text style={styles.measureText}>{ing.measure}</Text>
                      ) : null
                    }
                    style={styles.ingredientRow}
                  />
                  {idx < meal.ingredients.length - 1 && (
                    <View style={styles.rowDivider} />
                  )}
                </React.Fragment>
              ))}
            </Card>
          </View>
        )}

        {/* ── Instructions ────────────────────────────────────────────────── */}
        {instructionSteps.length > 0 && (
          <View style={styles.section}>
            <SectionLabel text="INSTRUCTIONS" />
            <Card style={styles.methodCard}>
              {instructionSteps.length > 1 ? (
                instructionSteps.map((step, idx) => (
                  <View key={idx} style={styles.stepRow}>
                    <View style={styles.stepNumber}>
                      <Text style={styles.stepNumberText}>{idx + 1}</Text>
                    </View>
                    <Text style={styles.stepText}>{step}</Text>
                  </View>
                ))
              ) : (
                <Text style={styles.bodyText}>{meal.instructions}</Text>
              )}
            </Card>
          </View>
        )}

        {/* ── Import action ────────────────────────────────────────────────── */}
        <View style={styles.section}>
          {importDone ? (
            <Card style={styles.importSuccessCard}>
              <View style={styles.importRow}>
                <View style={styles.importIconChip}>
                  <Ionicons name="checkmark-outline" size={18} color={colors.sageDeep} />
                </View>
                <View style={styles.importText}>
                  <Text style={styles.importTitle}>Added to your library</Text>
                  {importEstimated.length > 0 ? (
                    <Text style={styles.importSubtitle}>
                      Macros estimated — {importEstimated.length} ingredient
                      {importEstimated.length === 1 ? '' : 's'} had no nutritional data
                    </Text>
                  ) : importNotLookedUp.length === 0 ? (
                    <Text style={styles.importSubtitle}>
                      {alreadyInLibrary ? 'In your library' : 'Macros estimated from the ingredients'}
                    </Text>
                  ) : null}
                  {importNotLookedUp.length > 0 ? (
                    <Text style={styles.importSubtitle}>
                      {notLookedUpSentence(importNotLookedUp.length)}
                    </Text>
                  ) : null}
                </View>
              </View>
            </Card>
          ) : (
            <TouchableOpacity
              activeOpacity={0.78}
              onPress={handleImport}
              disabled={importing}
              accessibilityRole="button"
              accessibilityLabel="Import to my recipes"
            >
              <Card style={[styles.importCard, importing && styles.importCardBusy]}>
                <View style={styles.importRow}>
                  {importing ? (
                    <ActivityIndicator
                      size="small"
                      color={colors.sageDeep}
                      style={styles.importSpinner}
                    />
                  ) : (
                    <View style={styles.importIconChip}>
                      <Ionicons name="download-outline" size={18} color={colors.sageDeep} />
                    </View>
                  )}
                  <View style={styles.importText}>
                    <Text style={styles.importTitle}>
                      {importing ? 'Importing…' : 'Import to my recipes'}
                    </Text>
                    <Text style={styles.importSubtitle}>
                      {importing
                        ? 'Computing macros and saving…'
                        : 'Adds this meal to your recipe library'}
                    </Text>
                  </View>
                  {!importing && (
                    <Ionicons name="chevron-forward-outline" size={16} color={colors.textMuted} />
                  )}
                </View>
              </Card>
            </TouchableOpacity>
          )}
          {importing && !importDone && (
            <TouchableOpacity
              style={styles.cancelBtn}
              onPress={handleCancelImport}
              activeOpacity={0.78}
              accessibilityRole="button"
              accessibilityLabel="Cancel import"
            >
              <Text style={styles.cancelBtnText}>Cancel</Text>
            </TouchableOpacity>
          )}
        </View>

        <View style={{ height: Spacing.xxl }} />
      </ScrollView>
    </View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const useStyles = makeStyles((colors) => ({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },

  // ── Centred states ────────────────────────────────────────────────────────
  centred: {
    flex: 1,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.xxl,
    gap: Spacing.md,
  },
  errorTitle: {
    fontFamily: Typography.display,
    fontSize: Typography.sizes.lg,
    color: colors.textPrimary,
    letterSpacing: -0.3,
    textAlign: 'center',
  },
  errorSubtitle: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.sm,
    color: colors.textMuted,
    textAlign: 'center',
    lineHeight: Typography.sizes.sm * 1.55,
  },
  retryBtn: {
    backgroundColor: colors.sageFill,
    borderRadius: 13,
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.xl,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  retryBtnText: {
    fontFamily: Typography.title,
    fontSize: Typography.sizes.sm,
    color: colors.surface,
  },

  scrollContent: {
    gap: Spacing.lg,
    paddingBottom: Spacing.xxl,
  },

  // ── Hero image ────────────────────────────────────────────────────────────
  heroImageContainer: {
    marginHorizontal: Spacing.lg,
    marginTop: Spacing.lg,
    borderRadius: Radius.lg,
    overflow: 'hidden',
  },
  heroImage: {
    width: '100%',
    height: 220,
    borderRadius: Radius.lg,
  },
  heroImagePlaceholder: {
    backgroundColor: colors.canvasSunken,
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: Spacing.lg,
    marginTop: Spacing.lg,
  },

  // ── Hero card ─────────────────────────────────────────────────────────────
  heroCard: {
    marginHorizontal: Spacing.lg,
    gap: Spacing.md,
  },
  heroTitle: {
    fontFamily: Typography.display,
    fontSize: Typography.sizes.xl,
    color: colors.textPrimary,
    letterSpacing: -0.5,
    lineHeight: Typography.sizes.xl * 1.2,
  },
  pillRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.xs,
  },

  // ── Section label ─────────────────────────────────────────────────────────
  sectionLabel: {
    fontFamily: Typography.label,
    fontSize: Typography.sizes.xs,
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 1.2,
    paddingHorizontal: Spacing.xs,
    marginBottom: Spacing.sm,
  },
  section: {
    paddingHorizontal: Spacing.lg,
  },

  // ── Ingredients list ──────────────────────────────────────────────────────
  listCard: {
    padding: 0,
    overflow: 'hidden',
  },
  ingredientRow: {
    borderRadius: 0,
  },
  rowDivider: {
    height: 1,
    backgroundColor: colors.border,
    marginHorizontal: Spacing.lg,
  },
  measureText: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.sm,
    color: colors.textMuted,
  },

  // ── Instructions ──────────────────────────────────────────────────────────
  methodCard: {
    padding: Spacing.lg,
    gap: Spacing.md,
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.md,
  },
  stepNumber: {
    width: 24,
    height: 24,
    borderRadius: Radius.full,
    backgroundColor: colors.sageTint,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
    flexShrink: 0,
  },
  stepNumberText: {
    fontFamily: Typography.label,
    fontSize: Typography.sizes.xs,
    color: colors.sageDeep,
    fontWeight: Typography.weights.bold,
  },
  stepText: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.sm,
    color: colors.textSecondary,
    lineHeight: Typography.sizes.sm * 1.55,
    flex: 1,
  },
  bodyText: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.sm,
    color: colors.textSecondary,
    lineHeight: Typography.sizes.sm * 1.55,
  },

  // ── Import action card ────────────────────────────────────────────────────
  importCard: {
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: colors.sageTint,
    backgroundColor: colors.surface,
  },
  importCardBusy: {
    opacity: 0.7,
  },
  importSuccessCard: {
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: colors.sageTint,
    backgroundColor: colors.sageTint,
  },
  importRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  importIconChip: {
    width: 36,
    height: 36,
    borderRadius: Radius.sm,
    backgroundColor: colors.sageTint,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  cancelBtn: {
    alignSelf: 'center',
    minHeight: 48,
    paddingHorizontal: Spacing.xl,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelBtnText: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.md,
    color: colors.sageDeep,
  },
  importSpinner: {
    width: 36,
    height: 36,
    flexShrink: 0,
  },
  importText: {
    flex: 1,
    gap: Spacing.xs,
  },
  importTitle: {
    fontFamily: Typography.title,
    fontSize: Typography.sizes.sm,
    color: colors.sageDeep,
  },
  importSubtitle: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.xs,
    color: colors.textMuted,
  },
}));
