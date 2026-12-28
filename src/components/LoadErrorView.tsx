import React from 'react';
import { View, Text, StyleSheet } from 'react-native';

import { Radius, Spacing, Typography } from '../theme/tokens';
import { makeStyles } from '../theme/ThemeProvider';
import Button from './Button';

export interface LoadErrorViewProps {
  variant: 'screen' | 'banner';
  onRetry: () => void;
  title?: string;
}

export default function LoadErrorView({ variant, onRetry, title }: LoadErrorViewProps) {
  const styles = useStyles();
  if (variant === 'banner') {
    return (
      <View style={styles.refreshBanner}>
        <Text style={styles.refreshBannerText}>
          Couldn't refresh. Showing the last loaded data.
        </Text>
        <Button
          title="Retry"
          accessibilityLabel="Retry"
          variant="ghost"
          onPress={onRetry}
          style={styles.refreshBannerRetry}
        />
      </View>
    );
  }

  return (
    <View style={styles.errorState}>
      <Text style={styles.errorTitle}>{title}</Text>
      <Text style={styles.errorSub}>Your data is safe. Try again.</Text>
      <Button
        title="Retry"
        accessibilityLabel="Retry"
        onPress={onRetry}
        style={styles.errorRetry}
      />
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  errorState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.xxl,
    gap: Spacing.sm,
  },
  errorTitle: {
    fontFamily: Typography.title,
    fontSize: Typography.sizes.md,
    color: colors.textPrimary,
    fontWeight: Typography.weights.semibold,
  },
  errorSub: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.sm,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  errorRetry: {
    marginTop: Spacing.md,
  },
  refreshBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.md,
    marginHorizontal: Spacing.lg,
    padding: Spacing.md,
    backgroundColor: colors.clayTint,
    borderRadius: Radius.md,
  },
  refreshBannerText: {
    flex: 1,
    fontFamily: Typography.body,
    fontSize: Typography.sizes.sm,
    color: colors.clayDeep,
  },
  refreshBannerRetry: {
    paddingVertical: Spacing.xs,
    paddingHorizontal: Spacing.md,
  },
}));
