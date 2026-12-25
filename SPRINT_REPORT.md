# Sprint 8 report

Started 2026-12-20 18:41 UTC from `main` `85ae9f1`. Integration branch: `sprint/auto-fixes`. Four lanes ran in parallel worktrees: A inventory, B drinks, C weekly review, D recipes.

## 1. Outcome

All 7 issues in scope landed on `sprint/auto-fixes`: #476 and #478 (lane A), #482 and #480 (lane B), #473 (lane C), #477 and #479 (lane D). None parked. No round trips: every tester and security verdict was APPROVE in round 1. Two hand-offs went back to their developer before any testing, which does not count as a round trip: #478 to restore LF line endings in one test file, and #480 for one red existing test (rulings R6 and R7, see §6). The integration branch is green: typecheck passes, 186 suites / 3164 tests on Windows (UTC), and the GitHub `test` check passed on Linux after every lane merge. One fix is not proven by any test: the symptom reported in #482 (the dish missing from the Dishes tab) never reproduced in jest. The analyst reproduced only a dropped Close, and that is fixed. The device check decides whether the symptom is gone. Nothing is merged to `main` and no PR is open.

## 2. Merged

| Issue | Title | Branch | Commits | What the tests assert |
|---|---|---|---|---|
| #476 | Finishing a cooking task writes no cook_log row | `sprint/lane-a-inventory` | `1f85585` test, `2a564d9` fix | `finishCookingCookLog.test.ts`: finishing a task writes one `cook_log` row with the recipe, the portions and today's date, inside the same transaction. A failure later in the transaction leaves no row. 2 of 3 fail before the fix; the third guards the rollback and fails if the insert is moved outside the transaction. |
| #478 | Cooking a recipe again merges into the old batch and makes leftovers look fresh | `sprint/lane-a-inventory` | `c1ac936` tests, `047609e`, `7afc84b`, `adf5386`, `e23103a`, `1c258b8`, `c3d614d` | `mealInventoryBatches.test.ts` plus changed cases: both cook paths insert a new batch dated today. Eating debits the oldest batch, unticking credits that same batch, My Inventory lists newest first, the inventory snapshot sums per recipe, and the Assign picker lists a recipe once with the summed portions. 7 tests in 4 suites fail before the fix. Not proven by any test: the `id ASC` tiebreak between two batches from the same day. |
| #482 | Dish sheet: after a rename and Close with the keyboard open, the dish is missing from the Dishes tab | `sprint/lane-b-drinks` | `9be9c0d` test, `9e1ba7a` fix | `DishSheet.rename.test.tsx`: a Close pressed while a rename save is still running waits for it, closes the sheet, and leaves exactly one write with the new name. Fails before the fix. The missing-dish symptom itself is not covered. |
| #480 | feat: scanned drinks in ml | `sprint/lane-b-drinks` | 13 commits, `a1ae07b` … `2b8dd61` | 7 new suites, 68 tests. v43 SQL, and an upgrade from v42 keeps rows as g / NULL. Pack sizes: 500 ml, 50 cl, 0,5 l, 0.33 l = 330 ml, 1 kg = 1000 g, a multipack is ml without a size, limits. An Open Food Facts ml product is saved as ml. Writers refuse unknown units. A pre-v43 backup restores. Quick add asks "How much did you drink? (ml)" with "Whole pack (500 ml)" and saves ml, and Today reads "500 ml · …". The product form's g / ml switch keeps the values. An old entry keeps its own unit after its product is switched. Dish ingredients can be ml. 53 of 68 fail before the feature; the other 15 guard the unchanged g behaviour. |
| #473 | Weekly review ignores a gym check on a rest day | `sprint/lane-c-review` | `4928945`, `bc079e6` tests, `8e373ad` fix | `weeklyReviewHelpers` tests: a gym check on a rest day counts in "Gym sessions N of M", where M is the number of days with a `daily_log` row. Attendance mode is unchanged. 9 fail before the fix: 4 new tests and 5 existing assertions changed as the decision says. |
| #477 | Recipe library doesn't refresh after a recipe is created, imported or deleted | `sprint/lane-d-recipes` | `0fd3f81`, `51649b7` tests, `187f84c` fix | `RecipesScreen.load.test.tsx`: the list reloads on every focus, so a created, imported or deleted recipe shows up on return. A failed first load shows the full-screen error with Retry, and a failed refresh shows a banner over the last list. 5 of 6 fail before the fix. |
| #479 | URL import drops the quantity of lines like "2 tbsp olive oil, plus more for serving" | `sprint/lane-d-recipes` | `edd8012` test, `7a0eb8c` fix | Parser rows: "2 tbsp olive oil, plus more for serving" keeps 2 tbsp, "Salt, to taste" stays name-only, and "1,5 Schuss Rum" stays name-only. 1 fails before the fix, and a plain comma split fails 2 rows. The tester ran 35 real lines through the old and new parser: 15 changed, every new amount correct. |

