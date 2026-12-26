# Sprint 9 report

Started 2026-12-26 from `main` `584f2c8`. Integration branch: `sprint/auto-fixes`. Two lanes ran in parallel worktrees: A food, B recipes.

## 1. Outcome

All 4 issues in scope landed on `sprint/auto-fixes`: #488, #489 and #490 (lane A), #491 (lane B). None parked. No round trips: every tester and security verdict was APPROVE in round 1. #490 went back to its developer once before testing, because my own accepted work order contained a bad choice (ruling R5, see §6), and once after approval for three extra tests. The integration branch is green: typecheck passes, 193 suites / 3286 tests on Windows (UTC). The GitHub `test` check on Linux: success on the final merge `94e55ee`. Nothing has run on a phone. Nothing is merged to `main` and no PR is open.

## 2. Merged

| Issue | Title | Branch | Commits | What the tests assert |
|---|---|---|---|---|
| #488 | Meal Prep logs "Text strings must be rendered within a \<Text\> component" | `sprint/lane-a-food` | `83b6317` test, `371f890` fix | `MealPrepScreen.bareText.test.tsx`: Weekly Plan, My Inventory, Dishes and the dish sheet render with data and no text or number outside a `<Text>`. Fails before the fix with `["0"]`. The cause: the checkbox of a planned, uneaten meal got `is_consumed` as the number 0 and rendered it. The test renderer does not log the error, so the test walks the rendered tree and also checks `console.error`. |
| #489 | Quick add: "From a dish" reads like one button, and the portion prompt can't switch to another dish | `sprint/lane-a-food` | `425b761` tests, `d4e7da0`, `3929979`, `6967b55` | `QuickAddSheet.dish.test.tsx`: rows with name, date and what's left for one and two dishes, "Change dish" back to the list without logging, a second pick starting empty and saving as itself, no change while a save is running. `DishSheet.drink.test.tsx`: the dish sheet's prompt keeps Cancel. 8 of 13 fail before the feature, 4 fail with the rows in place but no link. |
| #490 | feat: quick add by weight without scanning, and saved products in quick add | `sprint/lane-a-food` | `d420b5b` tests, `9119e12`, `cd1f086`, `1831717`, `eb24067`, `ec2beb3`, `9becb39` | `QuickAddSheet.byWeight.test.tsx` and `AddIngredientSheet.search.test.tsx`: a product without a barcode saved and logged (50 g gives 185 kcal), a second one inserted next to it, the name search, an ml product picked from the list, the typed entry unchanged, Cancel restoring what was underneath, the buttons' disabled states. 14 of the first 15 fail before the feature; the other is the scan reference case. |
| #491 | feat: URL import takes the recipe page's own nutrition values when it has them | `sprint/lane-b-recipes` | `40d11f0`, `8dd74cb` tests, `fbb5689`, `64c2021`, `eacd13b`, `604b26a`, `c7abe64` | 4 new suites, 81 tests: every value format in the decision, each missing field and each unreadable format falling back to the estimate, the editor keeping page values through edits, a save and a reopen, Recompute switching to the estimate, the note on the detail screen, the v44 upgrade, and backups with and without the column. 36 fail before the feature; the other 45 are fallback and absence cases. |

Lane cleanups: `626065b` (B, comments and one test title). Lane A needed none. Docs: `sprint/docs-9`, 4 commits, `CLAUDE.md` only.

## 3. Parked

None.

## 4. Found during sprint

Filed with the label `found-during-sprint`. None of them were worked. All three predate the sprint, except the last item of #495.

