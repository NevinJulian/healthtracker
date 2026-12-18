import * as fs from 'fs';
import * as path from 'path';

const source = fs.readFileSync(path.join(__dirname, '..', 'RecipesScreen.tsx'), 'utf8');

const DIALOG_STYLES = [
  'dialogRoot',
  'dialogScrim',
  'dialog',
  'dialogTitle',
  'dialogInput',
  'dialogError',
  'dialogActions',
  'dialogButton',
];

function styleBlock(name: string): string {
  const match = new RegExp(`\\n  ${name}: \\{([\\s\\S]*?)\\n  \\},`).exec(source);
  if (!match) throw new Error(`RecipesScreen has no style ${name}`);
  return match[1];
}

describe('RecipesScreen import dialog styles', () => {
  it.each(DIALOG_STYLES)('%s takes opacity, letter spacing and colours from the theme tokens', (name) => {
    const block = styleBlock(name);
    expect(block).not.toMatch(/\b(?:opacity|letterSpacing):\s*-?[\d.]/);
    expect(block).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(/i);
  });
});