Lane cleanups: `c989e86` (A, comments only), `5d1d4cb` (D, JSX whitespace), `8a70a84` (B, one test title). Lane C needed none. Docs: `sprint/docs-8`, 6 commits, `CLAUDE.md` only. I checked each edited passage against the code before merging it.

## 3. Parked

None. The closest call is #482: merged with its regression test green, but the reported symptom is unproven (§6, item 3).

## 4. Found during sprint

Filed with the label `found-during-sprint`. None of them were worked.

- **#485** Meal Prep: portion counts and the day kcal pills are hidden from screen readers. `Pill` hides itself without an `accessibilityLabel`, and Meal Prep passes none. Already the case before the sprint. Found by the #478 tester.
- **#486** Sprint 8: small findings, 11 items:
  - Retry on the Recipes error briefly shows an empty list.
  - Stale names in the weekly review helper.
  - The empty-stock notification check cannot be unit tested.
  - The same-day debit tiebreak is untested.
  - Two narrow DishSheet Close timings.
  - Restore takes any unit text from a hand-edited backup.
  - Missing words in `UNSURE_WORDS`.
  - An unused product form label.
  - DB error text says grams for ml.
  - A pack size with text after the unit ("500 ml ℮") gives a g product.

## 5. Integration branch state

- **Branch:** `sprint/auto-fixes`. The last commit that changes code is the lane B merge `bd6563e`. The docs merge `6d55220` changes only `CLAUDE.md`. State and report commits follow it.
- **typecheck:** pass at `6d55220` (exit 0).
- **tests:** 3164 passed / 3164, 186 suites at `6d55220`, with `--maxWorkers=2`, exit 0. Baseline on `main` `85ae9f1`: 3076 / 175. After lane C: 3080 / 175. After lane D: 3096 / 176. After lane A: 3108 / 178. After lane B: 3164 / 186. Each step is exactly the previous total plus the lane's own suites and tests.
- **`src/db/schema.ts`:** 5 lines added against `main`, none removed: v43, three `ALTER TABLE … ADD COLUMN unit`.
- **GitHub CI `test` check:** success on `d0be681` (lane C), `7b3d6e5` (+ lane D), `586013e` (+ lane A), `e7b05e2` (+ lane B) and `21088cf` (+ docs).
- **Size:** 40 files changed, +1804 / −244 against `main` (state file and report excluded). 41 commits besides merges and state commits: 10 in lane A, 16 in lane B, 3 in lane C, 6 in lane D, 6 docs.
- **Changed outside `src/`:** `CLAUDE.md` only. No change to `package.json`, `package-lock.json`, `app.json`, `eas.json`, `babel.config.js`, `jest.config.js`, `__mocks__/` or the workflows, so `build-check.yml` will not run on the PR. Nothing native changed.
- **Note on timezones:** `npm test` is `cross-env TZ=UTC jest`, so every gate run was UTC, on Windows. The #476 tester also ran under Pacific/Kiritimati. CI runs Linux.
- **Left on disk:** the lane worktrees `C:/git/ht-lanes/lane-a`, `lane-b`, `lane-c` (now on `sprint/docs-8`) and `lane-d`, and the work orders and rulings in `C:/git/ht-lanes/wo8/`. All lane branches and `sprint/docs-8` are pushed.

**Opening the PR.** This uses the GitHub MCP, as the sprint protocol requires. The `gh` CLI is not used. Do this only after §7 is fully ticked. Call `mcp__github__create_pull_request` with:

