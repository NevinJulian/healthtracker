import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Modal, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  addCookedDishItem,
  COOKED_WEIGHT_MAX,
  createCookedDish,
  DISH_LOCKED_MESSAGE,
  DISH_NAME_MAX,
  getCookedDish,
  markCookedDishDone,
  removeCookedDishItem,
  setCookedDishWeight,
  updateCookedDish,
  updateCookedDishItem,
  type CookedDishDetail,
  type CookedDishItem,
  type CookedDishItemInput,
} from '../db/database';
import { Radius, Spacing, Typography } from '../theme/tokens';
import { makeStyles, useTheme } from '../theme/ThemeProvider';
import AddIngredientSheet from './AddIngredientSheet';
import Button from './Button';
import DayChips from './DayChips';
import DishPortionPrompt from './DishPortionPrompt';
import { parseGrams } from './dishInput';

export interface DishSheetProps {
  visible: boolean;
  /** Null opens an unsaved draft; nothing is written until its first ingredient or cooked weight. */
  dishId: number | null;
  today: string;
  onClose: () => void;
  onChanged: () => void;
}

const short = (value: number) => String(Math.round(value * 10) / 10);

function toInput(item: CookedDishItem, grams: number): CookedDishItemInput {
  return {
    name: item.name,
    grams,
    unit: item.unit,
    kcal100g: item.kcal_100g,
    protein100g: item.protein_100g,
    carbs100g: item.carbs_100g,
    fat100g: item.fat_100g,
    productId: item.product_id,
  };
}

