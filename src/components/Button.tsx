import React from 'react';
import {
  TouchableOpacity,
  Text,
  ViewStyle,
  TextStyle,
  StyleProp,
} from 'react-native';
import { MinTouchHeight, Radius, Spacing, Typography } from '../theme/tokens';
import { makeStyles } from '../theme/ThemeProvider';

export type ButtonVariant = 'primary' | 'ghost';

export interface ButtonProps {
  title: string;
  onPress: () => void;
  variant?: ButtonVariant;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  /** Override the accessibility label. Defaults to the button title. */
  accessibilityLabel?: string;
}

/**
 * Verdure Button.
 *
 * primary — solid sage fill, white text.
 * ghost   — surface bg, line2-equivalent border, sageDeep text.
 */
export default function Button({
  title,
  onPress,
  variant = 'primary',
  disabled = false,
  style,
  accessibilityLabel,
}: ButtonProps) {
  const styles = useStyles();
  const containerStyle: StyleProp<ViewStyle> = [
    styles.base,
    variant === 'primary' ? styles.primary : styles.ghost,
    disabled && styles.disabled,
    style,
  ];

  const textStyle: StyleProp<TextStyle> = [
    styles.text,
    variant === 'primary' ? styles.primaryText : styles.ghostText,
    disabled && styles.disabledText,
  ];

  return (
    <TouchableOpacity
      style={containerStyle}
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.75}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ disabled }}
    >
      <Text style={textStyle} importantForAccessibility="no-hide-descendants">{title}</Text>
    </TouchableOpacity>
  );
}

const useStyles = makeStyles((colors) => ({
  base: {
    borderRadius: Radius.button,
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.xl,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: MinTouchHeight,
  },
  primary: {
    backgroundColor: colors.sageFill,
  },
  ghost: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  disabled: {
    opacity: 0.45,
  },
  text: {
    fontFamily: Typography.title,
    fontSize: Typography.sizes.sm,
    fontWeight: Typography.weights.semibold,
  },
  primaryText: {
    color: colors.surface,
  },
  ghostText: {
    color: colors.sageDeep,
  },
  disabledText: {
    // Opacity on the container already handles visual muting
  },
}));
