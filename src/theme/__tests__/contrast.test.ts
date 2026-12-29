import { DarkColors, LightColors, type ThemeColors } from '../tokens';

type Token = keyof ThemeColors;
type Rgba = [number, number, number, number];

interface Pair {
  text: Token;
  /** Fills behind the text, bottom to top; the bottom one is opaque. */
  on: Token[];
  /** Applies to the text and the top fill, over the fill below. */
  opacity?: number;
  /** 20 px and up. */
  large?: boolean;
}

// Not gated: disabled controls (WCAG exempt) and textSecondary on accent, which only a
// disabled gym day shows.
function pairs(on: string, texts: string, extra: Omit<Pair, 'text' | 'on'> = {}): Pair[] {
  return texts.split(' ').map((text) => ({ text: text as Token, on: on.split('+') as Token[], ...extra }));
}

const PAIRS: Pair[] = [
  ...pairs('accent', 'textOnSage'),
  ...pairs('background', 'danger sageDeep textMuted textPrimary textSecondary'),
  ...pairs('background', 'textPrimary', { large: true }),
  ...pairs('canvas', 'sageDeep textMuted textPrimary textSecondary'),
  ...pairs('canvas', 'textPrimary', { large: true }),
  ...pairs('canvasSunken', 'clay clayDeep danger gold goldDeep sage sageDeep sky textMuted textPrimary textSecondary'),
  ...pairs('clayTint', 'clay clayDeep sageDeep skyDeep textMuted textPrimary textSecondary'),
  ...pairs('clayTint', 'clayDeep', { large: true }),
  ...pairs('goldTint', 'clayDeep goldDeep sageDeep skyDeep textPrimary'),
  ...pairs('sageDeepFill+fillOnAccent', 'textOnAccent'),
  ...pairs('sageDeepFill', 'textOnAccent', { large: true }),
  ...pairs('sageDeepFill', 'textOnAccentMuted'),
  ...pairs('sageDeepFill', 'textOnPanel', { large: true }),
  ...pairs('sageDeepFill', 'textOnPanel', { opacity: 0.9 }),
  ...pairs('sageDeepFill', 'textOnPanel', { opacity: 0.75 }),
  ...pairs('sage', 'surface textOnSage'),
  ...pairs('sageTint', 'clayDeep danger goldDeep sageDeep skyDeep textMuted textPrimary textSecondary'),
  ...pairs('sageTint', 'sageDeep', { large: true }),
  ...pairs('skyTint', 'clayDeep sageDeep skyDeep textMuted'),
  ...pairs('surface+line2', 'textSecondary'),
  ...pairs('surface', 'clay clayDeep danger goldDeep sage sageDeep skyDeep textMuted textPrimary textSecondary'),
  ...pairs('surface', 'sageDeep textMuted textPrimary', { large: true }),
  ...pairs('surface', 'textDimmed'),
  // Navigator: header, active drawer item, inactive drawer item.
  ...pairs('surface', 'textPrimary'),
  ...pairs('sageTint', 'sageDeep'),
  ...pairs('background', 'textSecondary'),
];

// Light keeps its old values; these pairs were already below the threshold.
const LIGHT_EXCEPTIONS: Record<string, number> = {
  'gold on canvasSunken': 1.82,
  'sky on canvasSunken': 1.95,
  'clay on canvasSunken': 2.3,
  'clay on clayTint': 2.34,
  'sage on canvasSunken': 2.48,
  'clay on surface': 2.72,
  'surface on sage': 2.93,
  'sage on surface': 2.93,
  'danger on canvasSunken': 2.93,
  'danger on sageTint': 3.03,
  'textOnSage on accent': 3.08,
  'textOnSage on sage': 3.08,
  'danger on background': 3.18,
  'danger on surface': 3.47,
  'textOnAccentMuted on sageDeepFill': 3.54,
  'goldDeep on canvasSunken': 3.65,
  'goldDeep on goldTint': 3.72,
  'goldDeep on sageTint': 3.77,
  'textOnAccent on sageDeepFill+fillOnAccent': 3.95,
  'textOnPanel on sageDeepFill @0.75': 3.96,
  'textMuted on canvasSunken': 4.2,
  'textMuted on clayTint': 4.26,
  'textSecondary on surface+line2': 4.3,
  'goldDeep on surface': 4.31,
  'textMuted on skyTint': 4.33,
  'textMuted on sageTint': 4.34,
  'clayDeep on canvasSunken': 4.45,
};

