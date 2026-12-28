import { readFileSync } from 'fs';
import { join } from 'path';

const FILES = [
  'components/BioForceModal.tsx',
  'screens/DashboardScreen.tsx',
  'screens/AnalyticsDashboardScreen.tsx',
  'screens/OverviewScreen.tsx',
  'screens/TemplateEditorScreen.tsx',
  'screens/WeeklyReviewScreen.tsx',
  'screens/GymCalendarScreen.tsx',
  'screens/OnboardingScreen.tsx',
];

const FORBIDDEN = [
  /import\s*(type\s*)?\{[^}]*\b(Colors|LightColors|DarkColors)\b[^}]*\}\s*from\s*['"][^'"]*theme/,
  /import\s+\*\s+as\s+\w+\s+from\s+['"][^'"]*theme/,
  /['"`]#[0-9a-fA-F]{3,8}['"`]/,
  /\b(rgba?|hsla?)\(/,
  /['"`](white|black|red|green|blue|gray|grey|yellow|orange|purple|pink|brown|silver)['"`]/,
];

describe('training screens take every colour from the theme', () => {
  it.each(FILES)('%s', (file) => {
    const source = readFileSync(join(__dirname, '../..', file), 'utf8');
    expect(FORBIDDEN.filter((pattern) => pattern.test(source))).toEqual([]);
  });
});
