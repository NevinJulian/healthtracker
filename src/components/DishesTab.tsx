import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity } from 'react-native';
import type { CookedDishSummary } from '../db/database';
import { Colors, Spacing, Typography } from '../theme/tokens';
import Button from './Button';
import Card from './Card';

export interface DishesTabProps {
  dishes: CookedDishSummary[];
  onNew: () => void;
  onOpen: (id: number) => void;
}

const round1 = (value: number) => Math.round(value * 10) / 10;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function dateLabel(key: string): string {
  const [, m, d] = key.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]}`;
}

function rowText(dish: CookedDishSummary): string {
  const left = dish.left_g === null ? 'set cooked weight' : `${round1(dish.left_g)} g left`;
  return `${dish.name} · ${dateLabel(dish.cooked_on)} · ${Math.round(dish.totals.calories)} kcal · ${left}`;
}

export default function DishesTab({ dishes, onNew, onOpen }: DishesTabProps) {
  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <Button title="+ New dish" onPress={onNew} />
      {dishes.length === 0 ? (
        <Text style={styles.emptyText}>No open dishes. Tap + New dish.</Text>
      ) : (
        dishes.map((dish) => (
          <TouchableOpacity
            key={dish.id}
            onPress={() => onOpen(dish.id)}
            activeOpacity={0.75}
            accessibilityRole="button"
          >
            <Card>
              <Text style={styles.rowText}>{rowText(dish)}</Text>
            </Card>
          </TouchableOpacity>
        ))
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  content: {
    padding: Spacing.lg,
    gap: Spacing.md,
    paddingBottom: Spacing.xxl,
  },
  rowText: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.md,
    color: Colors.textPrimary,
  },
  emptyText: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.sm,
    color: Colors.textMuted,
    textAlign: 'center',
  },
});
