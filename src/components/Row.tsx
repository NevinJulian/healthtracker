import React from 'react';
import { View, Text, ViewStyle, StyleProp } from 'react-native';
import { Radius, Spacing, Typography } from '../theme/tokens';
import { makeStyles } from '../theme/ThemeProvider';

export interface RowProps {
  /** Optional leading element (e.g. IconChip) */
  leading?: React.ReactNode;
  /** Primary row label — Jakarta 600 */
  title: string;
  /** Optional secondary label — body weight */
  subtitle?: string;
  /** Optional trailing element (e.g. Pill, chevron, checkbox) */
  trailing?: React.ReactNode;
  /** Fades the title and subtitle, for done or upcoming items. */
  dimmed?: boolean;
  style?: StyleProp<ViewStyle>;
  /**
   * When true, the row is exposed as a single accessible element.
   * Combine with `accessibilityLabel` to provide a richer announcement than
   * reading title + subtitle individually.
   */
  accessible?: boolean;
  /** Custom accessibility label used when `accessible={true}`. */
  accessibilityLabel?: string;
}

/**
 * Verdure Row — the core list layout primitive.
 * Optional leading slot | title + subtitle | optional trailing slot.
 * Used across Today, Cooking, Plan and any list surface.
 */
export default function Row({ leading, title, subtitle, trailing, dimmed, style, accessible, accessibilityLabel }: RowProps) {
  const styles = useStyles();
  return (
    <View
      style={[styles.row, style]}
      accessible={accessible}
      accessibilityLabel={accessibilityLabel}
    >
      {leading != null && <View style={styles.leadingSlot}>{leading}</View>}
      <View style={styles.textBlock}>
        <Text style={[styles.title, dimmed && styles.dimmed]} numberOfLines={1}>
          {title}
        </Text>
        {subtitle != null && (
          <Text style={[styles.subtitle, dimmed && styles.dimmed]} numberOfLines={1}>
            {subtitle}
          </Text>
        )}
      </View>
      {trailing != null && <View style={styles.trailingSlot}>{trailing}</View>}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    minHeight: 52,
  },
  leadingSlot: {
    marginRight: Spacing.md,
  },
  textBlock: {
    flex: 1,
  },
  title: {
    fontFamily: Typography.title,
    fontSize: Typography.sizes.sm,
    color: colors.textPrimary,
  },
  subtitle: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.xs,
    color: colors.textSecondary,
    marginTop: 2,
  },
  dimmed: {
    color: colors.textDimmed,
  },
  trailingSlot: {
    marginLeft: Spacing.md,
  },
}));
