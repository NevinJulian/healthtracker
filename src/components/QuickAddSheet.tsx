import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  addFoodLogEntry,
  deleteFoodLogEntry,
  dishPortionMacros,
  FOOD_LOG_GRAMS_MAX,
  getCookedDish,
  getFoodLogForDate,
  getFoodProduct,
  listOpenCookedDishes,
  updateDishPortion,
  updateFoodLogEntry,
  type CookedDishSummary,
  type FoodLogEntry,
  type FoodProduct,
  type FoodUnit,
} from '../db/database';
import { lookupBarcode, type BarcodeLookup, type ProductDraft } from '../api/barcodeLookup';
import { Radius, Spacing, Typography } from '../theme/tokens';
import { makeStyles, useTheme } from '../theme/ThemeProvider';
import BarcodeScanner from './BarcodeScanner';
import Button from './Button';
import Card from './Card';
import DayChips from './DayChips';
import DishPortionPrompt from './DishPortionPrompt';
import { dateLabel, leftLabel, parseGrams, wholePackLabel } from './dishInput';
import ProductForm from './ProductForm';
import SavedProductList from './SavedProductList';
import {
  amountLabel,
  formatEntrySummary,
  validatePortion,
  validateQuickAdd,
  type QuickAddField,
  type QuickAddFields,
} from './quickAddInput';

const SHEET_MAX_HEIGHT = '92%';
const EMPTY_FIELDS: QuickAddFields = { label: '', calories: '', protein: '', carbs: '', fat: '' };

export const MANUAL_NOTICES: Record<Extract<BarcodeLookup, { kind: 'manual' }>['reason'], string> = {
  'not-found': 'Product not found. Fill it in; it is saved for next time.',
  incomplete: 'Some values are missing or out of range. Check them and fill in the rest; it is saved for next time.',
  offline: 'No network, so the product could not be looked up. Fill it in; it is saved for next time.',
  'rate-limited': 'Open Food Facts is busy. Fill it in yourself or try again later.',
  failed: 'The product could not be looked up. Fill it in; it is saved for next time.',
};

type AmountStep = { kind: 'amount'; product: FoodProduct; entry?: FoodLogEntry };
type Step =
  | { kind: 'start' }
  | { kind: 'dishes' }
  | { kind: 'portion'; dish: CookedDishSummary; entry?: FoodLogEntry }
  | { kind: 'saved' }
  | {
      kind: 'form';
      barcode: string | null;
      productId?: number;
      initial?: Partial<ProductDraft>;
      notice: string | null;
      back?: AmountStep;
    }
  | AmountStep
  | { kind: 'totals'; entry?: FoodLogEntry }
  | { kind: 'loading'; entry: FoodLogEntry; failed?: true };

const entryOf = (step: Step): FoodLogEntry | undefined =>
  step.kind === 'form' ? step.back?.entry : 'entry' in step ? step.entry : undefined;

const short = (value: number) => String(Math.round(value * 10) / 10);

function blockedReason(dish: CookedDishSummary): string | null {
  if (dish.itemCount === 0) return 'Add an ingredient on the Dishes tab first';
  if (dish.cooked_weight_g === null) return 'Set the cooked weight on the Dishes tab first';
  return null;
}

export interface QuickAddSheetProps {
  visible: boolean;
  /** Local YYYY-MM-DD of today; the chips count back from it. */
  today: string;
  /** Entry to open when the sheet opens, or null for the start step. */
  entry: FoodLogEntry | null;
  onClose: () => void;
  /** Called after an entry was added, updated or deleted. */
  onChanged: () => void;
}

function fieldsFromEntry(entry: FoodLogEntry): QuickAddFields {
  return {
    label: entry.label ?? '',
    calories: String(entry.calories),
    protein: String(entry.protein),
    carbs: String(entry.carbs),
    fat: String(entry.fat),
  };
}

const FIELD_LABELS: Record<QuickAddField, string> = {
  label: 'Label (optional)',
  calories: 'Calories (kcal)',
  protein: 'Protein (g)',
  carbs: 'Carbs (g)',
  fat: 'Fat (g)',
};

const NUMBER_FIELDS: QuickAddField[] = ['calories', 'protein', 'carbs', 'fat'];

