import React from 'react';
import { View, Text, ViewStyle, StyleProp } from 'react-native';
import { Spacing, Typography } from '../theme/tokens';
import { makeStyles } from '../theme/ThemeProvider';

export interface ScreenHeaderProps {
  /** Display title, only for a screen whose title the navigation header does not show. */
  title?: string;
  /** One line of counts, a range or a hint, in body weight. */
  subtitle?: string;
  /** Optional trailing action slot (e.g. a Button or icon) */
  trailing?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}

/**
 * Verdure ScreenHeader — the compact line at the top of a screen's content.
 * The navigation header above it owns the screen title.
 */
export default function ScreenHeader({
  title,
  subtitle,
  trailing,
  style,
}: ScreenHeaderProps) {
  const styles = useStyles();
  return (
    <View style={[styles.container, style]}>
      <View style={styles.textBlock}>
        {title != null && <Text style={styles.title}>{title}</Text>}
        {subtitle != null && (
          <Text style={styles.subtitle}>{subtitle}</Text>
        )}
      </View>
      {trailing != null && (
        <View style={styles.trailingSlot}>{trailing}</View>
      )}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
  },
  textBlock: {
    flex: 1,
  },
  title: {
    fontFamily: Typography.display,
    fontSize: Typography.sizes.xxl,
    color: colors.textPrimary,
    letterSpacing: -0.5,
    lineHeight: Typography.sizes.xxl * 1.15,
  },
  subtitle: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.sm,
    color: colors.textSecondary,
  },
  trailingSlot: {
    marginLeft: Spacing.md,
  },
}));
