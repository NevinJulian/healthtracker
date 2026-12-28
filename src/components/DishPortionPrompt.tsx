import React, { useRef, useState } from 'react';
import { Alert, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { addDishPortion, FOOD_LOG_GRAMS_MAX, type CookedDishSummary } from '../db/database';
import { Radius, Spacing, Typography } from '../theme/tokens';
import { makeStyles, useTheme } from '../theme/ThemeProvider';
import Button from './Button';
import DayChips from './DayChips';
import { parseGrams } from './dishInput';

export interface DishPortionPromptProps {
  dish: CookedDishSummary;
  today: string;
  /** When set, the day is fixed by the caller and no day chips are shown. */
  day?: string;
  actionLabel?: string;
  onLogged: () => void;
  onCancel: () => void;
  /** When set, the dish is named with a link to pick another one, and there is no Cancel. */
  onChangeDish?: () => void;
}

const GRAMS_LABEL = 'Portion size (g)';
const short = (value: number) => String(Math.round(value * 10) / 10);

export default function DishPortionPrompt({
  dish,
  today,
  day,
  actionLabel = 'Log',
  onLogged,
  onCancel,
  onChangeDish,
}: DishPortionPromptProps) {
  const { colors } = useTheme();
  const styles = useStyles();
  const [ownDay, setOwnDay] = useState(today);
  const [gramsText, setGramsText] = useState('');
  const busyRef = useRef(false);
  const grams = parseGrams(gramsText, FOOD_LOG_GRAMS_MAX);
  const date = day ?? ownDay;

  const save = async (portion: number) => {
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      await addDishPortion({ dishId: dish.id, date, grams: portion });
      onLogged();
    } catch (err) {
      console.error('DishPortionPrompt: addDishPortion error', err);
      Alert.alert('Could not save', err instanceof Error ? err.message : 'The portion was not saved.');
    } finally {
      busyRef.current = false;
    }
  };

  const handleLog = () => {
    if (grams === null) return;
    if (dish.left_g !== null && grams > dish.left_g) {
      Alert.alert(`Only ${short(dish.left_g)} g left. Log anyway?`, undefined, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Log anyway', onPress: () => void save(grams) },
      ]);
      return;
    }
    void save(grams);
  };

  const header = onChangeDish ? (
    <View style={styles.header}>
      <Text style={styles.name}>{dish.name}</Text>
      <TouchableOpacity
        onPress={() => {
          // A running save would still log, and its onLogged would close the next dish.
          if (!busyRef.current) onChangeDish();
        }}
        hitSlop={Spacing.md}
        accessibilityRole="button"
        accessibilityLabel="Change dish"
      >
        <Text style={styles.link}>Change dish</Text>
      </TouchableOpacity>
    </View>
  ) : null;

  if (dish.itemCount === 0) {
    return (
      <View style={styles.box}>
        {header}
        <Text style={styles.message}>Add an ingredient first.</Text>
        {header ? null : <Button title="Cancel" variant="ghost" onPress={onCancel} />}
      </View>
    );
  }

  if (dish.cooked_weight_g === null) {
    return (
      <View style={styles.box}>
        {header}
        <Text style={styles.message}>Enter the cooked weight in Meal Prep first.</Text>
        {header ? null : <Button title="Cancel" variant="ghost" onPress={onCancel} />}
      </View>
    );
  }

  return (
    <View style={styles.box}>
      {header}
      {day === undefined ? <DayChips today={today} day={ownDay} onSelect={setOwnDay} /> : null}
      <Text style={styles.label}>{GRAMS_LABEL}</Text>
      <TextInput
        style={styles.input}
        value={gramsText}
        onChangeText={setGramsText}
        keyboardType="decimal-pad"
        accessibilityLabel={GRAMS_LABEL}
        placeholderTextColor={colors.textMuted}
      />
      {gramsText !== '' && grams === null ? (
        <Text style={styles.errorText}>{`Grams must be above 0 and at most ${FOOD_LOG_GRAMS_MAX}`}</Text>
      ) : null}
      <View style={styles.actions}>
        <Button title={actionLabel} onPress={handleLog} disabled={grams === null} style={styles.action} />
        {header ? null : <Button title="Cancel" variant="ghost" onPress={onCancel} style={styles.action} />}
      </View>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  box: {
    gap: Spacing.sm,
    padding: Spacing.md,
    borderRadius: Radius.md,
    backgroundColor: colors.sageTint,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  name: {
    flex: 1,
    fontFamily: Typography.title,
    fontSize: Typography.sizes.md,
    color: colors.textPrimary,
  },
  link: {
    fontFamily: Typography.title,
    fontSize: Typography.sizes.sm,
    color: colors.sageDeep,
    fontWeight: Typography.weights.semibold,
  },
  message: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.sm,
    color: colors.textPrimary,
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
  errorText: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.xs,
    color: colors.danger,
  },
  actions: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  action: {
    flex: 1,
  },
}));
