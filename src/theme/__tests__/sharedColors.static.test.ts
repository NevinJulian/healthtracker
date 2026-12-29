import * as fs from 'fs';
import * as path from 'path';

const ROOT = path.join(__dirname, '../../..');

// Every app source file takes its colours from the theme, new ones included.
const FILES = [
  'App.tsx',
  ...['src/screens', 'src/components', 'src/navigation'].flatMap((dir) =>
    (fs.readdirSync(path.join(ROOT, dir), { recursive: true }) as string[])
      .map((file) => `${dir}/${file.replace(/\\/g, '/')}`)
      .filter((file) => /\.tsx?$/.test(file) && !/__tests__|\.test\./.test(file))
  ),
];

const FORBIDDEN: [string, RegExp][] = [
  ['a static palette import', /(import|export)\s*(type\s*)?\{[^}]*\b(Colors|LightColors|DarkColors)\b[^}]*\}\s*from\s*['"][^'"]*theme[^'"]*['"]/],
  ['namespace or require access to the tokens', /(\*\s*as\s+\w+\s+from|require\()\s*\(?['"][^'"]*theme\/tokens/],
  ['a hex colour', /['"`]#[0-9a-fA-F]{3,8}['"`]/],
  ['an rgb or hsl colour', /\b(rgb|hsl)a?\(/i],
  ['a named colour', /['"](white|black|red|green|blue|gr[ae]y|yellow|orange|purple|pink|silver)['"]/i],
];

it('finds the app sources', () => {
  expect(FILES).toEqual(
    expect.arrayContaining(['src/screens/DashboardScreen.tsx', 'src/components/Card.tsx', 'src/navigation/AppNavigator.tsx'])
  );
});

describe.each(FILES)('%s', (file) => {
  const source = fs.readFileSync(path.join(ROOT, file), 'utf8');

  it.each(FORBIDDEN)('has no %s', (_, pattern) => {
    expect(source.match(pattern)?.[0]).toBeUndefined();
  });
});
