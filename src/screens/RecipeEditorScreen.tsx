/**
 * RecipeEditorScreen.tsx
 *
 * Single screen for both CREATE and EDIT modes:
 *   - No recipeId param  → create mode (empty form, custom-<timestamp> id)
 *   - recipeId param     → edit mode (prefilled from recipe_library)
 *
 * Live macro preview is computed from the current ingredient list using
 * the same engine as the import pipeline:
 *   computeRecipeMacros() (local NUTRITION_TABLE) + lookupNutrition() (OFF).
 * Values from the recipe page replace that estimate until Recompute is tapped.
 *
 * Styling: Verdure design system only — tokens from src/theme/tokens.ts.
 * No raw hex, no magic numbers. Outline Ionicons only.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute } from '@react-navigation/native';
import {
  createRecipe,
  getRecipeById,
  getRecipeCategories,
  isSeededRecipe,
  Recipe,
  RecipeIngredient,
  updateRecipe,
} from '../db/database';
import { computeRecipeMacros, ComputeIngredient } from '../nutrition/computeMacros';
import { lookupNutrition, OFFNutrition } from '../api/openfoodfacts';
import type { RecipeDraft } from '../api/recipeHtml';
import { normaliseIngredientName } from '../nutrition/units';
import { NUTRITION_TABLE } from '../nutrition/nutritionTable';
import { Card, Button, ScreenHeader } from '../components';
import { Radius, Spacing, Typography } from '../theme/tokens';
import { makeStyles, useTheme } from '../theme/ThemeProvider';

// ─── Types ────────────────────────────────────────────────────────────────────

/** Mutable row in the ingredient editor list. */
interface IngredientRow {
  key: string;        // local React key (UUID-ish)
  name: string;
  quantity: string;   // string so TextInput can show partial input
  unit: string;
}

interface ComputedMacros {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
}

// ─── Constants ────────────────────────────────────────────────────────────────

const UNIT_OPTIONS = ['g', 'ml', 'whole', 'tsp', 'tbsp', 'cup', 'oz', 'clove', 'slice', 'pinch'];

const KNOWN_CATEGORIES = [
  'Fresh & Fridge',
  'Quick Cook',
  'Freezer Batch',
  'Freezer Sauce',
  'Imported',
];

const DEFAULT_SERVINGS = '4';
const DEFAULT_PREP = '30';
const SAVE_RECOMPUTE_DEADLINE_MS = 10_000;

// ─── Helpers ──────────────────────────────────────────────────────────────────

let _rowCounter = 0;
function newKey(): string {
  return `row-${Date.now()}-${++_rowCounter}`;
}

function rowsToIngredients(rows: IngredientRow[]): RecipeIngredient[] {
  return rows
    .filter((r) => r.name.trim() !== '')
    .map((r) => {
      const quantity = parseFloat(r.quantity);
      return {
        name: r.name.trim(),
        baseQuantity: Number.isFinite(quantity) && quantity > 0 ? quantity : 0,
        unit: r.unit,
      };
    });
}

function withQuantity(ingredients: RecipeIngredient[]): RecipeIngredient[] {
  return ingredients.filter((i) => i.baseQuantity > 0);
}

function draftRows(draft: RecipeDraft): IngredientRow[] {
  const rows = draft.ingredients.map((ing) => ({
    key: newKey(),
    name: ing.name,
    quantity: ing.quantity > 0 ? String(ing.quantity) : '',
    unit: ing.unit,
  }));
  return rows.length > 0 ? rows : [{ key: newKey(), name: '', quantity: '', unit: 'g' }];
}

function readNutrition(value: unknown): ComputedMacros | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const { calories, protein, carbs, fat } = value as ComputedMacros;
  return [calories, protein, carbs, fat].every(Number.isFinite)
    ? { calories, protein, carbs, fat }
    : undefined;
}

function readDraft(params: unknown): RecipeDraft | null {
  if (typeof params !== 'object' || params === null) return null;
  const { recipeId, draft } = params as { recipeId?: unknown; draft?: unknown };
  if (recipeId || typeof draft !== 'object' || draft === null) return null;
  const d = draft as Partial<RecipeDraft>;
  if (typeof d.title !== 'string' || typeof d.instructions !== 'string') return null;
  if (!Array.isArray(d.ingredients)) return null;
  return {
    title: d.title,
    servings: typeof d.servings === 'number' ? d.servings : null,
    prepMinutes: typeof d.prepMinutes === 'number' ? d.prepMinutes : null,
    instructions: d.instructions,
    nutrition: readNutrition(d.nutrition),
    ingredients: d.ingredients.filter(
      (i): i is RecipeDraft['ingredients'][number] =>
        typeof i === 'object' &&
        i !== null &&
        typeof i.name === 'string' &&
        typeof i.quantity === 'number' &&
        typeof i.unit === 'string',
    ),
  };
}

