import { expo } from '../../../app.json';
import { DarkColors } from '../tokens';

type Splash = { image: string; dark?: { image?: string; backgroundColor?: string } };

const plugins: unknown[] = expo.plugins;
const splash = plugins.find(
  (p): p is [string, Splash] => Array.isArray(p) && p[0] === 'expo-splash-screen',
)?.[1];

describe('native splash screen', () => {
  it('uses the dark background colour in dark mode', () => {
    expect(splash?.dark?.backgroundColor).toBe(DarkColors.background);
  });

  it('shows the same image in dark mode', () => {
    expect(splash?.image).toEqual(expect.any(String));
    expect(splash?.dark?.image).toBe(splash?.image);
  });
});
