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
import { Colors, Opacity, Radius, Spacing, Typography } from '../theme/tokens';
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

interface ProductFormState {
  barcode: string | null;
  productId?: number;
  initial?: Partial<ProductDraft>;
  notice: string | null;
}

type AmountStep = { kind: 'amount'; product: FoodProduct; entry?: FoodLogEntry };
type Step =
  | { kind: 'portion'; dish: CookedDishSummary; entry?: FoodLogEntry }
  | { kind: 'saved'; back: Step }
  | (ProductFormState & { kind: 'form'; back: Step })
  | AmountStep
  | { kind: 'totals'; entry?: FoodLogEntry };

const entryOf = (step: Step): FoodLogEntry | undefined => ('back' in step ? entryOf(step.back) : step.entry);

const short = (value: number) => String(Math.round(value * 10) / 10);

export interface QuickAddSheetProps {
  visible: boolean;
  /** Local YYYY-MM-DD of today; the chips count back from it. */
  today: string;
  /** Entry to load into the form when the sheet opens, or null for an empty form. */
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
  const [day, setDay] = useState(today);
  const [fields, setFields] = useState<QuickAddFields>(EMPTY_FIELDS);
  const [entries, setEntries] = useState<FoodLogEntry[]>([]);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [lookingUp, setLookingUp] = useState(false);
  const [step, setStep] = useState<Step>({ kind: 'totals' });
  const [gramsText, setGramsText] = useState('');
  const [dishes, setDishes] = useState<CookedDishSummary[]>([]);
  const stepRef = useRef(step);
  const busyRef = useRef(false);
  const lookupRef = useRef<AbortController | null>(null);
  const loadSeq = useRef(0);

  const go = useCallback((next: Step) => {
    stepRef.current = { ...next };
    setStep(stepRef.current);
  }, []);

  const showProductOf = useCallback(async (item: FoodLogEntry | null) => {
    const seq = ++loadSeq.current;
    if (!item || item.grams == null) return;
    const stillWanted = () => {
      const now = stepRef.current;
      return seq === loadSeq.current && now.kind === 'totals' && now.entry === item;
    };
    try {
      if (item.cooked_dish_id != null) {
        const dish = await getCookedDish(item.cooked_dish_id);
        if (dish && stillWanted()) {
          go({ kind: 'portion', dish, entry: item });
          setGramsText(String(item.grams));
        }
      } else if (item.product_id != null) {
        const found = await getFoodProduct(item.product_id);
        if (found && stillWanted()) {
          go({ kind: 'amount', product: found, entry: item });
          setGramsText(String(item.grams));
        }
      }
    } catch (err) {
      console.error('QuickAddSheet: linked item error', err);
    }
  }, [go]);

  const loadDishes = useCallback(async () => {
    try {
      setDishes((await listOpenCookedDishes()).filter((dish) => dish.itemCount > 0));
    } catch (err) {
      console.error('QuickAddSheet: listOpenCookedDishes error', err);
      setDishes([]);
    }
  }, []);

