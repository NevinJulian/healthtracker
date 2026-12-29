import { LightColors } from '../tokens';

// The light values are fixed: a change here changes how light mode looks.
const BEFORE = {
  background: '#F3EFE7',
  surface: '#FBF9F4',
  surfaceElevated: '#FFFFFF',
  border: '#E4DFD4',
  accent: '#7C9A85',
  accentDark: '#4E6B58',
  accentGlow: 'rgba(124, 154, 133, 0.15)',
  secondary: '#C98A6B',
  secondaryGlow: 'rgba(201, 138, 107, 0.15)',
  success: '#7C9A85',
  warning: '#C9A86A',
  danger: '#A0513B',
  rest: '#8FAABF',
  textPrimary: '#2C352E',
  textSecondary: '#5B625B',
  textMuted: '#646963',
  textDimmed: '#6E736C',
  badgeComplete: '#7C9A85',
  badgePartial: '#C9A86A',
  badgeNone: '#E4DFD4',
  badgeRest: '#8FAABF',
  sage: '#7C9A85',
  sageDeep: '#4E6B58',
  sageTint: '#E6ECE2',
  sageFill: '#5D7966',
  clay: '#C98A6B',
  clayDeep: '#93593F',
  clayTint: '#F3E6DB',
  sky: '#8FAABF',
  skyDeep: '#516675',
  skyTint: '#E4EBF0',
  gold: '#C9A86A',
  goldDeep: '#79662E',
  goldTint: '#F1E8D4',
  canvas: '#F3EFE7',
  canvasSunken: '#ECE6DA',
  line: 'rgba(44,53,46,0.08)',
  line2: 'rgba(44,53,46,0.15)',
  textOnAccent: '#FFFFFF',
};

it('keeps every earlier light value', () => {
  expect(LightColors).toEqual(expect.objectContaining(BEFORE));
});