export default function DishSheet({ visible, dishId, today, onClose, onChanged }: DishSheetProps) {
  const { colors } = useTheme();
  const styles = useStyles();
  const [id, setId] = useState<number | null>(dishId);
  const [dish, setDish] = useState<CookedDishDetail | null>(null);
  const [name, setName] = useState('Dish');
  const [date, setDate] = useState(today);
  const [weightText, setWeightText] = useState('');
  const [weightError, setWeightError] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [editing, setEditing] = useState<{ item: CookedDishItem; gramsText: string } | null>(null);
  const [portionOpen, setPortionOpen] = useState(false);
  const loadedRef = useRef<CookedDishDetail | null>(null);
  const busyRef = useRef(false);
  const inflightRef = useRef<Promise<void>>(Promise.resolve());

  const loading = dishId !== null && dish === null;

  const reload = useCallback(async (dishKey: number): Promise<CookedDishDetail | null> => {
    const loaded = await getCookedDish(dishKey);
    loadedRef.current = loaded;
    setDish(loaded);
    return loaded;
  }, []);

  useEffect(() => {
    if (dishId === null) return;
    let current = true;
    getCookedDish(dishId)
      .then((loaded) => {
        if (!current) return;
        if (!loaded) throw new Error('Dish not found');
        loadedRef.current = loaded;
        setDish(loaded);
        setName(loaded.name);
        setDate(loaded.cooked_on);
        setWeightText(loaded.cooked_weight_g === null ? '' : String(loaded.cooked_weight_g));
      })
      .catch((err) => {
        console.error('DishSheet: getCookedDish error', err);
        if (!current) return;
        Alert.alert('Could not load the dish', 'The dish could not be read.');
        onClose();
      });
    return () => {
      current = false;
    };
  }, [dishId]);

  const run = (action: () => Promise<void>) => {
    if (busyRef.current) return Promise.resolve();
    busyRef.current = true;
    const pending = (async () => {
      try {
        await action();
      } catch (err) {
        console.error('DishSheet: write error', err);
        Alert.alert('Could not save', err instanceof Error ? err.message : 'The change was not saved.');
      } finally {
        busyRef.current = false;
      }
    })();
    inflightRef.current = pending;
    return pending;
  };

  const saved = async (key: number) => {
    await reload(key);
    onChanged();
  };

  const addIngredient = async (item: CookedDishItemInput) => {
    if (id === null) {
      const created = await createCookedDish({ name, cookedOn: date, item });
      setId(created);
      await saved(created);
    } else {
      await addCookedDishItem(id, item);
      await saved(id);
    }
  };

  const saveHeader = (nextName: string, nextDate: string) =>
    run(async () => {
      if (id === null) return;
      await updateCookedDish(id, { name: nextName, cookedOn: nextDate });
      await saved(id);
    });

  const saveChangedName = async (dishKey: number): Promise<boolean> => {
    if (dish === null || name.trim() === dish.name) return false;
    await updateCookedDish(dishKey, { name, cookedOn: date });
    return true;
  };

  const close = async () => {
    if (loading) {
      onClose();
      return;
    }
    await inflightRef.current;
    await run(async () => {
      const loaded = loadedRef.current;
      if (id !== null && (name.trim() !== loaded?.name || date !== loaded?.cooked_on)) {
        await updateCookedDish(id, { name, cookedOn: date });
        onChanged();
      }
      onClose();
    });
  };

  const saveWeight = () =>
    run(async () => {
      const grams = parseGrams(weightText, COOKED_WEIGHT_MAX);
      if (weightText.trim() !== '' && grams === null) {
        setWeightError(true);
        return;
      }
      setWeightError(false);
      if (id === null) {
        if (grams === null) return;
        const created = await createCookedDish({ name, cookedOn: date, cookedWeightG: grams });
        setId(created);
        await saved(created);
      } else {
        await setCookedDishWeight(id, grams);
        await saved(id);
      }
    });

  const saveItemGrams = () =>
    run(async () => {
      if (!editing || id === null) return;
      const grams = parseGrams(editing.gramsText);
      if (grams === null) return;
      await updateCookedDishItem(editing.item.id, toInput(editing.item, grams));
      setEditing(null);
      await saved(id);
    });

  const removeItem = () =>
    run(async () => {
      if (!editing || id === null) return;
      await removeCookedDishItem(editing.item.id);
      setEditing(null);
      await saved(id);
    });

  const markDone = () =>
    Alert.alert(
      'Mark as done?',
      'The dish leaves the Dishes tab and quick add. Its portions stay in the log.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Mark as done',
          onPress: () =>
            void run(async () => {
              if (id === null) return;
              await saveChangedName(id);
              await markCookedDishDone(id);
              onChanged();
              onClose();
            }),
        },
      ]
    );

  const locked = dish?.locked ?? false;
  const canLog = dish !== null && dish.cooked_weight_g !== null;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={() => void close()}>
      <SafeAreaView style={styles.screen}>
        <View style={styles.header}>
          <Text style={styles.title}>Dish</Text>
          <TouchableOpacity onPress={() => void close()} accessibilityRole="button" accessibilityLabel="Close">
            <Text style={styles.closeText}>Close</Text>
          </TouchableOpacity>
        </View>

        {loading ? null : (
          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
            <Text style={styles.label}>Name</Text>
            <TextInput
              style={styles.input}
              value={name}
              onChangeText={setName}
              onEndEditing={() => void saveHeader(name, date)}
              maxLength={DISH_NAME_MAX}
              accessibilityLabel="Dish name"
              placeholderTextColor={colors.textMuted}
            />
            <DayChips
              today={today}
              day={date}
              onSelect={(next) => {
                setDate(next);
                void saveHeader(name, next);
              }}
            />

            <Text style={styles.sectionTitle}>Ingredients</Text>
            {dish?.items.map((item) => (
              <TouchableOpacity
                key={item.id}
                style={styles.item}
                disabled={locked}
                onPress={() => setEditing({ item, gramsText: String(item.grams) })}
                accessibilityRole="button"
              >
                <Text style={styles.itemText}>
                  {`${item.name} · ${short(item.grams)} ${item.unit} · ${Math.round((item.kcal_100g * item.grams) / 100)} kcal`}
                </Text>
              </TouchableOpacity>
            ))}
            {editing && !locked ? (
              <View style={styles.editor}>
                <Text style={styles.label}>{`${editing.item.name} (${editing.item.unit})`}</Text>
                <TextInput
                  style={styles.input}
                  value={editing.gramsText}
                  onChangeText={(gramsText) => setEditing({ ...editing, gramsText })}
                  keyboardType="decimal-pad"
                  accessibilityLabel="Ingredient grams"
                  placeholderTextColor={colors.textMuted}
                />
                <View style={styles.actions}>
                  <Button title="Save amount" onPress={() => void saveItemGrams()} style={styles.action} />
                  <Button title="Remove" variant="ghost" onPress={() => void removeItem()} style={styles.action} />
                  <Button title="Cancel" variant="ghost" onPress={() => setEditing(null)} style={styles.action} />
                </View>
              </View>
            ) : null}
            {!locked ? <Button title="Add ingredient" variant="ghost" onPress={() => setAddOpen(true)} /> : null}

            {dish ? (
              <Text style={styles.totals}>
                {`Total: ${Math.round(dish.totals.calories)} kcal · ${short(dish.totals.protein)} g protein · ${short(dish.totals.carbs)} g carbs · ${short(dish.totals.fat)} g fat`}
              </Text>
            ) : null}

            <Text style={styles.label}>Cooked weight (g)</Text>
            <TextInput
              style={[styles.input, locked && styles.inputLocked]}
              value={weightText}
              onChangeText={setWeightText}
              editable={!locked}
              keyboardType="decimal-pad"
              accessibilityLabel="Cooked weight (g)"
              placeholderTextColor={colors.textMuted}
            />
            <Text style={styles.hint}>Without the pot</Text>
            {weightError ? (
              <Text style={styles.errorText}>{`Cooked weight must be above 0 and at most ${COOKED_WEIGHT_MAX}`}</Text>
            ) : null}
            {!locked ? <Button title="Save weight" variant="ghost" onPress={() => void saveWeight()} /> : null}

            {locked ? <Text style={styles.notice}>{DISH_LOCKED_MESSAGE}</Text> : null}
            {dish?.left_g != null ? <Text style={styles.hint}>{`${short(dish.left_g)} g left`}</Text> : null}

            {portionOpen && dish && canLog ? (
              <DishPortionPrompt
                dish={dish}
                today={today}
                onLogged={() => {
                  setPortionOpen(false);
                  void run(() => saved(dish.id));
                }}
                onCancel={() => setPortionOpen(false)}
              />
            ) : (
              <Button title="Log a portion" onPress={() => setPortionOpen(true)} disabled={!canLog} />
            )}
            {id !== null ? <Button title="Mark as done" variant="ghost" onPress={markDone} /> : null}
          </ScrollView>
        )}
      </SafeAreaView>
      <AddIngredientSheet visible={addOpen} onClose={() => setAddOpen(false)} onAdd={addIngredient} />
    </Modal>
  );
}

