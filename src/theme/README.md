# src/theme — Centralized Design System

This folder guarantees aesthetic uniformity across all screens and components within HealthTracker.

## `tokens.ts`

The definitive source of values. Use these over ad-hoc numbers or colour literals:

- **LightColors / DarkColors**: the two palettes, with identical keys. `Colors` is an alias of `LightColors` and never changes at runtime.
- **Typography**: font families, sizes and weights.
- **Spacing**: layout increments (`Spacing.sm`, `Spacing.xl`).
- **Radius**: corner radii (`Radius.md`, `Radius.full`).

## `ThemeProvider.tsx`

The app follows the system's light or dark setting unless the user picks one in Settings, Appearance, which also sets the scheme of native dialogs.

- `useTheme()` gives `colors`, `scheme`, `preference` and `setPreference`.
- `makeStyles((colors) => ({ ... }))` returns a hook; call it in every component that uses the sheet.
- `useReloadThemePreference()` re-reads the stored choice after the database is opened or restored.

## Usage

Instead of `marginLeft: 10, color: '#333'`:

```tsx
const useStyles = makeStyles((colors) => ({
  label: { marginLeft: Spacing.sm, color: colors.textPrimary },
}));
```

App code (`App.tsx`, `src/screens`, `src/components`, `src/navigation`) must not import a palette or
write a colour literal; `__tests__/sharedColors.static.test.ts` fails if it does. A new palette entry
needs a value in both palettes and its pairs in `__tests__/contrast.test.ts`.

To render a test in dark, wrap it in `ThemeProvider` and call
`jest.mocked(useColorScheme).mockReturnValue('dark')`.