function ingredientsToRows(ingredients: RecipeIngredient[]): IngredientRow[] {
  return ingredients.map((ing) => ({
    key: newKey(),
    name: ing.name,
    quantity: String(ing.baseQuantity),
    unit: ing.unit,
  }));
}

function macroInputsKey(ingredients: RecipeIngredient[], servings: number): string {
  return JSON.stringify([ingredients, servings]);
}

// ─── Main Screen ──────────────────────────────────────────────────────────────

export default function RecipeEditorScreen() {
  const { colors } = useTheme();
  const styles = useStyles();
  const route = useRoute<any>();
  const navigation = useNavigation<any>();
  const { recipeId } = route.params ?? {};
  const isEdit = Boolean(recipeId);
  const [draft] = useState(() => readDraft(route.params));

  // ── Form state ────────────────────────────────────────────────────────────
  const [title, setTitle] = useState(draft?.title ?? '');
  const [category, setCategory] = useState('Fresh & Fridge');
  const [customCategory, setCustomCategory] = useState('');
  const [showCustomCategory, setShowCustomCategory] = useState(false);
  const [servings, setServings] = useState(
    draft?.servings != null ? String(draft.servings) : DEFAULT_SERVINGS,
  );
  const [prepTime, setPrepTime] = useState(
    draft?.prepMinutes != null ? String(draft.prepMinutes) : DEFAULT_PREP,
  );
  const [ingredients, setIngredients] = useState<IngredientRow[]>(() =>
    draft ? draftRows(draft) : [{ key: newKey(), name: '', quantity: '', unit: 'g' }],
  );
  const [instructions, setInstructions] = useState(draft?.instructions ?? '');
  const [freezerTips, setFreezerTips] = useState('');

  // ── Category picker state ─────────────────────────────────────────────────
  const [categories, setCategories] = useState<string[]>(KNOWN_CATEGORIES);
  const [showCategoryPicker, setShowCategoryPicker] = useState(false);

  // ── Macro preview state ───────────────────────────────────────────────────
  const [macros, setMacros] = useState<ComputedMacros | null>(null);
  // While set, these are shown and saved instead of the estimate.
  const [pageMacros, setPageMacros] = useState<ComputedMacros | null>(draft?.nutrition ?? null);
  const [macroLoading, setMacroLoading] = useState(false);
  const [estimatedIngredients, setEstimatedIngredients] = useState<string[]>([]);
  const [notLookedUpIngredients, setNotLookedUpIngredients] = useState<string[]>([]);

  // ── Loading / saving state ────────────────────────────────────────────────
  const [loading, setLoading] = useState(isEdit);
  const [saving, setSaving] = useState(false);
  const [closing, setClosing] = useState(false);
  const locked = saving || closing;

  // ── Refs ──────────────────────────────────────────────────────────────────
  const recomputeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lookupController = useRef<AbortController | null>(null);
  const latestRecompute = useRef<{ inputs: string; result: Promise<ComputedMacros | null> } | null>(null);
  const resolvedLookups = useRef<Record<string, OFFNutrition>>({});
  const noDataLookups = useRef<Set<string>>(new Set());

  const mounted = useRef(true);
  const savingRef = useRef(false);

  useEffect(
    () => () => {
      mounted.current = false;
      lookupController.current?.abort();
    },
    [],
  );

  // ── Load existing recipe in edit mode ────────────────────────────────────

  useEffect(() => {
    if (isEdit) {
      loadRecipe();
    }
    loadCategories();
  }, []);

  const loadRecipe = async () => {
    try {
      const data = await getRecipeById(recipeId);
      if (!data) {
        Alert.alert('Error', 'Recipe not found.');
        navigation.goBack();
        return;
      }
      setTitle(data.title);
      setServings(String(data.defaultServings));
      setPrepTime(String(data.prepTimeMinutes));
      setInstructions(data.instructions ?? '');
      setFreezerTips(data.freezerTips ?? '');
      if (data.macros_source === 'page') {
        const { calories, protein, carbs, fat } = data;
        setPageMacros({ calories, protein, carbs, fat });
      }
      setIngredients(
        data.ingredients.length > 0
          ? ingredientsToRows(data.ingredients)
          : [{ key: newKey(), name: '', quantity: '', unit: 'g' }],
      );

      // Category
      if (KNOWN_CATEGORIES.includes(data.category)) {
        setCategory(data.category);
        setShowCustomCategory(false);
      } else {
        setCategory('__custom__');
        setCustomCategory(data.category);
        setShowCustomCategory(true);
      }
    } catch {
      Alert.alert('Error', 'Failed to load recipe.');
      navigation.goBack();
    } finally {
      setLoading(false);
    }
  };

  const loadCategories = async () => {
    try {
      const dbCats = await getRecipeCategories();
      // Merge with known categories, deduplicate, keep order
      const merged = Array.from(new Set([...KNOWN_CATEGORIES, ...dbCats]));
      setCategories(merged);
    } catch {
      // Non-fatal — use default list
    }
  };

  // ── Live macro recompute ──────────────────────────────────────────────────

  const scheduleMacroRecompute = useCallback(() => {
    if (recomputeTimer.current) {
      clearTimeout(recomputeTimer.current);
    }
    recomputeTimer.current = setTimeout(() => {
      recomputeMacros();
    }, 600);
  }, [ingredients, servings]);

  useEffect(() => {
    if (!pageMacros) scheduleMacroRecompute();
    return () => {
      if (recomputeTimer.current) clearTimeout(recomputeTimer.current);
    };
  }, [ingredients, servings]);

  const recomputeMacros = (): Promise<ComputedMacros | null> => {
    const validIngredients = withQuantity(rowsToIngredients(ingredients));
    const numServings = Math.max(1, parseInt(servings, 10) || 1);
    const result = runMacroRecompute(validIngredients, numServings);
    latestRecompute.current = { inputs: macroInputsKey(validIngredients, numServings), result };
    return result;
  };

  const showUnmatched = (unmatched: string[], notLookedUp: Set<string>) => {
    setEstimatedIngredients(unmatched.filter((n) => !notLookedUp.has(n)));
    setNotLookedUpIngredients(unmatched.filter((n) => notLookedUp.has(n)));
  };

  const runMacroRecompute = async (
    validIngredients: RecipeIngredient[],
    numServings: number,
  ): Promise<ComputedMacros | null> => {
    lookupController.current?.abort();
    lookupController.current = null;

    if (validIngredients.length === 0) {
      setMacros(null);
      setEstimatedIngredients([]);
      setNotLookedUpIngredients([]);
      setMacroLoading(false);
      return null;
    }

    const controller = new AbortController();
    lookupController.current = controller;
    const { signal } = controller;

    setMacroLoading(true);
    try {
      const offOverrides: Record<string, OFFNutrition> = {};
      resolvedLookups.current = offOverrides;
      const refused = new Set<string>();
      const noData = new Set<string>();
      noDataLookups.current = noData;
      const needsOFF = validIngredients.filter((ing) => {
        const key = normaliseIngredientName(ing.name);
        return !NUTRITION_TABLE[key];
      });

      for (const ing of needsOFF) {
        if (signal.aborted) return null;
        try {
          const nutrition = await lookupNutrition(ing.name, signal);
          if (signal.aborted) return null;
          if (nutrition === 'not-looked-up') {
            refused.add(ing.name);
          } else if (typeof nutrition === 'object' && nutrition !== null) {
            const key = normaliseIngredientName(ing.name);
            offOverrides[key] = nutrition;
            offOverrides[ing.name.toLowerCase()] = nutrition;
          } else {
            noData.add(ing.name);
          }
        } catch {
          noData.add(ing.name);
        }
      }

      const computeIngredients: ComputeIngredient[] = validIngredients.map((i) => ({
        name: i.name,
        baseQuantity: i.baseQuantity,
        unit: i.unit,
      }));

      const result = computeRecipeMacros(
        computeIngredients,
        numServings,
        Object.keys(offOverrides).length > 0 ? offOverrides : undefined,
      );

      setMacros(result.macros);
      showUnmatched(result.unmatchedIngredients, refused);
      return result.macros;
    } catch {
      return null;
    } finally {
      if (lookupController.current === controller) {
        setMacroLoading(false);
      }
    }
  };

  // ── Ingredient list mutations ─────────────────────────────────────────────

  const updateIngredient = (key: string, field: keyof IngredientRow, value: string) => {
    if (locked) return;
    setIngredients((prev) =>
      prev.map((row) => (row.key === key ? { ...row, [field]: value } : row)),
    );
  };

  const addIngredient = () => {
    if (locked) return;
    setIngredients((prev) => [...prev, { key: newKey(), name: '', quantity: '', unit: 'g' }]);
  };

  const removeIngredient = (key: string) => {
    if (locked) return;
    setIngredients((prev) => {
      const next = prev.filter((r) => r.key !== key);
      return next.length > 0 ? next : [{ key: newKey(), name: '', quantity: '', unit: 'g' }];
    });
  };

  // ── Unit cycling (tap to cycle through options) ───────────────────────────

  const cycleUnit = (key: string, currentUnit: string) => {
    const idx = UNIT_OPTIONS.indexOf(currentUnit);
    const next = UNIT_OPTIONS[(idx + 1) % UNIT_OPTIONS.length];
    updateIngredient(key, 'unit', next);
  };

  // ── Save ──────────────────────────────────────────────────────────────────

  const handleSave = async () => {
    if (savingRef.current) return;
    if (!title.trim()) {
      Alert.alert('Validation', 'Please enter a recipe title.');
      return;
    }

    const storedIngredients = rowsToIngredients(ingredients);
    const validIngredients = withQuantity(storedIngredients);
    if (validIngredients.length === 0) {
      Alert.alert('Validation', 'Please add at least one ingredient with a quantity.');
      return;
    }

    const numServings = Math.max(1, parseInt(servings, 10) || 1);
    const numPrepTime = Math.max(0, parseInt(prepTime, 10) || 0);

    const resolvedCategory = showCustomCategory && customCategory.trim()
      ? customCategory.trim()
      : category;

    if (recomputeTimer.current) {
      clearTimeout(recomputeTimer.current);
      recomputeTimer.current = null;
    }

    savingRef.current = true;
    setSaving(true);
    try {
      let finalMacros = pageMacros;
      let notLookedUp: string[] = [];
      if (!finalMacros) {
        const latest = latestRecompute.current;
        const pending = latest?.inputs === macroInputsKey(validIngredients, numServings)
          ? latest.result
          : recomputeMacros();
        let deadline: ReturnType<typeof setTimeout> | undefined;
        const timedOut = new Promise<'timeout'>((resolve) => {
          deadline = setTimeout(() => resolve('timeout'), SAVE_RECOMPUTE_DEADLINE_MS);
        });
        let settled: ComputedMacros | null | 'timeout';
        try {
          settled = await Promise.race([pending, timedOut]);
        } finally {
          clearTimeout(deadline);
        }
        if (settled === 'timeout') lookupController.current?.abort();
        const computed = computeRecipeMacros(
          validIngredients,
          numServings,
          Object.keys(resolvedLookups.current).length > 0 ? resolvedLookups.current : undefined,
        );
        finalMacros = settled === 'timeout' || settled === null ? computed.macros : settled;
        notLookedUp = computed.unmatchedIngredients.filter(
          (n) => !noDataLookups.current.has(n),
        );
        showUnmatched(computed.unmatchedIngredients, new Set(notLookedUp));
      }

      const recipe: Recipe = {
        id: isEdit ? recipeId : `custom-${Date.now()}`,
        title: title.trim(),
        category: resolvedCategory,
        calories: finalMacros.calories,
        protein: finalMacros.protein,
        carbs: finalMacros.carbs,
        fat: finalMacros.fat,
        prepTimeMinutes: numPrepTime,
        defaultServings: numServings,
        ingredients: storedIngredients,
        instructions: instructions.trim(),
        freezerTips: freezerTips.trim(),
        macros_source: pageMacros ? 'page' : null,
      };

      if (isEdit) {
        await updateRecipe(recipe);
      } else {
        await createRecipe(recipe);
      }

      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        if (!mounted.current) return;
        setClosing(false);
        if (isEdit) {
          navigation.goBack();
        } else {
          navigation.replace('RecipeDetail', { recipeId: recipe.id });
        }
      };

      if (notLookedUp.length === 0) {
        finish();
      } else {
        setClosing(true);
        const count = notLookedUp.length;
        const message =
          count === 1
            ? "1 ingredient couldn't be looked up and counts as 0. Open and save the recipe again later to look it up."
            : `${count} ingredients couldn't be looked up and count as 0. Open and save the recipe again later to look them up.`;
        Alert.alert('Saved', message, [{ text: 'OK', onPress: finish }], {
          cancelable: true,
          onDismiss: finish,
        });
      }
    } catch {
      savingRef.current = false;
      Alert.alert('Error', 'Failed to save recipe. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  // ── Loading state ─────────────────────────────────────────────────────────

  if (loading) {
    return (
      <View style={styles.centred}>
        <ActivityIndicator size="large" color={colors.sage} />
      </View>
    );
  }

  // ── Render ────────────────────────────────────────────────────────────────

  const effectiveCategory = showCustomCategory ? '__custom__' : category;
  const shownMacros = pageMacros ?? macros;

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 88 : 0}
    >
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <ScreenHeader
          title={isEdit ? 'Edit Recipe' : 'New Recipe'}
          style={styles.header}
        />

        {/* ── Title ──────────────────────────────────────────────────────── */}
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>TITLE</Text>
          <Card style={styles.fieldCard}>
            <TextInput
              style={styles.textInput}
              placeholder="Recipe name"
              placeholderTextColor={colors.textMuted}
              value={title}
              onChangeText={setTitle}
              editable={!locked}
              returnKeyType="next"
              maxLength={120}
            />
          </Card>
        </View>

        {/* ── Category ───────────────────────────────────────────────────── */}
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>CATEGORY</Text>
          <Card style={styles.fieldCard}>
            <TouchableOpacity
              style={styles.pickerRow}
              onPress={() => setShowCategoryPicker((v) => !v)}
              disabled={locked}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel={`Category: ${showCustomCategory ? (customCategory.trim() || 'Custom category') : category}. Tap to change`}
            >
              <Text style={styles.pickerValue}>
                {showCustomCategory
                  ? (customCategory.trim() || 'Custom category')
                  : category}
              </Text>
              <Ionicons
                name={showCategoryPicker ? 'chevron-up-outline' : 'chevron-down-outline'}
                size={16}
                color={colors.textMuted}
              />
            </TouchableOpacity>

            {showCategoryPicker && (
              <View style={styles.pickerOptions}>
                {categories.map((cat) => (
                  <TouchableOpacity
                    key={cat}
                    style={[
                      styles.pickerOption,
                      effectiveCategory === cat && styles.pickerOptionActive,
                    ]}
                    onPress={() => {
                      setCategory(cat);
                      setShowCustomCategory(false);
                      setShowCategoryPicker(false);
                    }}
                    activeOpacity={0.75}
                    disabled={locked}
                  >
                    <Text
                      style={[
                        styles.pickerOptionText,
                        effectiveCategory === cat && styles.pickerOptionTextActive,
                      ]}
                    >
                      {cat}
                    </Text>
                  </TouchableOpacity>
                ))}
                {/* Custom entry */}
                <TouchableOpacity
                  style={[
                    styles.pickerOption,
                    showCustomCategory && styles.pickerOptionActive,
                  ]}
                  onPress={() => {
                    setShowCustomCategory(true);
                    setShowCategoryPicker(false);
                  }}
                  activeOpacity={0.75}
                  disabled={locked}
                >
                  <Text
                    style={[
                      styles.pickerOptionText,
                      showCustomCategory && styles.pickerOptionTextActive,
                    ]}
                  >
                    Custom...
                  </Text>
                </TouchableOpacity>
              </View>
            )}

            {showCustomCategory && (
              <TextInput
                style={[styles.textInput, styles.customCategoryInput]}
                placeholder="Enter custom category"
                placeholderTextColor={colors.textMuted}
                value={customCategory}
                onChangeText={setCustomCategory}
                editable={!locked}
                returnKeyType="done"
                maxLength={60}
              />
            )}
          </Card>
        </View>

        {/* ── Servings + Prep Time ───────────────────────────────────────── */}
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>SERVINGS &amp; PREP TIME</Text>
          <View style={styles.rowTwo}>
            <Card style={[styles.fieldCard, styles.halfCard]}>
              <Text style={styles.fieldLabel}>Default Servings</Text>
              <TextInput
                style={styles.numberInput}
                placeholder="4"
                placeholderTextColor={colors.textMuted}
                value={servings}
                onChangeText={setServings}
                editable={!locked}
                keyboardType="numeric"
                returnKeyType="next"
                maxLength={3}
              />
            </Card>
            <Card style={[styles.fieldCard, styles.halfCard]}>
              <Text style={styles.fieldLabel}>Prep Time (min)</Text>
              <TextInput
                style={styles.numberInput}
                placeholder="30"
                placeholderTextColor={colors.textMuted}
                value={prepTime}
                onChangeText={setPrepTime}
                editable={!locked}
                keyboardType="numeric"
                returnKeyType="next"
                maxLength={4}
              />
            </Card>
          </View>
        </View>

        {/* ── Ingredients ───────────────────────────────────────────────── */}
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>INGREDIENTS</Text>
          <Card style={styles.ingredientsCard}>
            {ingredients.map((row, idx) => (
              <View key={row.key}>
                {idx > 0 && <View style={styles.rowDivider} />}
                <IngredientEditorRow
                  row={row}
                  onChangeName={(v) => updateIngredient(row.key, 'name', v)}
                  onChangeQuantity={(v) => updateIngredient(row.key, 'quantity', v)}
                  onCycleUnit={() => cycleUnit(row.key, row.unit)}
                  onRemove={() => removeIngredient(row.key)}
                  showRemove={ingredients.length > 1}
                  disabled={locked}
                />
              </View>
            ))}

            <TouchableOpacity
              style={styles.addIngredientBtn}
              onPress={addIngredient}
              disabled={locked}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel="Add ingredient"
            >
              <Ionicons name="add-circle-outline" size={18} color={colors.sageDeep} importantForAccessibility="no-hide-descendants" />
              <Text style={styles.addIngredientText}>Add ingredient</Text>
            </TouchableOpacity>
          </Card>
        </View>

        {/* ── Live Macro Preview ─────────────────────────────────────────── */}
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>
            {pageMacros ? 'MACROS PER SERVING' : 'MACROS PER SERVING (ESTIMATED)'}
          </Text>
          <Card style={styles.macroCard}>
            {macroLoading ? (
              <View style={styles.macroLoading}>
                <ActivityIndicator size="small" color={colors.sage} />
                <Text style={styles.macroLoadingText}>Computing…</Text>
              </View>
            ) : shownMacros ? (
              <View style={styles.macroRow}>
                <MacroChip value={String(shownMacros.calories)} label="kcal" />
                <View style={styles.macroDivider} />
                <MacroChip value={`${shownMacros.protein}g`} label="Protein" />
                <View style={styles.macroDivider} />
                <MacroChip value={`${shownMacros.carbs}g`} label="Carbs" />
                <View style={styles.macroDivider} />
                <MacroChip value={`${shownMacros.fat}g`} label="Fat" />
              </View>
            ) : (
              <Text style={styles.macroEmpty}>
                Add ingredients with quantities to see macros.
              </Text>
            )}
            {pageMacros && <Text style={styles.macroSource}>From the recipe page</Text>}
            {(estimatedIngredients.length > 0 || notLookedUpIngredients.length > 0) && (
              <View style={styles.estimatedBanner}>
                <Ionicons name="information-circle-outline" size={14} color={colors.goldDeep} />
                <Text style={styles.estimatedText}>
                  {estimatedIngredients.length > 0 && (
                    <Text>Estimated (no data): {estimatedIngredients.join(', ')}</Text>
                  )}
                  {estimatedIngredients.length > 0 && notLookedUpIngredients.length > 0 && '\n'}
                  {notLookedUpIngredients.length > 0 && (
                    <Text>
                      Not looked up yet. Tap Recompute later. ({notLookedUpIngredients.join(', ')})
                    </Text>
                  )}
                </Text>
              </View>
            )}
            <TouchableOpacity
              style={styles.recomputeBtn}
              onPress={() => {
                if (locked) return;
                setPageMacros(null);
                recomputeMacros();
              }}
              disabled={locked}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel="Recompute macros"
            >
              <Ionicons name="refresh-outline" size={14} color={colors.sageDeep} importantForAccessibility="no-hide-descendants" />
              <Text style={styles.recomputeText}>Recompute</Text>
            </TouchableOpacity>
          </Card>
        </View>

        {/* ── Instructions ──────────────────────────────────────────────── */}
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>INSTRUCTIONS</Text>
          <Card style={styles.fieldCard}>
            <TextInput
              style={[styles.textInput, styles.multilineInput]}
              placeholder="Describe the cooking steps. Each new line becomes a numbered step."
              placeholderTextColor={colors.textMuted}
              value={instructions}
              onChangeText={setInstructions}
              editable={!locked}
              multiline
              textAlignVertical="top"
              returnKeyType="default"
            />
          </Card>
        </View>

        {/* ── Freezer Tips ──────────────────────────────────────────────── */}
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>FREEZER TIPS (OPTIONAL)</Text>
          <Card style={styles.fieldCard}>
            <TextInput
              style={[styles.textInput, styles.multilineInput]}
              placeholder="Any notes for freezing and reheating"
              placeholderTextColor={colors.textMuted}
              value={freezerTips}
              onChangeText={setFreezerTips}
              editable={!locked}
              multiline
              textAlignVertical="top"
              returnKeyType="default"
            />
          </Card>
        </View>

        {/* ── Save button ────────────────────────────────────────────────── */}
        <View style={styles.actionsSection}>
          <Button
            title={saving ? 'Saving…' : isEdit ? 'Save Changes' : 'Create Recipe'}
            variant="primary"
            onPress={handleSave}
            disabled={locked}
          />
          <Button
            title="Cancel"
            variant="ghost"
            onPress={() => navigation.goBack()}
            disabled={locked}
          />
        </View>

        <View style={{ height: Spacing.xxl }} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

// ─── Sub-components ───────────────────────────────────────────────────────────

interface IngredientEditorRowProps {
  row: IngredientRow;
  onChangeName: (v: string) => void;
  onChangeQuantity: (v: string) => void;
  onCycleUnit: () => void;
  onRemove: () => void;
  showRemove: boolean;
  disabled: boolean;
}

function IngredientEditorRow({
  row,
  onChangeName,
  onChangeQuantity,
  onCycleUnit,
  onRemove,
  showRemove,
  disabled,
}: IngredientEditorRowProps) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <View style={styles.ingredientRow}>
      {/* Name */}
      <TextInput
        style={[styles.textInput, styles.ingredientName]}
        placeholder="Ingredient name"
        placeholderTextColor={colors.textMuted}
        value={row.name}
        onChangeText={onChangeName}
        editable={!disabled}
        returnKeyType="next"
      />
      {/* Quantity */}
      <TextInput
        style={[styles.textInput, styles.ingredientQty]}
        placeholder="Qty"
        placeholderTextColor={colors.textMuted}
        value={row.quantity}
        onChangeText={onChangeQuantity}
        editable={!disabled}
        keyboardType="decimal-pad"
        returnKeyType="next"
      />
      {/* Unit — tap to cycle */}
      <TouchableOpacity
        style={styles.unitChip}
        onPress={onCycleUnit}
        disabled={disabled}
        activeOpacity={0.75}
        hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
        accessibilityRole="button"
        accessibilityLabel={`Change unit, currently ${row.unit}`}
      >
        <Text style={styles.unitChipText}>{row.unit}</Text>
      </TouchableOpacity>
      {/* Remove */}
      {showRemove && (
        <TouchableOpacity
          onPress={onRemove}
          disabled={disabled}
          activeOpacity={0.75}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          accessibilityRole="button"
          accessibilityLabel={`Remove ingredient ${row.name || ''}`}
        >
          <Ionicons name="close-circle-outline" size={20} color={colors.textMuted} importantForAccessibility="no-hide-descendants" />
        </TouchableOpacity>
      )}
    </View>
  );
}

