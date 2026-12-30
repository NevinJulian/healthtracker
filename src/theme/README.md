# src/theme — Centralized Design System

This folder guarantees aesthetic uniformity across all screens and components within HealthTracker.

## `tokens.ts`

The definitive source of values. Use these over ad-hoc numbers or colour literals:

- **LightColors / DarkColors**: the two palettes, with identical keys. `Colors` is an alias of `LightColors` and never changes at runtime. Text on a filled button or chip goes on `sageFill` and is `textOnSage` or `surface`, and dimmed rows use `textDimmed`.
- **Typography**: font families, sizes (down to `micro`), weights and letter spacing (`tight`, `caps`).
- **Spacing**: layout increments (`Spacing.sm`, `Spacing.xl`).
- **Radius**: corner radii (`Radius.md`, `Radius.button`, `Radius.full`).
- **MinTouchHeight**: the minimum height of a button.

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
write a colour literal; `__tests__/sharedColors.static.test.ts` fails if it does, and
`__tests__/tokenUsage.static.test.ts` fails on text in `sage`, `clay`, `sky` or `gold` instead of the
deep tone. A new palette entry
needs a value in both palettes and its pairs in `__tests__/contrast.test.ts`.

To render a test in dark, wrap it in `ThemeProvider` and call
`jest.mocked(useColorScheme).mockReturnValue('dark')`.