```
owner: NevinJulian
repo:  healthtracker
base:  main
head:  sprint/auto-fixes
title: Sprint 8: one batch per cook, drinks in ml, weekly review, recipe list and import fixes
body: |
  Autonomous sprint 8. See SPRINT_REPORT.md on the branch for per-issue tests, round trips and the review list.
  Merge with a regular merge commit, never squash.

  Closes #476
  Closes #478
  Closes #482
  Closes #480
  Closes #473
  Closes #477
  Closes #479
```

## 6. What I would not merge without reading

1. **#480, the food functions in `src/db/database.ts` and `QuickAddSheet.tsx`.** The largest change: 24 files, +974 / −57.
   - **Two spellings of grams in `food_log`.** New g entries store a NULL unit, ml entries store `'ml'`, and the writers also accept `'g'`. That is my ruling R2a. It keeps the existing exact-object assertions unchanged and matches the decision that NULL means g. Every current reader treats NULL and `'g'` alike (`unit ?? 'g'`, `unit === 'ml'`), and the tester checked that. A future reader that tests `unit === 'g'` would be wrong.
   - **Column names.** `grams` and `package_g` now hold ml for a drink. The decision kept the names.
   - **Unit detection is strict.** A product is ml only when its Open Food Facts quantity ends in a digit and ml, cl or l. "500 ml ℮" or "1 l PET" gives a g product with no pack size. That follows the work order, but the first drink in the device check may hit it. The fix on the phone is the product form's ml switch. Filed in #486.
   - **Existing tests edited beyond the plain 42 → 43 bumps.** R6: one expected Open Food Facts draft for a "250 ml" product now carries `unit: 'ml'`. R7: the old `parsePackageG` function and its tests are removed, and their 15 inputs moved to `parsePackSize` rows with the new answers. '1 kg' is now 1000 g and '1 l' 1000 ml, where both used to be rejected. Read the diff of `src/api/__tests__/barcodeLookup.test.ts`.
   - **The R6 edit was first blocked.** When the developer first tried it, the auto-mode check blocked it, since the work order did not yet allow that edit. The developer stopped and reported. After I wrote rulings R6 and R7 into the rulings file, the same developer retried once and it went through. I made no edit myself and routed none around the check. Read that edit knowing it was once refused.
