import * as fs from 'fs';
import * as path from 'path';

const FILES = [
  'screens/MealPrepScreen.tsx',
  'screens/CookingTasksScreen.tsx',
  'screens/ShoppingListScreen.tsx',
  'screens/RecipesScreen.tsx',
  'screens/RecipeDetailScreen.tsx',
  'screens/RecipeEditorScreen.tsx',
  'screens/DiscoverScreen.tsx',
  'screens/DiscoverDetailScreen.tsx',
  'components/QuickAddSheet.tsx',
  'components/AddIngredientSheet.tsx',
  'components/BarcodeScanner.tsx',
  'components/DishPortionPrompt.tsx',
  'components/DishSheet.tsx',
  'components/DishesTab.tsx',
  'components/ProductForm.tsx',
  'components/SavedProductList.tsx',
];

const FORBIDDEN: [string, RegExp][] = [
  ['a static palette', /\b(Light|Dark)?Colors\b/],
  ['a colour literal', /#[0-9a-f]{3,8}\b|\b(rgba?|hsla?)\(/i],
  ['a named colour', /['"`](white|black|red|green|blue|gr[ae]y|orange|yellow|purple|pink|silver)['"`]/i],
  ['a light-only helper or scrim', /iconChipIconColor|backgroundColor:\s*colors\.textPrimary/],
];

describe.each(FILES)('%s takes its colours from the theme', (file) => {
  const source = fs.readFileSync(path.join(__dirname, '..', '..', file), 'utf8');

  it.each(FORBIDDEN)('has no %s', (_name, pattern) => {
    expect(source.split('\n').filter((line) => pattern.test(line))).toEqual([]);
  });
});
