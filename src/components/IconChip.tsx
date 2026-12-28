import React from 'react';
import { View, StyleSheet, ViewStyle, StyleProp } from 'react-native';
import { Radius, Spacing } from '../theme/tokens';
import { useTheme } from '../theme/ThemeProvider';

export type AccentFamily = 'sage' | 'clay' | 'sky' | 'gold';

export interface IconChipProps {
  /** Icon content — any ReactNode (Text character, SVG, image, etc.) */
  icon: React.ReactNode;
  /** Accent colour family for tint background + icon tinting */
  accent?: AccentFamily;
  /** Override the chip size (width = height). Defaults to 40. */
  size?: number;
  style?: StyleProp<ViewStyle>;
}

const ACCENT_BACKGROUNDS = {
  sage: 'sageTint',
  clay: 'clayTint',
  sky: 'skyTint',
  gold: 'goldTint',
} as const;

/**
 * Verdure IconChip — rounded tinted square for holding an icon.
 * Radius 12–13, tint bg + deep-shade icon colour per accent family (DESIGN.md §2).
 * Pass any ReactNode as `icon`; colour a vector icon with the accent's deep shade
 * from `useTheme().colors`, e.g. `colors.sageDeep`.
 */
export default function IconChip({
  icon,
  accent = 'sage',
  size = 40,
  style,
}: IconChipProps) {
  const { colors } = useTheme();
  const chipStyle: ViewStyle = {
    width: size,
    height: size,
    borderRadius: size <= 32 ? Radius.sm - 2 : 13, // ~12–13 as spec
    backgroundColor: colors[ACCENT_BACKGROUNDS[accent]],
    alignItems: 'center',
    justifyContent: 'center',
  };

  return (
    <View style={[chipStyle, styles.base, style]}>
      {icon}
    </View>
  );
}

const styles = StyleSheet.create({
  base: {
    // flex children centred — layout declared inline to keep size dynamic
    overflow: 'hidden',
  },
});
