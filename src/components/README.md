# src/components — Reusable UI Components

Components shared by screens. Some are presentational, while the sheets read and write through `src/db/database.ts`.

## UI kit

Exported from `index.ts`, together with `BioForceModal`.

- `Button`, `Card`, `Row`, `Pill`, `IconChip`, `ProgressBar`, `ScreenHeader`

## Sheets and features

- `BioForceModal`: searchable Bio Force exercise library.
- `QuickAddSheet`: quick add on Today.
- `DishesTab`, `DishSheet`, `DishPortionPrompt`: cooked dishes.
- `AddIngredientSheet`: adds an ingredient to a dish.
- `ProductForm`, `SavedProductList`, `BarcodeScanner`: stored and scanned products.
- `DayChips`: day picker.
- `dishInput.ts`, `productInput.ts`, `quickAddInput.ts`: input parsing and validation.

## States

- `LoadErrorView`: a failed load, full screen or banner.
- `AppErrorBoundary`, `RecoveryScreen`: a failed start or render.

## Guidelines

- Take colours from the theme (`src/theme/README.md`) and sizes from `src/theme/tokens.ts`.