  useEffect(() => {
    if (!visible) {
      lookupRef.current?.abort();
      setScannerOpen(false);
      setLookingUp(false);
      go({ kind: 'totals' });
      return;
    }
    setDay(entry?.date ?? today);
    setFields(entry ? fieldsFromEntry(entry) : EMPTY_FIELDS);
    go({ kind: 'totals', entry: entry ?? undefined });
    setGramsText('');
    void showProductOf(entry);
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

  const reset = () => {
    loadSeq.current++;
    setFields(EMPTY_FIELDS);
    setGramsText('');
    go({ kind: 'totals' });
  };

  const selectDay = (date: string) => {
    setDay(date);
    if (editing || step.kind === 'totals') reset();
  };

  const loadEntry = (item: FoodLogEntry) => {
    setFields(fieldsFromEntry(item));
    go({ kind: 'totals', entry: item });
    setGramsText('');
    void showProductOf(item);
  };

  const showPicked = (picked: FoodProduct) => {
    go({ kind: 'amount', product: picked, entry: entryOf(stepRef.current) });
    setGramsText('');
  };

  const openForm = (next: ProductFormState) => {
    const now = stepRef.current;
    go({ ...next, kind: 'form', back: now.kind === 'saved' || now.kind === 'form' ? now.back : now });
  };

  // Scan, By weight and Saved products replace a new dish portion instead of returning to it.
  const leaveDishPrompt = () => {
    const now = stepRef.current;
    if (now.kind === 'portion' && !now.entry) go({ kind: 'totals' });
  };

  const handleBarcode = async (barcode: string) => {
    setScannerOpen(false);
    const now = stepRef.current;
    if (now.kind === 'saved') go(now.back);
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
        openForm({ barcode, initial: found.draft, notice: MANUAL_NOTICES[found.reason] });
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

  const editProduct = (item: FoodProduct) =>
    openForm({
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

  const refresh = async () => {
    await loadEntries(day, () => true);
    void loadDishes();
    onChanged();
  };

  const handleSave = async () => {
    if (!canSave || busyRef.current) return;
    busyRef.current = true;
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
      reset();
      await refresh();
    } catch (err) {
      console.error('QuickAddSheet: save error', err);
      Alert.alert('Could not save', 'The entry was not saved. Please try again.');
    } finally {
      busyRef.current = false;
    }
  };

  const handleDelete = () => {
    const target = editing;
    if (!target) return;
    Alert.alert('Delete entry?', `${target.label ?? 'Quick add'} will be removed.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          if (busyRef.current) return;
          busyRef.current = true;
          try {
            await deleteFoodLogEntry(target.id);
            reset();
            await refresh();
          } catch (err) {
            console.error('QuickAddSheet: delete error', err);
            Alert.alert('Could not delete', 'The entry was not deleted. Please try again.');
          } finally {
            busyRef.current = false;
          }
        },
      },
    ]);
  };

  const errors = result.valid ? {} : result.errors;
  const locked = lookingUp || step.kind === 'form' || editing?.cooked_dish_id != null;
  const scanRow = (
    <View style={styles.scanRow}>
      <Button
        title="Scan a product"
        variant="ghost"
        onPress={() => {
          leaveDishPrompt();
          if (stepRef.current.kind === 'saved') go(stepRef.current.back);
          setScannerOpen(true);
        }}
        disabled={locked}
      />
      <Button
        title="By weight"
        variant="ghost"
        onPress={() => {
          leaveDishPrompt();
          openForm({ barcode: null, notice: null });
        }}
        disabled={locked}
      />
      <Button
        title="Saved products"
        variant="ghost"
        onPress={() => {
          leaveDishPrompt();
          if (stepRef.current.kind !== 'saved') go({ kind: 'saved', back: stepRef.current });
        }}
        disabled={locked}
      />
      {lookingUp ? <Text style={styles.emptyText}>Looking up the product…</Text> : null}
    </View>
  );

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

              {scanRow}

              {step.kind === 'totals' && !editing && dishes.length > 0 ? (
                <View style={styles.dishList}>
                  <Text style={styles.fieldLabel}>From a dish</Text>
                  {dishes.map((dish) => (
                    <TouchableOpacity
                      key={dish.id}
                      onPress={() => go({ kind: 'portion', dish })}
                      activeOpacity={0.75}
                      accessibilityRole="button"
                    >
                      <Card>
                        <Text style={styles.dishRowText}>
                          {`${dish.name} · ${dateLabel(dish.cooked_on)} · ${leftLabel(dish.left_g)}`}
                        </Text>
                      </Card>
                    </TouchableOpacity>
                  ))}
                </View>
              ) : null}

              {step.kind === 'portion' && !step.entry ? (
                <DishPortionPrompt
                  dish={step.dish}
                  today={today}
                  day={day}
                  actionLabel="Save"
                  onLogged={() => {
                    go({ kind: 'totals' });
                    void refresh();
                  }}
                  onCancel={() => go({ kind: 'totals' })}
                  onChangeDish={() => go({ kind: 'totals' })}
                />
              ) : step.kind === 'form' ? (
                <ProductForm
                  barcode={step.barcode}
                  productId={step.productId}
                  initial={step.initial}
                  notice={step.notice}
                  onSaved={(saved) => {
                    if (step.productId === undefined) setGramsText('');
                    const edited =
                      editing &&
                      editing.product_id === saved.id &&
                      step.back.kind === 'amount' &&
                      step.back.product.unit !== saved.unit
                        ? { ...editing, unit: saved.unit }
                        : editing;
                    go({ kind: 'amount', product: saved, entry: edited });
                  }}
                  onCancel={() => go(step.back)}
                />
              ) : step.kind === 'saved' ? (
                <View style={styles.savedList}>
                  <SavedProductList onPick={showPicked} />
                  <Button title="Cancel" variant="ghost" onPress={() => go(step.back)} />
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
                          placeholderTextColor={Colors.textMuted}
                        />
                        {gramsText !== '' && dishGrams === null ? (
                          <Text style={styles.errorText}>{`Grams must be above 0 and at most ${FOOD_LOG_GRAMS_MAX}`}</Text>
                        ) : null}
                      </View>
                    </>
                  ) : product ? (
                    <>
                      <View style={styles.productCard}>
                        <Text style={styles.productName}>{product.name}</Text>
                        <Text style={styles.productValues}>
                          {`Per 100 ${portionUnit}: ${short(product.kcal_100g)} kcal · ${short(product.protein_100g)} g protein · ${short(product.carbs_100g)} g carbs · ${short(product.fat_100g)} g fat`}
                        </Text>
                        <Button title="Edit values" variant="ghost" onPress={() => editProduct(product)} />
                        <Button
                          title="Cancel"
                          variant="ghost"
                          onPress={() => {
                            if (editing?.product_id != null) {
                              reset();
                              return;
                            }
                            go({ kind: 'totals', entry: editing });
                            setGramsText('');
                          }}
                        />
                      </View>
                      <View style={styles.field}>
                        <Text style={styles.fieldLabel}>{amountLabel(portionUnit)}</Text>
                        <TextInput
                          style={styles.input}
                          value={gramsText}
                          onChangeText={setGramsText}
                          keyboardType="decimal-pad"
                          accessibilityLabel={amountLabel(portionUnit)}
                          placeholderTextColor={Colors.textMuted}
                        />
                        {errors.grams && gramsText !== '' ? (
                          <Text style={styles.errorText}>{errors.grams}</Text>
                        ) : null}
                        {errors.calories && gramsText !== '' && !errors.grams ? (
                          <Text style={styles.errorText}>{errors.calories}</Text>
                        ) : null}
                        {product.package_g !== null ? (
                          <Button
                            title={wholePackLabel(product.package_g, portionUnit)}
                            variant="ghost"
                            onPress={() => setGramsText(String(product.package_g))}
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
                            placeholderTextColor={Colors.textMuted}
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
                      onPress={() => loadEntry(item)}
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
          openForm({ barcode: null, notice: null });
        }}
        onClose={() => setScannerOpen(false)}
      />
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: Colors.textPrimary,
    opacity: Opacity.scrim,
  },
  keyboard: {
    flex: 1,
    justifyContent: 'flex-end',
    pointerEvents: 'box-none',
  },
  sheet: {
    backgroundColor: Colors.surface,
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
    borderBottomColor: Colors.line2,
  },
  title: {
    fontFamily: Typography.display,
    fontSize: Typography.sizes.xl,
    color: Colors.textPrimary,
  },
  closeText: {
    fontFamily: Typography.title,
    fontSize: Typography.sizes.sm,
    color: Colors.sageDeep,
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
    color: Colors.textMuted,
    marginBottom: Spacing.xs,
  },
  input: {
    backgroundColor: Colors.canvasSunken,
    color: Colors.textPrimary,
    borderRadius: Radius.md,
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.lg,
    fontFamily: Typography.body,
    fontSize: Typography.sizes.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.line2,
  },
  errorText: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.xs,
    color: Colors.danger,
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
  scanRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: Spacing.sm,
    marginBottom: Spacing.md,
  },
  productCard: {
    gap: Spacing.sm,
    padding: Spacing.md,
    marginBottom: Spacing.md,
    borderRadius: Radius.md,
    backgroundColor: Colors.sageTint,
  },
  productName: {
    fontFamily: Typography.title,
    fontSize: Typography.sizes.md,
    color: Colors.textPrimary,
  },
  productValues: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.sm,
    color: Colors.textSecondary,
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
    color: Colors.textPrimary,
  },
  listItem: {
    padding: Spacing.md,
    borderRadius: Radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.line2,
    backgroundColor: Colors.surface,
  },
  listItemActive: {
    backgroundColor: Colors.sageTint,
    borderColor: Colors.sageDeep,
  },
  listItemText: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.sm,
    color: Colors.textPrimary,
  },
  emptyText: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.sm,
    color: Colors.textMuted,
  },
});
