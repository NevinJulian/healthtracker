// Design tokens for the HealthTracker app.
// Verdure — calm-wellness aesthetic (warm linen, sage, clay, sky, gold).
// See design/verdure/DESIGN.md for the full system.

export const LightColors = {
  // Base surfaces
  background: '#F3EFE7',      // warm linen canvas
  surface: '#FBF9F4',         // cards / nav surface
  surfaceElevated: '#FFFFFF', // raised cards
  border: '#E4DFD4',          // hairline (also used as Colors.border + alpha hex)

  // Brand / accent — sage
  accent: '#7C9A85',
  accentDark: '#4E6B58',
  accentGlow: 'rgba(124, 154, 133, 0.15)',

  // Secondary accent — clay (food / warmth)
  secondary: '#C98A6B',
  secondaryGlow: 'rgba(201, 138, 107, 0.15)',

  // Semantic
  success: '#7C9A85',
  warning: '#C9A86A',         // muted gold
  danger: '#C2705A',          // soft clay-red
  rest: '#8FAABF',            // calm sky

  // Text
  textPrimary: '#2C352E',     // deep pine
  textSecondary: '#5E665E',
  textMuted: '#696E67',       // darkened from #98A096 for WCAG AA: ≥4.5:1 on surface & canvas (#294)
  textDimmed: '#6E736C',

  // Completion badges
  badgeComplete: '#7C9A85',
  badgePartial: '#C9A86A',
  badgeNone: '#E4DFD4',
  badgeRest: '#8FAABF',

  // Verdure extended palette (new)
  sage: '#7C9A85',
  sageDeep: '#4E6B58',
  sageTint: '#E6ECE2',
  clay: '#C98A6B',
  clayDeep: '#945A3F',        // darkened from #9A5E42 for WCAG AA: ≥4.5:1 on clayTint (#294)
  clayTint: '#F3E6DB',
  sky: '#8FAABF',
  skyDeep: '#516675',
  skyTint: '#E4EBF0',
  gold: '#C9A86A',
  goldDeep: '#8A7434',
  goldTint: '#F1E8D4',
  canvas: '#F3EFE7',
  canvasSunken: '#ECE6DA',

  // Hairline border tokens (from DESIGN.md §2)
  line: 'rgba(44,53,46,0.08)',   // subtle hairline — depth via tone, not hard lines
  line2: 'rgba(44,53,46,0.15)',  // stronger border, empty checkbox ring

  // White text on deep-accent fills (hero block, deep-sage panel)
  textOnAccent: '#FFFFFF',
  textOnAccentMuted: 'rgba(255,255,255,0.82)',
  fillOnAccent: 'rgba(255,255,255,0.18)',

  scrim: 'rgba(44,53,46,0.45)',
  scrimStrong: 'rgba(44,53,46,0.55)',
  shadow: '#2C352E',

  sageDeepFill: '#4E6B58',     // sageDeep as a panel fill
  textOnPanel: '#FBF9F4',
  textOnSage: '#FFFFFF',       // text on sage / accent fills
};

export type ThemeColors = typeof LightColors;

export const DarkColors: ThemeColors = {
  background: '#141A17',
  surface: '#1C2420',
  surfaceElevated: '#242E29',
  border: '#34413A',

  accent: '#A6C6B0',
  accentDark: '#CBE2D2',
  accentGlow: 'rgba(147, 179, 157, 0.15)',

  secondary: '#D2A18A',
  secondaryGlow: 'rgba(210, 161, 138, 0.15)',

  success: '#A6C6B0',
  warning: '#D1B77F',
  danger: '#E5A18F',
  rest: '#9FB6C8',

  textPrimary: '#F0F4F0',
  textSecondary: '#B0B7B1',
  textMuted: '#9EA7A0',
  textDimmed: '#858E87',

  badgeComplete: '#A6C6B0',
  badgePartial: '#D1B77F',
  badgeNone: '#34413A',
  badgeRest: '#9FB6C8',

  sage: '#A6C6B0',
  sageDeep: '#CBE2D2',
  sageTint: '#233028',
  clay: '#D2A18A',
  clayDeep: '#EBC0AA',
  clayTint: '#382B24',
  sky: '#9FB6C8',
  skyDeep: '#BED3E2',
  skyTint: '#24313A',
  gold: '#D1B77F',
  goldDeep: '#E5CF9A',
  goldTint: '#362F21',
  canvas: '#141A17',
  canvasSunken: '#101512',

  line: 'rgba(233,238,233,0.08)',
  line2: 'rgba(233,238,233,0.16)',

  textOnAccent: '#FFFFFF',
  textOnAccentMuted: 'rgba(255,255,255,0.75)',
  fillOnAccent: 'rgba(255,255,255,0.12)',

  scrim: 'rgba(8,11,9,0.6)',
  scrimStrong: 'rgba(8,11,9,0.7)',
  shadow: '#080B09',

  sageDeepFill: '#2F4638',
  textOnPanel: '#F1F4F1',
  textOnSage: '#050A07',
};

export const Colors = LightColors;

export const Typography = {
  // Plus Jakarta Sans 500 — base sans-serif for body text and UI
  fontFamily: 'PlusJakartaSans_500Medium' as string,
  // Fraunces 600 SemiBold — soft serif for display: screen titles, big numbers, recipe titles
  display: 'Fraunces_600SemiBold' as string,
  // Plus Jakarta Sans 500 — body copy, rows, descriptions
  body: 'PlusJakartaSans_500Medium' as string,
  // Plus Jakarta Sans 600 — section titles, nav labels
  title: 'PlusJakartaSans_600SemiBold' as string,
  // Plus Jakarta Sans 700 — micro-labels, uppercase caps (10px, +0.12em tracking, mute color)
  label: 'PlusJakartaSans_700Bold' as string,
  sizes: {
    xs: 11,
    sm: 13,
    md: 15,
    lg: 17,
    xl: 20,
    xxl: 26,
    hero: 34,
  },
  weights: {
    regular: '400' as const,
    medium: '500' as const,
    semibold: '600' as const,
    bold: '700' as const,
    black: '900' as const,
  },
  letterSpacing: {
    tight: -0.5,
  },
};

export const Spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
};

export const Radius = {
  sm: 10,
  md: 16,
  lg: 20,
  xl: 26,
  full: 999,
};
