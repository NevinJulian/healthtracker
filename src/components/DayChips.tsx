import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity } from 'react-native';
import { addDays } from '../utils/dates';
import { Radius, Spacing, Typography } from '../theme/tokens';
import { makeStyles } from '../theme/ThemeProvider';

const DAYS_BACK = 6;

export interface DayChipsProps {
  /** Local YYYY-MM-DD of today; the chips count back from it. */
  today: string;
  day: string;
  onSelect: (date: string) => void;
}

function chipLabel(date: string, index: number): string {
  if (index === 0) return 'Today';
  if (index === 1) return 'Yesterday';
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' });
}

export default function DayChips({ today, day, onSelect }: DayChipsProps) {
  const styles = useStyles();
  const days = useMemo(() => Array.from({ length: DAYS_BACK + 1 }, (_, i) => addDays(today, -i)), [today]);
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
      {days.map((date, i) => {
        const active = date === day;
        return (
          <TouchableOpacity
            key={date}
            style={[styles.chip, active && styles.chipActive]}
            onPress={() => onSelect(date)}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
          >
            <Text style={[styles.chipText, active && styles.chipTextActive]}>{chipLabel(date, i)}</Text>
          </TouchableOpacity>
        );
      })}
    </ScrollView>
  );
}

const useStyles = makeStyles((colors) => ({
  chips: {
    paddingBottom: Spacing.md,
  },
  chip: {
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: Radius.full,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line2,
    backgroundColor: colors.canvasSunken,
    marginRight: Spacing.sm,
  },
  chipActive: {
    backgroundColor: colors.sageTint,
    borderColor: colors.sageDeep,
  },
  chipText: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.sm,
    color: colors.textSecondary,
  },
  chipTextActive: {
    color: colors.sageDeep,
    fontWeight: Typography.weights.semibold,
  },
}));