export default function QuickAddSheet({ visible, today, entry, onClose, onChanged }: QuickAddSheetProps) {
  const { colors } = useTheme();
  const styles = useStyles();
  const [day, setDay] = useState(today);
  const dayRef = useRef(day);
  dayRef.current = day;
  const [fields, setFields] = useState<QuickAddFields>(EMPTY_FIELDS);
  const [entries, setEntries] = useState<FoodLogEntry[]>([]);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [lookingUp, setLookingUp] = useState(false);
  const [step, setStep] = useState<Step>({ kind: 'start' });
  const [gramsText, setGramsText] = useState('');
  const [dishes, setDishes] = useState<CookedDishSummary[] | 'failed' | null>(null);
  const stepRef = useRef(step);
  const busyRef = useRef(false);
  const locksRef = useRef(0);
  const lookupRef = useRef<AbortController | null>(null);

  // Async work applies its step change only while stepRef.current is the object it started from.
  const go = useCallback((next: Step) => {
    lookupRef.current?.abort();
    setLookingUp(false);
    stepRef.current = { ...next };
    setStep(stepRef.current);
  }, []);

  const openEntry = useCallback(async (item: FoodLogEntry) => {
    setFields(fieldsFromEntry(item));
    setGramsText(item.grams == null ? '' : String(item.grams));
    const { cooked_dish_id: dishId, product_id: productId } = item;
    if (dishId == null && (item.grams == null || productId == null)) {
      go({ kind: 'totals', entry: item });
      return;
    }
    go({ kind: 'loading', entry: item });
    const from = stepRef.current;
    const stillWanted = () => stepRef.current === from;
    try {
      if (dishId != null) {
        const dish = await getCookedDish(dishId);
        if (stillWanted()) {
          go(dish ? { kind: 'portion', dish, entry: item } : { kind: 'loading', entry: item, failed: true });
        }
      } else if (productId != null) {
        const found = await getFoodProduct(productId);
        if (stillWanted()) {
          go(found ? { kind: 'amount', product: found, entry: item } : { kind: 'totals', entry: item });
        }
      }
    } catch (err) {
      console.error('QuickAddSheet: linked item error', err);
      if (stillWanted()) {
        go(dishId != null ? { kind: 'loading', entry: item, failed: true } : { kind: 'totals', entry: item });
      }
    }
  }, [go]);

  const loadDishes = useCallback(async () => {
    try {
      setDishes(await listOpenCookedDishes());
    } catch (err) {
      console.error('QuickAddSheet: listOpenCookedDishes error', err);
      setDishes('failed');
    }
  }, []);

  useEffect(() => {
    if (!visible) {
      setScannerOpen(false);
      go({ kind: 'start' });
      return;
    }
    setDay(entry?.date ?? today);
    if (entry) {
      void openEntry(entry);
    } else {
      start();
    }
    void loadDishes();
  }, [visible]);

  const loadEntries = useCallback(async (date: string, isCurrent: () => boolean) => {
    try {
      const rows = await getFoodLogForDate(date);
      if (isCurrent()) setEntries(rows);
    } catch (err) {
      console.error('QuickAddSheet: getFoodLogForDate error', err);
      if (isCurrent()) {
        setEntries([]);
        Alert.alert('Could not load entries', 'The entries for this day could not be read.');
      }
    }
  }, []);

  useEffect(() => {
    if (!visible) return;
    let current = true;
    void loadEntries(day, () => current);
    return () => {
      current = false;
    };
  }, [visible, day, loadEntries]);

  const editing = entryOf(step);
  const product = step.kind === 'amount' ? step.product : null;
  const dishEntry = step.kind === 'portion' && step.entry ? step.dish : null;

  const portionUnit: FoodUnit = !product
    ? 'g'
    : editing && editing.product_id === product.id
      ? (editing.unit ?? 'g')
      : product.unit;

  const result = useMemo(
    () => (product ? validatePortion(product, gramsText, portionUnit) : validateQuickAdd(fields)),
    [product, gramsText, fields, portionUnit]
  );

  const dishGrams = dishEntry ? parseGrams(gramsText, FOOD_LOG_GRAMS_MAX) : null;
  const dishMacros =
    dishEntry && dishEntry.cooked_weight_g !== null && dishGrams !== null
      ? dishPortionMacros(dishEntry.totals, dishEntry.cooked_weight_g, dishGrams)
      : null;
  const canSave = dishEntry ? dishGrams !== null : result.valid;

  const start = () => {
    setFields(EMPTY_FIELDS);
    setGramsText('');
    go({ kind: 'start' });
  };

  const goBack = () => {
    if (locksRef.current === 0) start();
  };

  const selectDay =(date: string) => {
    setDay(date);
    if (editing) start();
  };

  const tapEntry = (item: FoodLogEntry) => {
    if (locksRef.current > 0) return;
    if (entryOf(stepRef.current)?.id === item.id) {
      start();
    } else {
      void openEntry(item);
    }
  };

  const showPicked = (picked: FoodProduct) => {
    go({ kind: 'amount', product: picked });
    setGramsText('');
  };

  const handleBarcode = async (barcode: string) => {
    setScannerOpen(false);
    lookupRef.current?.abort();
    const controller = new AbortController();
    lookupRef.current = controller;
    setLookingUp(true);
    try {
      const found = await lookupBarcode(barcode, controller.signal);
      if (controller.signal.aborted) return;
      if (found.kind === 'product') {
        showPicked(found.product);
      } else {
        go({ kind: 'form', barcode, initial: found.draft, notice: MANUAL_NOTICES[found.reason] });
      }
    } catch (err) {
      console.error('QuickAddSheet: lookupBarcode error', err);
      if (!controller.signal.aborted) {
        Alert.alert('Could not look up the product', 'The product could not be saved. Please try again.');
      }
    } finally {
      if (lookupRef.current === controller) setLookingUp(false);
    }
  };

  const editProduct = (back: AmountStep) => {
    // Returning from the form is a new step, which the running write would no longer close.
    if (busyRef.current) return;
    const item = back.product;
    go({
      kind: 'form',
      back,
      barcode: item.barcode,
      productId: item.id,
      initial: {
        name: item.name,
        kcal100g: item.kcal_100g,
        protein100g: item.protein_100g,
        carbs100g: item.carbs_100g,
        fat100g: item.fat_100g,
        packageG: item.package_g,
        unit: item.unit,
      },
      notice: null,
    });
  };

  const refresh = async () => {
    const date = dayRef.current;
    await loadEntries(date, () => dayRef.current === date);
    void loadDishes();
    onChanged();
  };

  const handleSave = async () => {
    if (!canSave || busyRef.current) return;
    busyRef.current = true;
    if (editing) locksRef.current += 1;
    const from = stepRef.current;
    try {
      if (dishEntry) {
        if (!editing || dishGrams === null) return;
        await updateDishPortion(editing.id, dishGrams);
      } else if (!result.valid) {
        return;
      } else if (editing) {
        await updateFoodLogEntry(editing.id, result.entry);
      } else {
        await addFoodLogEntry({ date: day, ...result.entry });
      }
      if (stepRef.current === from) start();
      await refresh();
    } catch (err) {
      console.error('QuickAddSheet: save error', err);
      Alert.alert('Could not save', 'The entry was not saved. Please try again.');
    } finally {
      busyRef.current = false;
      if (editing) locksRef.current -= 1;
    }
  };

  const handleDelete = () => {
    const target = editing;
    if (!target) return;
    const from = stepRef.current;
    Alert.alert('Delete entry?', `${target.label ?? 'Quick add'} will be removed.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          if (busyRef.current) return;
          busyRef.current = true;
          locksRef.current += 1;
          try {
            await deleteFoodLogEntry(target.id);
            if (stepRef.current === from) start();
            await refresh();
          } catch (err) {
            console.error('QuickAddSheet: delete error', err);
            Alert.alert('Could not delete', 'The entry was not deleted. Please try again.');
          } finally {
            busyRef.current = false;
            locksRef.current -= 1;
          }
        },
      },
    ]);
  };

  const errors = result.valid ? {} : result.errors;
  const startRows: { title: string; onPress: () => void }[] = [
    { title: 'From a dish', onPress: () => go({ kind: 'dishes' }) },
    {
      title: 'Scan a product',
      onPress: () => {
        go({ kind: 'start' });
        setScannerOpen(true);
      },
    },
    { title: 'Saved products', onPress: () => go({ kind: 'saved' }) },
    { title: 'By weight', onPress: () => go({ kind: 'form', barcode: null, notice: null }) },
    { title: 'Enter totals', onPress: () => go({ kind: 'totals' }) },
  ];
  const lookupNote = lookingUp ? <Text style={styles.emptyText}>Looking up the product…</Text> : null;
  // A new dish portion has "Change dish" instead of Back.
  const hasBack = step.kind !== 'start' && !(step.kind === 'portion' && !step.entry);

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.flex}>
        <Pressable
          style={styles.backdrop}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close quick add"
        />
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.keyboard}
        >
          <SafeAreaView edges={['bottom']} style={styles.sheet} testID="quick-add-sheet">
            <View style={styles.header}>
              <Text style={styles.title}>Quick add</Text>
              <TouchableOpacity onPress={onClose} accessibilityRole="button" accessibilityLabel="Close">
                <Text style={styles.closeText}>Close</Text>
              </TouchableOpacity>
            </View>

            <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
              <DayChips today={today} day={day} onSelect={selectDay} />

              {hasBack ? (
                <TouchableOpacity
                  style={styles.back}
                  onPress={goBack}
                  hitSlop={Spacing.md}
                  accessibilityRole="button"
                  accessibilityLabel="Back"
                >
                  <Text style={styles.closeText}>Back</Text>
                </TouchableOpacity>
              ) : null}

              {step.kind === 'start' ? (
                <View style={styles.startRows}>
                  {startRows.map((row) => (
                    <Button key={row.title} title={row.title} variant="ghost" onPress={row.onPress} />
                  ))}
                  {lookupNote}
                </View>
              ) : step.kind === 'dishes' ? (
                <View style={styles.dishList}>
                  {dishes === 'failed' ? (
                    <Text style={styles.emptyText}>The dishes could not be read.</Text>
                  ) : dishes?.length === 0 ? (
                    <Text style={styles.emptyText}>No open dishes. Start one on the Dishes tab.</Text>
                  ) : (
                    dishes?.map((dish) => {
                      const blocked = blockedReason(dish);
                      const title = `${dish.name} · ${dateLabel(dish.cooked_on)}`;
                      return (
                        <TouchableOpacity
                          key={dish.id}
                          onPress={() => go({ kind: 'portion', dish })}
                          disabled={blocked !== null}
                          activeOpacity={0.75}
                          accessibilityRole="button"
                          accessibilityState={{ disabled: blocked !== null }}
                        >
                          <Card>
                            {blocked === null ? (
                              <Text style={styles.dishRowText}>{`${title} · ${leftLabel(dish.left_g)}`}</Text>
                            ) : (
                              <>
                                <Text style={styles.dishRowBlocked}>{title}</Text>
                                <Text style={styles.dishRowBlocked}>{blocked}</Text>
                              </>
                            )}
                          </Card>
                        </TouchableOpacity>
                      );
                    })
                  )}
                </View>
              ) : step.kind === 'portion' && !step.entry ? (
                <DishPortionPrompt
                  dish={step.dish}
                  today={today}
                  day={day}
                  actionLabel="Save"
                  onLogged={() => {
                    if (stepRef.current === step) start();
                    void refresh();
                  }}
                  onCancel={start}
                  onChangeDish={() => go({ kind: 'dishes' })}
                />
              ) : step.kind === 'form' ? (
                <ProductForm
                  barcode={step.barcode}
                  productId={step.productId}
                  initial={step.initial}
                  notice={step.notice}
                  onSaved={(saved) => {
                    if (stepRef.current !== step) return;
                    const { back } = step;
                    if (!back) setGramsText('');
                    const edited =
                      editing && editing.product_id === saved.id && back && back.product.unit !== saved.unit
                        ? { ...editing, unit: saved.unit }
                        : editing;
                    go({ kind: 'amount', product: saved, entry: edited });
                  }}
                  onCancel={() => {
                    if (step.back && locksRef.current === 0) go(step.back);
                    else goBack();
                  }}
                  onSavingChange={(saving) => {
                    locksRef.current += saving ? 1 : -1;
                  }}
                />
              ) : step.kind === 'saved' ? (
                <View style={styles.savedList}>
                  <SavedProductList onPick={showPicked} />
                </View>
              ) : step.kind === 'loading' ? (
                <View style={styles.savedList}>
                  <Text style={styles.emptyText}>{step.failed ? 'Could not load the dish.' : 'Loading…'}</Text>
                  {step.failed ? <Button title="Delete" variant="ghost" onPress={handleDelete} /> : null}
                </View>
              ) : (
                <>
                  {dishEntry ? (
                    <>
                      <View style={styles.productCard}>
                        <Text style={styles.productName}>{dishEntry.name}</Text>
                        {dishMacros ? (
                          <Text style={styles.productValues}>
                            {formatEntrySummary({ ...dishMacros, grams: dishGrams })}
                          </Text>
                        ) : null}
                      </View>
                      <View style={styles.field}>
                        <Text style={styles.fieldLabel}>Portion size (g)</Text>
                        <TextInput
                          style={styles.input}
                          value={gramsText}
                          onChangeText={setGramsText}
                          keyboardType="decimal-pad"
                          accessibilityLabel="Portion size (g)"
                          placeholderTextColor={colors.textMuted}
                        />
                        {gramsText !== '' && dishGrams === null ? (
                          <Text style={styles.errorText}>{`Grams must be above 0 and at most ${FOOD_LOG_GRAMS_MAX}`}</Text>
                        ) : null}
                      </View>
                    </>
                  ) : step.kind === 'amount' ? (
                    <>
                      <View style={styles.productCard}>
                        <Text style={styles.productName}>{step.product.name}</Text>
                        <Text style={styles.productValues}>
                          {`Per 100 ${portionUnit}: ${short(step.product.kcal_100g)} kcal · ${short(step.product.protein_100g)} g protein · ${short(step.product.carbs_100g)} g carbs · ${short(step.product.fat_100g)} g fat`}
                        </Text>
                        <Button
                          title="Edit values"
                          variant="ghost"
                          onPress={() => editProduct(step)}
                          disabled={lookingUp}
                        />
                        {lookupNote}
                      </View>
                      <View style={styles.field}>
                        <Text style={styles.fieldLabel}>{amountLabel(portionUnit)}</Text>
                        <TextInput
                          style={styles.input}
                          value={gramsText}
                          onChangeText={setGramsText}
                          keyboardType="decimal-pad"
                          accessibilityLabel={amountLabel(portionUnit)}
                          placeholderTextColor={colors.textMuted}
                        />
                        {errors.grams && gramsText !== '' ? (
                          <Text style={styles.errorText}>{errors.grams}</Text>
                        ) : null}
                        {errors.calories && gramsText !== '' && !errors.grams ? (
                          <Text style={styles.errorText}>{errors.calories}</Text>
                        ) : null}
                        {step.product.package_g !== null ? (
                          <Button
                            title={wholePackLabel(step.product.package_g, portionUnit)}
                            variant="ghost"
                            onPress={() => setGramsText(String(step.product.package_g))}
                            style={styles.packButton}
                          />
                        ) : null}
                      </View>
                    </>
                  ) : (
                    <>
                      {(['label', ...NUMBER_FIELDS] as QuickAddField[]).map((key) => (
                        <View key={key} style={styles.field}>
                          <Text style={styles.fieldLabel}>{FIELD_LABELS[key]}</Text>
                          <TextInput
                            style={styles.input}
                            value={fields[key]}
                            onChangeText={(text) => setFields((prev) => ({ ...prev, [key]: text }))}
                            keyboardType={key === 'label' ? 'default' : 'decimal-pad'}
                            accessibilityLabel={FIELD_LABELS[key]}
                            placeholderTextColor={colors.textMuted}
                          />
                          {errors[key] && fields[key] !== '' ? (
                            <Text style={styles.errorText}>{errors[key]}</Text>
                          ) : null}
                        </View>
                      ))}
                    </>
                  )}

                  <View style={styles.actions}>
                    <Button
                      title={editing ? 'Update' : 'Save'}
                      onPress={handleSave}
                      disabled={!canSave}
                      style={styles.actionButton}
                    />
                    {editing ? (
                      <Button title="Delete" variant="ghost" onPress={handleDelete} style={styles.actionButton} />
                    ) : null}
                  </View>
                </>
              )}

              <View style={styles.list}>
                {entries.length === 0 ? (
                  <Text style={styles.emptyText}>No entries for this day.</Text>
                ) : (
                  entries.map((item) => (
                    <TouchableOpacity
                      key={item.id}
                      style={[styles.listItem, item.id === editing?.id && styles.listItemActive]}
                      onPress={() => tapEntry(item)}
                      activeOpacity={0.75}
                      accessibilityRole="button"
                    >
                      <Text style={styles.listItemText}>
                        {`${item.label ?? 'Quick add'} — ${formatEntrySummary(item)}`}
                      </Text>
                    </TouchableOpacity>
                  ))
                )}
              </View>
            </ScrollView>
          </SafeAreaView>
        </KeyboardAvoidingView>
      </View>
      <BarcodeScanner
        visible={scannerOpen}
        onBarcode={(barcode) => void handleBarcode(barcode)}
        onManual={() => {
          setScannerOpen(false);
          go({ kind: 'form', barcode: null, notice: null });
        }}
        onClose={() => setScannerOpen(false)}
      />
    </Modal>
  );
}

const useStyles = makeStyles((colors) => ({
  flex: {
    flex: 1,
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: colors.scrim,
  },
  keyboard: {
    flex: 1,
    justifyContent: 'flex-end',
    pointerEvents: 'box-none',
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: Radius.xl,
    borderTopRightRadius: Radius.xl,
    maxHeight: SHEET_MAX_HEIGHT,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line2,
  },
  title: {
    fontFamily: Typography.display,
    fontSize: Typography.sizes.xl,
    color: colors.textPrimary,
  },
  closeText: {
    fontFamily: Typography.title,
    fontSize: Typography.sizes.sm,
    color: colors.sageDeep,
    fontWeight: Typography.weights.semibold,
  },
  content: {
    padding: Spacing.lg,
    paddingBottom: Spacing.xxl,
  },
  field: {
    marginBottom: Spacing.md,
  },
  fieldLabel: {
    fontFamily: Typography.label,
    fontSize: Typography.sizes.xs,
    color: colors.textMuted,
    marginBottom: Spacing.xs,
  },
  input: {
    backgroundColor: colors.canvasSunken,
    color: colors.textPrimary,
    borderRadius: Radius.md,
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.lg,
    fontFamily: Typography.body,
    fontSize: Typography.sizes.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line2,
  },
  errorText: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.xs,
    color: colors.danger,
    marginTop: Spacing.xs,
  },
  actions: {
    flexDirection: 'row',
    gap: Spacing.sm,
    marginBottom: Spacing.lg,
  },
  actionButton: {
    flex: 1,
  },
  startRows: {
    gap: Spacing.sm,
    marginBottom: Spacing.lg,
  },
  back: {
    alignSelf: 'flex-start',
    marginBottom: Spacing.md,
  },
  productCard: {
    gap: Spacing.sm,
    padding: Spacing.md,
    marginBottom: Spacing.md,
    borderRadius: Radius.md,
    backgroundColor: colors.sageTint,
  },
  productName: {
    fontFamily: Typography.title,
    fontSize: Typography.sizes.md,
    color: colors.textPrimary,
  },
  productValues: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.sm,
    color: colors.textSecondary,
  },
  packButton: {
    marginTop: Spacing.sm,
  },
  list: {
    gap: Spacing.sm,
  },
  savedList: {
    gap: Spacing.sm,
    marginBottom: Spacing.md,
  },
  dishList: {
    gap: Spacing.sm,
    marginBottom: Spacing.md,
  },
  dishRowText: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.md,
    color: colors.textPrimary,
  },
  dishRowBlocked: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.md,
    color: colors.textMuted,
  },
  listItem: {
    padding: Spacing.md,
    borderRadius: Radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line2,
    backgroundColor: colors.surface,
  },
  listItemActive: {
    backgroundColor: colors.sageTint,
    borderColor: colors.sageDeep,
  },
  listItemText: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.sm,
    color: colors.textPrimary,
  },
  emptyText: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.sm,
    color: colors.textMuted,
  },
}));
