import * as fs from 'fs';
import * as path from 'path';

// These files take every colour from the theme, so none may name one itself.
const FILES = [
  'components/Button.tsx',
  'components/Card.tsx',
  'components/DayChips.tsx',
  'components/IconChip.tsx',
  'components/LoadErrorView.tsx',
  'components/Pill.tsx',
  'components/ProgressBar.tsx',
  'components/RecoveryScreen.tsx',
  'components/Row.tsx',
  'components/ScreenHeader.tsx',
  'screens/SettingsScreen.tsx',
];

const FORBIDDEN: [string, RegExp][] = [
  ['a static palette import', /import\s*\{[^}]*\b(Colors|LightColors|DarkColors)\b[^}]*\}\s*from\s*['"][^'"]*theme[^'"]*['"]/],
  ['namespace or require access to the tokens', /(\*\s*as\s+\w+\s+from|require\()\s*\(?['"][^'"]*theme\/tokens/],
  ['a hex colour', /['"`]#[0-9a-fA-F]{3,8}['"`]/],
  ['an rgb or hsl colour', /\b(rgb|hsl)a?\(/i],
  ['a named colour', /['"](white|black|red|green|blue|gr[ae]y|yellow|orange|purple|pink|silver)['"]/i],
];

describe.each(FILES)('%s', (file) => {
  const source = fs.readFileSync(path.join(__dirname, '../..', file), 'utf8');

  it.each(FORBIDDEN)('has no %s', (_, pattern) => {
    expect(source.match(pattern)?.[0]).toBeUndefined();
  });
});