function parse(color: string): Rgba {
  if (color.startsWith('#')) {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
    return [r, g, b, 1];
  }
  return color.slice(color.indexOf('(') + 1, -1).split(',').map(Number) as Rgba;
}

function blend(top: Rgba, under: Rgba, alpha = top[3]): Rgba {
  const [r, g, b] = [0, 1, 2].map((i) => top[i] * alpha + under[i] * (1 - alpha));
  return [r, g, b, 1];
}

function luminance(color: Rgba): number {
  const [r, g, b] = color.slice(0, 3).map((channel) => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function ratio(colors: ThemeColors, { text, on, opacity = 1 }: Pair): number {
  const fills = on.map((token) => parse(colors[token]));
  let under = fills[0];
  let fill = fills[0];
  for (const next of fills.slice(1)) {
    under = fill;
    fill = blend(next, fill);
  }
  let fg = blend(parse(colors[text]), fill);
  if (opacity < 1) {
    fg = blend(fg, under, opacity);
    fill = blend(fill, under, opacity);
  }
  const [hi, lo] = [luminance(fg), luminance(fill)].sort((a, b) => b - a);
  return (hi + 0.05) / (lo + 0.05);
}

const keyOf = ({ text, on, opacity, large }: Pair) =>
  `${text} on ${on.join('+')}${opacity ? ` @${opacity}` : ''}${large ? ' large' : ''}`;
const minimum = (pair: Pair) => (pair.large ? 3 : 4.5);

describe('palettes', () => {
  it('have the same keys', () => {
    expect(Object.keys(DarkColors).sort()).toEqual(Object.keys(LightColors).sort());
  });

  it('keep 6-digit hex in dark wherever light has it, because callers append alpha', () => {
    for (const key of Object.keys(LightColors) as Token[]) {
      if (/^#[0-9A-F]{6}$/i.test(LightColors[key])) expect([key, DarkColors[key]]).toEqual([key, expect.stringMatching(/^#[0-9A-F]{6}$/i)]);
    }
  });

  it('layers dark surfaces from a background that is not black', () => {
    const light = (color: string) => luminance(parse(color));
    expect(DarkColors.background).not.toBe('#000000');
    expect(light(DarkColors.background)).toBeLessThan(0.05);
    expect(light(DarkColors.surface)).toBeGreaterThan(light(DarkColors.background));
    expect(light(DarkColors.surfaceElevated)).toBeGreaterThan(light(DarkColors.surface));
  });
});

describe('contrast', () => {
  it('passes every pair in dark', () => {
    const failures = PAIRS.filter((p) => ratio(DarkColors, p) < minimum(p)).map(
      (p) => `${keyOf(p)}: ${ratio(DarkColors, p).toFixed(2)}`
    );
    expect(failures).toEqual([]);
  });

  it('passes every pair in light except the pinned ones', () => {
    const failures = PAIRS.filter((p) => !(keyOf(p) in LIGHT_EXCEPTIONS) && ratio(LightColors, p) < minimum(p)).map(
      (p) => `${keyOf(p)}: ${ratio(LightColors, p).toFixed(2)}`
    );
    expect(failures).toEqual([]);
  });

  it.each([
    ['light', LightColors],
    ['dark', DarkColors],
  ])('ranks the %s text tones on surface', (_, colors) => {
    const tones: Token[] = ['textPrimary', 'textSecondary', 'textMuted', 'textDimmed'];
    const ratios = tones.map((text) => ratio(colors, { text, on: ['surface'] }));
    expect(ratios).toEqual([...ratios].sort((a, b) => b - a));
  });

  it('keeps dark captions well below normal text', () => {
    const onSurface = (text: Token) => ratio(DarkColors, { text, on: ['surface'] });
    expect(onSurface('textPrimary') / onSurface('textSecondary')).toBeGreaterThanOrEqual(1.5);
  });

  it('has no stale light exception', () => {
    const stale = Object.entries(LIGHT_EXCEPTIONS).filter(([key, pinned]) => {
      const pair = PAIRS.find((p) => keyOf(p) === key);
      if (!pair) return true;
      const actual = ratio(LightColors, pair);
      return Math.abs(actual - pinned) > 0.01 || actual >= minimum(pair);
    });
    expect(stale.map(([key]) => key)).toEqual([]);
  });
});