interface MacroChipProps {
  value: string;
  label: string;
}

function MacroChip({ value, label }: MacroChipProps) {
  const styles = useStyles();
  return (
    <View style={styles.macroChip}>
      <Text style={styles.macroValue}>{value}</Text>
      <Text style={styles.macroLabel}>{label}</Text>
    </View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const useStyles = makeStyles((colors) => ({
  flex: {
    flex: 1,
  },
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  scrollContent: {
    paddingBottom: Spacing.xxl,
  },
  centred: {
    flex: 1,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // ── Header ────────────────────────────────────────────────────────────────
  header: {
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.sm,
  },

  // ── Section ───────────────────────────────────────────────────────────────
  section: {
    paddingHorizontal: Spacing.lg,
    marginBottom: Spacing.xl,
  },
  sectionLabel: {
    fontFamily: Typography.label,
    fontSize: Typography.sizes.xs,
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 1.2,
    marginBottom: Spacing.sm,
  },

  // ── Cards & inputs ────────────────────────────────────────────────────────
  fieldCard: {
    padding: Spacing.md,
  },
  halfCard: {
    flex: 1,
  },
  rowTwo: {
    flexDirection: 'row',
    gap: Spacing.md,
  },
  fieldLabel: {
    fontFamily: Typography.label,
    fontSize: Typography.sizes.xs - 1,
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    marginBottom: Spacing.xs,
  },
  textInput: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.sm,
    color: colors.textPrimary,
    paddingVertical: Spacing.xs,
  },
  numberInput: {
    fontFamily: Typography.display,
    fontSize: Typography.sizes.xl,
    color: colors.textPrimary,
    letterSpacing: -0.4,
    paddingVertical: Spacing.xs,
  },
  multilineInput: {
    minHeight: 100,
    lineHeight: Typography.sizes.sm * 1.55,
  },

  // ── Category picker ───────────────────────────────────────────────────────
  pickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Spacing.xs,
  },
  pickerValue: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.sm,
    color: colors.textPrimary,
    flex: 1,
  },
  pickerOptions: {
    marginTop: Spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: Spacing.sm,
    gap: Spacing.xs,
  },
  pickerOption: {
    borderRadius: Radius.sm,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.md,
  },
  pickerOptionActive: {
    backgroundColor: colors.sageTint,
  },
  pickerOptionText: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.sm,
    color: colors.textSecondary,
  },
  pickerOptionTextActive: {
    color: colors.sageDeep,
    fontFamily: Typography.title,
  },
  customCategoryInput: {
    marginTop: Spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: Spacing.sm,
  },

  // ── Ingredients ───────────────────────────────────────────────────────────
  ingredientsCard: {
    padding: Spacing.md,
    gap: 0,
  },
  ingredientRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingVertical: Spacing.sm,
  },
  ingredientName: {
    flex: 1,
  },
  ingredientQty: {
    width: 56,
    textAlign: 'right',
  },
  unitChip: {
    backgroundColor: colors.sageTint,
    borderRadius: Radius.sm,
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs,
    minWidth: 44,
    alignItems: 'center',
  },
  unitChipText: {
    fontFamily: Typography.label,
    fontSize: Typography.sizes.xs,
    color: colors.sageDeep,
    letterSpacing: 0.4,
  },
  rowDivider: {
    height: 1,
    backgroundColor: colors.border,
    marginHorizontal: 0,
  },
  addIngredientBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    paddingTop: Spacing.md,
    marginTop: Spacing.xs,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  addIngredientText: {
    fontFamily: Typography.title,
    fontSize: Typography.sizes.sm,
    color: colors.sageDeep,
  },

  // ── Macro preview ─────────────────────────────────────────────────────────
  macroSource: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.xs,
    color: colors.textMuted,
    textAlign: 'center',
  },
  macroCard: {
    padding: Spacing.lg,
    gap: Spacing.sm,
  },
  macroLoading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingVertical: Spacing.sm,
  },
  macroLoadingText: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.sm,
    color: colors.textMuted,
  },
  macroRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  macroChip: {
    flex: 1,
    alignItems: 'center',
    gap: Spacing.xs,
  },
  macroValue: {
    fontFamily: Typography.display,
    fontSize: Typography.sizes.md,
    color: colors.clayDeep,
    letterSpacing: -0.3,
  },
  macroLabel: {
    fontFamily: Typography.label,
    fontSize: Typography.sizes.xs - 1,
    color: colors.clayDeep,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  macroDivider: {
    width: 1,
    height: 28,
    backgroundColor: colors.border,
  },
  macroEmpty: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.sm,
    color: colors.textMuted,
    textAlign: 'center',
    paddingVertical: Spacing.sm,
  },
  estimatedBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.xs,
    backgroundColor: colors.goldTint,
    borderRadius: Radius.sm,
    padding: Spacing.sm,
  },
  estimatedText: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.xs,
    color: colors.goldDeep,
    flex: 1,
    lineHeight: Typography.sizes.xs * 1.5,
  },
  recomputeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    alignSelf: 'flex-end',
  },
  recomputeText: {
    fontFamily: Typography.label,
    fontSize: Typography.sizes.xs,
    color: colors.sageDeep,
    letterSpacing: 0.4,
  },

  // ── Actions ───────────────────────────────────────────────────────────────
  actionsSection: {
    paddingHorizontal: Spacing.lg,
    gap: Spacing.md,
  },
}));
