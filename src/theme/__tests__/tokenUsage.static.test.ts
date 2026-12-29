import * as fs from 'fs';
import * as path from 'path';

const ROOT = path.join(__dirname, '../../..');

const FILES = [
  'App.tsx',
  ...['src/screens', 'src/components', 'src/navigation'].flatMap((dir) =>
    (fs.readdirSync(path.join(ROOT, dir), { recursive: true }) as string[])
      .map((file) => `${dir}/${file.replace(/\\/g, '/')}`)
      .filter((file) => /\.tsx?$/.test(file) && !/__tests__|\.test\./.test(file))
  ),
];

const FORBIDDEN: [string, RegExp][] = [
  ['text in a base accent tone (use the Deep token)', /\bcolor: colors\.(sage|clay|sky|gold)\b/],
  ['rows dimmed with opacity (use textDimmed)', /rowConsumed|dayRowFuture/],
];

describe.each(FILES)('%s', (file) => {
  const source = fs.readFileSync(path.join(ROOT, file), 'utf8');

  it.each(FORBIDDEN)('has no %s', (_, pattern) => {
    expect(source.match(pattern)?.[0]).toBeUndefined();
  });
});