- **#493** Quick add: a product scanned while a dish portion is open stays hidden behind it.
- **#494** Quick add: "Cancel" on the amount card of a logged product, then "Update", drops the amount and the product link without saying so. This loses data, so look at it first.
- **#495** Sprint 9: small findings, 4 items:
  - `is_consumed` typed as `boolean` but returned as 0 or 1.
  - A late product load that could overwrite a very fast pick.
  - "Edit values" staying enabled during a barcode lookup.
  - The page note in two different text colours (from #491).

## 5. Integration branch state

- **Branch:** `sprint/auto-fixes`. The last commit that changes code is the lane A merge `c9e0033`. The docs merge `94e55ee` changes only `CLAUDE.md`. State and report commits follow it.
- **typecheck:** pass at `94e55ee` (exit 0).
- **tests:** 3286 passed / 3286, 193 suites at `94e55ee`. Baseline on `main` `584f2c8`: 3178 / 186. After lane B: 3259 / 190. After lane A: 3286 / 193.
- **How the gate ran:** the baseline ran as one `npm test -- --maxWorkers=2`. After that the suite ran as three parallel shards, each with `--maxWorkers=2`, next to typecheck. The totals matched the unsharded run on the same code. CI still runs the suite unsharded.
- **`src/db/schema.ts`:** 2 lines added against `main`, none removed: v44, `ALTER TABLE recipe_library ADD COLUMN macros_source TEXT;`.
- **GitHub CI `test` check:** success on `4d642a2` (lane B), `6d5bef4` (+ lane A, same code as the merge `c9e0033`) and `94e55ee` (+ docs).
- **Size:** 26 files changed, +1586 / −108 against `main` (state file and report excluded). 25 commits besides merges and state commits: 13 in lane A, 8 in lane B, 4 docs.
- **Changed outside `src/`:** `CLAUDE.md` only. No dependency, config, mock or workflow change, so `build-check.yml` will not run on the PR. Nothing native changed.
- **Left on disk:** the lane worktrees `C:/git/ht-lanes/lane-a`, `lane-b` and `lane-c` (now on `sprint/docs-9`), and the work orders and rulings in `C:/git/ht-lanes/wo9/`. All lane branches are pushed.

**Opening the PR.** This uses the GitHub MCP, as the sprint protocol requires. Do this only after §7 is fully ticked. Call `mcp__github__create_pull_request` with:

```
owner: NevinJulian
repo:  healthtracker
base:  main
head:  sprint/auto-fixes
title: Sprint 9: quick add by weight, dish rows, page nutrition on import, Meal Prep text error
body: |
  Sprint 9. See SPRINT_REPORT.md on the branch for per-issue tests and the review list.
  Merge with a regular merge commit, never squash.

  Closes #488
  Closes #489
  Closes #490
  Closes #491
```

## 6. What I would not merge without reading

1. **#491, the number reader in `src/api/recipeHtml.ts` and `handleSave` in `RecipeEditorScreen.tsx`.**
   - **The reader is strict, and this may disappoint.** It takes a number with one unit and nothing else. "9 grams fat", "610 kcal (2552 kJ)", "ca. 500 kcal", "2 552 kJ" and "1,234 kcal" all count as unreadable, and one unreadable value sends the whole import back to the estimate. That follows the decision's wording. But "9 grams fat" is a style real pages use, so some pages with good data will still show the estimate. Nobody has seen the raw data of the page from the sprint 8 phone check.
   - **Recompute offline.** Tapping "Recompute" without a connection replaces the page's values with a partial or zero estimate, and Save stores it. Only leaving without saving brings the page's values back.
   - **Page values survive any ingredient edit,** as decided. Halve the ingredients and the old values stay, labelled "From the recipe page", until Recompute is tapped.
   - Most of the `handleSave` diff is indentation. Read it with `git diff -w`.
2. **#490, the state handling in `QuickAddSheet.tsx`.** The sheet now switches between typed fields, form, amount card, saved list and dish prompt, held in separate state variables. #493, #494 and two items in #495 all come from that structure. The new paths are tested, but the next feature there should tidy it first.
   - **R5.** My accepted work order had "Cancel" under the saved list clear the product. While editing a logged product, that would have dropped its amount on Update. I reversed it before testing. #494 is the same effect on the older amount card, still there.
   - **"By weight" always creates a new product.** Entering "Test oats" twice gives two products, and products can't be deleted in the app. The decision allows both side by side.
   - **The dish sheet changed too.** Its "Saved products" step also has the search field now, because the decision calls it the same list.
   - Of the tester's 22 mutations, 9 survived. The two that mattered have tests now. The rest are other ways of closing the saved list, and trimming the search text.
3. **#489, `DishPortionPrompt.tsx`.** It is shared with the dish sheet. The tester compared the rendered output there with the old version and found it identical. How a long dish name wraps next to "Change dish" was only read from the styles.

#488 is one line and needs only a normal read.

**Choices the decisions left open:** a dish without a cooked weight reads "set cooked weight" in the row. The dish row leaves out kcal. The search label is "Search saved products", and the empty texts are "No saved products yet." and "No product matches.". With page values, the editor heading drops "(ESTIMATED)".

## 7. Before the PR

**Setup.** On the PC, in PowerShell:

```powershell
cd C:\git\healthtracker
git fetch
git checkout sprint/auto-fixes
git pull
npx expo start -c
```

No dependency changed since `main`. On the phone, open Expo Go and scan the QR code. The first start runs migration v44 on the Expo Go copy of the database. It only adds one column.

- [ ] **Startup (migration v44):** the app opens and reaches Today without a red screen. Close it fully and open it again from Expo Go: it reaches Today again.
- [ ] **#488:**
  1. Open Meal Prep. On Weekly Plan, have at least one planned meal that is not ticked. If there is none, tap Assign on an empty slot and pick a recipe. This is the case that caused the error.
  2. No error shows at the bottom of the screen.
  3. Tick the meal and untick it again.
  4. Switch to My Inventory, then to Dishes. Open a dish and close it again.
  5. No error appeared at any point.
- [ ] **#489:**
  1. Meal Prep, Dishes tab: make sure two dishes are open, each with an ingredient and a cooked weight. To create a test dish, tap "+ New dish", tap "Add ingredient" and add one, enter a cooked weight and tap "Save weight", then Close.
  2. On Today, tap "+ Quick add". Under "From a dish" both dishes are listed with name, date and what's left.
  3. Tap one: the prompt shows its name and "Change dish".
  4. Tap "Change dish": the list is back.
  5. Tap the other dish: its name shows. Close the sheet.
  6. Open the test dish from the Dishes tab and tap "Log a portion": the prompt still has Cancel.
  7. Tap Cancel, then "Mark as done" on the test dish.
- [ ] **#490:**
  1. On Today, tap "+ Quick add", then "By weight". The three buttons fit on the screen.
  2. Enter name "Test oats", unit g, 370 kcal, 13 protein, 59 carbs, 7 fat, no pack size. Tap "Save product".
  3. Enter 50 and tap Save: Today shows Test oats with 50 g and 185 kcal.
  4. Tap "+ Quick add", then "Saved products". Search "oats" and pick Test oats.
  5. Enter 30 and tap Save: 111 kcal.
  6. Delete both entries. Test oats itself stays under "Saved products", since products can't be deleted in the app.
- [ ] **#491:**
  1. In Recipes, tap "Import from URL" and import the recipe from the sprint 8 phone check again.
  2. If its page has readable nutrition data, the editor shows 610 kcal, 34 g protein, 31 g fat and 47 g carbs per serving, with "From the recipe page".
  3. Save: the recipe detail shows the same values and the note.
  4. Open the editor and tap "Recompute": the estimate replaces them and the note is gone.
  5. Save, then delete the recipe.
  If step 2 shows the estimate instead, either the page has no nutrition data, which is the fallback working, or it writes the values in a format the reader refuses (§6, item 1). In that case note the page address, so the format can be looked up.
- [ ] **Cold review:** a fresh Claude Code session with none of this sprint's context runs `/code-review` on `main...sprint/auto-fixes`.
- [ ] **Cold review fixes**, if any, before the PR.