2. **#478, `_toggleMealConsumedImpl` and both cook paths.** My Inventory now means one card per cook, not one per recipe. That is a visible change.
   - Batches merged before this sprint stay merged. The decision allows no migration to split them.
   - The existing invariant test's merge prediction was changed, as the decision allows.
   - The `id ASC` tiebreak for same-day batches is untested (#486).
   - I dropped the two-batch notification tests, because `checkAndNotifyEmptyInventory` loads the database through a dynamic import that jest cannot run.
   - The developer committed `toggleMealConsumedInventory.test.ts` with CRLF line endings, a 1026-line diff. `c3d614d` restored LF. The net diff against `main` is now +23 / −3. Check that `git diff --stat main...sprint/auto-fixes` shows no whole-file rewrite there.
3. **#482, `close()` in `DishSheet.tsx`.** The fix is real, but it fixes the bug the analyst could reproduce, a dropped Close, which is not necessarily the one reported. If step 5 of the device check still shows no dish, #482 is not fixed. Then the next suspect is `MealPrepScreen.loadData`. Also, Close now reads the stored dish first: if that read fails, Close shows an alert and keeps the sheet open.
4. **#473, the review text.** In a previous week with only rest-day rows, the review now shows "Previous: 0 of N" with a change on Gym sessions and Walks, where it used to show a dash. This is consistent with the decision, but it looks different.

#477 and #479 are small, well tested and need only a normal read.

## 7. Before the PR

**Setup.** On the PC: `git fetch`, `git checkout sprint/auto-fixes`, then `npx expo start -c`. No dependency changed since `main`, so no install is needed if the app already runs from `main`. On the phone, open Expo Go (SDK 58) and scan the QR code. Use test entries you can delete afterwards. The first start runs migration v43 on the Expo Go copy of the database. It only adds three columns.

- [ ] **Startup (migration v43):** the app opens and reaches Today without a red screen. Close it fully and open it again from Expo Go: it reaches Today again.
- [ ] **#476:**
  1. Open any recipe and add it to the shopping list.
  2. Open the drawer and choose Cooking Tasks. Find that recipe's task and finish it.
  3. Open Analytics. "Most cooked recipes" must list the recipe with one more cook than before (the first cook shows as 1).
  4. Open Meal Prep and tap "Log Cooked Meal". The recipe must appear under "Often cooked".
- [ ] **#478:**
  1. Meal Prep > My Inventory: note a recipe that has portions and a batch cooked before today. If none does, use a recipe you can log twice and accept that both cards show today's date.
  2. Tap "+ Log Cooked Meal", pick the same recipe and save. There are now two cards for it, the older with its old date.
  3. Weekly Plan > an empty slot > Assign: the recipe appears once, and its pill shows the total of both cards.
  4. Assign it, go to Today and tick that meal. In My Inventory the older card is down by one and the newer one is unchanged.
  5. Untick it on Today: the older card is back up by one.
  6. Analytics > cook card: the recipe is counted once, with the total portions.
- [ ] **#482:**
  1. Meal Prep, open the Dishes tab. If no dish exists, tap "+ New dish", set Cooked weight 500, tap "Save weight", then Close.
  2. Tap the dish to open it.
  3. Tap the Name field and change it to "Chili". Keep the keyboard open.
  4. Tap Close while the keyboard is still showing. Press it once more only if the sheet is still open, and note that you had to.
  5. The sheet closes and the Dishes tab shows "Chili".
  6. Tap "Chili". The name field says Chili and the weight field says 500. At no point does it show "Dish" with an empty weight.
  7. Tap Close. The Dishes tab still shows "Chili".
  If the dish is missing from the tab in step 5, #482 is not fixed.
- [ ] **#480:**
  1. Today, tap "+ Quick add", then "Scan a product". Scan a drink you have never scanned before.
  2. The amount field reads "How much did you drink? (ml)" and there is a button "Whole pack (N ml)". If it asks in g instead, look at the drink's quantity on the form: text after the unit (such as "℮") makes it a g product (§6, item 1). Note it and continue from step 4 with this drink.
  3. Tap the whole pack button, then Save. Today lists the entry as "N ml · N kcal · N g protein".
  4. Scan the beer you scanned during sprint 7 (it is remembered in g). Tap "Edit values", choose "ml" and tap Save product. Scan it again: it now asks for ml. Save an entry: Today shows it in ml.
  5. Meal Prep, Dishes tab, open a dish, tap "Add ingredient" and pick the beer or another drink: its row shows ml.
  6. Delete all test entries and the test dish.
- [ ] **#473:**
  1. Open the drawer, then Gym calendar.
  2. Find a past day from the last 7 days that is a rest day in your template. Tap it so it is marked.
  3. Open Weekly review. "Gym sessions" must be one higher than before step 2.
  4. Back in Gym calendar, tap the same day again to clear it. "Gym sessions" in Weekly review returns to the original number.
- [ ] **#477:**
  1. Open the drawer, then Recipes. Note the count under "Recipe Library".
  2. Tap the + button. Create a recipe titled "Test refresh" with one ingredient that has a quantity, and save.
  3. Back in the list, "Test refresh" is there without switching category, and the count is one higher.
  4. Tap "Test refresh", delete it and confirm.
  5. Back in the list, it is gone and the count is back.
  6. Tap a category chip and then "All": the list still loads.
- [ ] **#479:**
  1. Drawer, Recipes, "Import from URL".
  2. Enter an allrecipes.com recipe URL with an ingredient line ending in ", plus more for serving", for example a pasta or salad recipe with olive oil. Import.
  3. In the editor, find that ingredient. It shows its amount and unit (for example 2 tbsp olive oil), not an empty amount.
  4. Lines like "Salt, to taste" in the same recipe still come in without an amount.
  5. Save the recipe. The ingredient keeps its amount in Recipe detail.
- [ ] **Cold review:** a fresh Claude Code session with none of this sprint's context runs `/code-review` on `main...sprint/auto-fixes`.
- [ ] **Cold review fixes**, if any, before the PR.
