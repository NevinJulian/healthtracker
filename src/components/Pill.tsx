import React from 'react';
import { View, Text, StyleSheet, ViewStyle, StyleProp } from 'react-native';
import { Radius, Spacing, Typography } from '../theme/tokens';
import { makeStyles, useTheme } from '../theme/ThemeProvider';
import { AccentFamily } from './IconChip';

export interface PillProps {
  /** Text label or numeric count to display */
  label: string | number;
  /** Accent colour family for tint bg + deep-shade text */
  accent?: AccentFamily;
  style?: StyleProp<ViewStyle>;
  /**
   * Override the accessibility label when the raw text needs richer context,
   * e.g. "3 of 5 exercises complete" instead of just "3/5".
   * When omitted the pill's text label is used by the accessibility tree.
   */
  accessibilityLabel?: string;
}

const PILL_BG = {
  sage: 'sageTint',
  clay: 'clayTint',
  sky: 'skyTint',
  gold: 'goldTint',
} as const;

const PILL_TEXT = {
  sage: 'sageDeep',
  clay: 'clayDeep',
  sky: 'skyDeep',
  gold: 'goldDeep',
} as const;

/**
 * Verdure Pill — 999-radius small label or count badge.
 * Tint background + deep-shade text per accent family (DESIGN.md §2).
 */
export default function Pill({ label, accent = 'sage', style, accessibilityLabel }: PillProps) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View
      style={[styles.pill, { backgroundColor: colors[PILL_BG[accent]] }, style]}
      accessible={accessibilityLabel !== undefined}
      accessibilityLabel={accessibilityLabel}
      importantForAccessibility={accessibilityLabel !== undefined ? 'yes' : 'no-hide-descendants'}
    >
      <Text style={[styles.text, { color: colors[PILL_TEXT[accent]] }]}>
        {String(label)}
      </Text>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  pill: {
    borderRadius: Radius.full,
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs - 1,
    alignSelf: 'flex-start',
    minWidth: 24,
    alignItems: 'center',
  },
  text: {
    fontFamily: Typography.label,
    fontSize: Typography.sizes.xs,
    fontWeight: Typography.weights.bold,
    letterSpacing: 0.4,
    textAlign: 'center',
  },
}));