const useStyles = makeStyles((colors) => ({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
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
    gap: Spacing.sm,
    paddingBottom: Spacing.xxl,
  },
  sectionTitle: {
    fontFamily: Typography.title,
    fontSize: Typography.sizes.md,
    color: colors.textPrimary,
    marginTop: Spacing.md,
  },
  label: {
    fontFamily: Typography.label,
    fontSize: Typography.sizes.xs,
    color: colors.textMuted,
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
  inputLocked: {
    opacity: 0.6,
  },
  item: {
    padding: Spacing.md,
    borderRadius: Radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line2,
    backgroundColor: colors.surface,
  },
  itemText: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.sm,
    color: colors.textPrimary,
  },
  editor: {
    gap: Spacing.sm,
    padding: Spacing.md,
    borderRadius: Radius.md,
    backgroundColor: colors.sageTint,
  },
  actions: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  action: {
    flex: 1,
  },
  totals: {
    fontFamily: Typography.title,
    fontSize: Typography.sizes.sm,
    color: colors.textPrimary,
    marginTop: Spacing.md,
  },
  hint: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.xs,
    color: colors.textMuted,
  },
  errorText: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.xs,
    color: colors.danger,
  },
  notice: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.sm,
    color: colors.textSecondary,
    padding: Spacing.md,
    borderRadius: Radius.md,
    backgroundColor: colors.canvasSunken,
  },
}));
