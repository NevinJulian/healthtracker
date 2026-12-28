# src/theme — Centralized Design System

This folder guarantees aesthetic uniformity across all screens and components within HealthTracker.

## `tokens.ts`

The definitive source of truth for styles. Always use properties defined here over ad-hoc numeric offsets or hex color codes:

- **Colors**: Standardized palette (`Colors.background`, `Colors.surface`, `Colors.accent`).
- **Typography**: Shared text sizes and font weights.
- **Spacing**: Predictable layout increments (e.g. `Spacing.sm` or `Spacing.xl`).
- **Radius**: Shared corner radii (e.g. `Radius.md` or `Radius.full`).

## Usage
Instead of:
`marginLeft: 10, color: '#333'`

Do:
`marginLeft: Spacing.sm, color: Colors.textPrimary`

## Light and dark

`Colors` is the light palette and does not change at runtime. Screens and components that follow
the theme take colours from `useTheme().colors`, or build their sheet with
`makeStyles((colors) => ({ ... }))` and call the returned hook. New palette entries need a value in
both `LightColors` and `DarkColors`, and their pairs in `__tests__/contrast.test.ts`.
