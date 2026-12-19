# Sprint report: `sprint/auto-fixes` (sprint 7)

Autonomous sprint, started 2026-12-18 at about 17:20 UTC from `main` `fcc2ec2` (Expo SDK 58), finished at about 18:35 UTC in one session. Frozen scope: the 4 open issues in `.claude/SPRINT.md` §3, in two lanes (A gym, B kitchen). The orchestrator only dispatched work, judged it, merged lanes and recorded state. Developer agents wrote every line of code, and tester agents checked every change adversarially. Security agents reviewed every change that reached `src/db`, the backup and restore path, `src/api` or external input. The one skip is recorded in §2.

The state file found at start was sprint 6's (finished, older than 24 hours), so sprint 7 started fresh. The old `sprint/auto-fixes` was already fully merged into `main`, so it was fast-forwarded to `main` instead of recreated. No force push, no branch deletion.

**Nothing has been merged to `main`, and no PR has been opened.** The cold review and the device checks in §7 come first, and both are yours.

---

## 1. Outcome

All 4 issues landed on `sprint/auto-fixes`, and both lanes are merged. **Nothing was parked.** No abort condition was hit. The integration branch is green: typecheck clean, 3064 tests in 175 suites (baseline on `main` 2796 / 157), and the GitHub `test` check is green after both lane merges.

- **#469** (gym tracking setting) went back once. Tester and security approved round 1, but the tester found that Analytics in attendance mode first rendered Strength progression and an empty Lifting card, then hid them. That breaks decision 2 on a daily path, so I sent it back. Round 2 reads the mode first and shows the two cards only when it is `'full'`.
- **#471** (cooked dishes) went back once. Tester and security approved round 1. The tester's side note showed that a portion of a dish marked done could never be edited again ("Dish is done", then a generic "Could not save" on every retry). That contradicts decision 7, so I sent it back (R9). In the same round I added a confirm to "Mark as done" (R10, my pick, see §6).
- **#470** (gym calendar) and **#349** (barcode scanning) passed the tester on the first round.

Two migrations were added: v41 (`food_product`, `food_log.grams`, `food_log.product_id`) and v42 (`cooked_dish`, `cooked_dish_item`, `food_log.cooked_dish_id`). `src/db/schema.ts` differs from `main` by 39 added lines and no removed lines. No existing migration was touched.

**Read before merging:**

- **#349 adds a native dependency** (`expo-camera`, with `barcode-detector` and `zxing-wasm` in the lock) and an `app.json` plugin. Jest and the JS-only CI can't see a native crash. `build-check.yml` will run on the PR because `package.json`, `package-lock.json` and `app.json` changed. Do the Expo Go check in §7 first.
- **Restore now empties three more tables** when a backup has no key for them (§6 item 2).
- **Several rulings of mine** filled gaps the decisions left (§6). They are the orchestrator's picks, not the owner's.

3 issues were filed during the sprint (§4), one of them the small-findings list #474. None was worked.

---

## 2. Merged

Lane merges into `sprint/auto-fixes` (regular merge commits): A `7a693b3`, B `6ab71ba`, then the docs branch `0f2031f`. None had a conflict.

| Issue | Title (short) | Lane branch | Commits | What the tests assert |
|---|---|---|---|---|
| #469 | Gym tracking: full or attendance only | `sprint/lane-a-gym` | `c39515d` (skeleton) `805f7e2` (mock additions) · `8b699d8` … `1ec7337` (tests, 6) · `886281e` … `7b9fd70` (feature, 6) · round 2 `d479422` (test) `27917ee` (fix) | The getter defaults to full, reads anything but an exact `'attendance'` as full and never throws. The setter throws `RangeError` on other values. The mode survives a backup round trip, and switching to attendance and back leaves `workout_set_log` and `weekly_template` identical. Today in attendance shows only "Went to the gym", and its tick writes `hammer_completed`. Analytics hides Strength progression and Lifting (also on the first mount, round 2). Weekly review shows "Gym days N" with its change and no Lifting or New bests. A rest-day tick counts. Full mode is unchanged on all three screens. A refocus switches the mode without a remount. Settings shows the stored choice, persists a press and reverts with an Alert when the write fails. 19 tests fail before the feature code, and round 2's first-mount test fails at `7b9fd70`. Security: approved. |
| #470 | Gym calendar | `sprint/lane-a-gym` | `ed9a6fe` (skeletons) `61e284d` (tests) · `8954ca2` (helpers) `fe46d08` (screen) `34a4880` (drawer entry) | The grid is Monday-first: Nov 2026 has 6 leading blanks, Jun 2026 none, every row has 7 cells. Feb 2024 has 29 days, Feb 2025 28. March and October 2026 give 31 consecutive local keys across the DST change. The count is the gym days of the month shown. Tapping today, a past day back to the start date, or a past day with no row calls `upsertLogField(key, 'hammer_completed', !current)`. A future day or a day before the start does nothing. The arrows stop at the start month and the current month. A refocus shows a day ticked elsewhere. The drawer lists "Gym calendar" directly below "Weekly review". 20 of 21 tests in the three files fail before the feature code. The tester proved the DST test is real: a mutation that steps by 24 hours of milliseconds goes red under Europe/Zurich and America/Los_Angeles. Security: skipped (no db, api, backup or input change, it calls the unchanged `upsertLogField`). |
| #349 | Barcode scanning for packaged foods | `sprint/lane-b-kitchen` | `af2504b` (expo-camera, plugin, jest mapper, mock) `62ac4b0` `e275e80` (skeletons) · `d65a041` … `a9a5b7c` (tests, 3) · `da28993` … `70c1291` (feature, 9) | v41 is the decided SQL, and a v40 database upgrades to 41. A remembered barcode makes no request. A miss calls the Open Food Facts product URL with the shared headers and stores a complete hit. The name falls back to brand + generic name, kcal to kJ / 4.184 and then 4/4/9. Package size is read only from "N g" or "N ml". Not found, incomplete values, offline and 429 each open the form with the right notice and a prefilled draft, and after a 429 no request is sent until the shared pause ends. 0 is a valid per-100 g value (R1), and editing a product updates it in place by id (R2). 150 g of a 100 kcal product logs 150 kcal. The quick-add limits hold. A backup without `food_product` empties it, and one with the key round-trips. `food_log.csv` keeps its columns. The scanner's typed fallback accepts 8 to 14 digits, it asks for EAN-13/8 and UPC-A/E, and one physical scan gives one lookup. Opening an entry with a product shows its grams and recomputes from the product. 127 tests fail before the feature code. Security: approved. |
| #471 | Cooked dishes | `sprint/lane-b-kitchen` | `4d1c1b8` (skeletons) `f38ea74` (tests) · `39deb19` `227862e` `575f23a` `e19f0ca` `7ad7dd6` `1fc1c3f` `e9aef29` `c8aaaf0` `62be7a8` `ccb6ff7` `773af05` · `e82c2dd` (R8 test edit) · round 2 `f790e0e` (tests) `aad7f09` (R9) `9382e09` (R10) | Dish totals are summed unrounded. 400 g of a 1000 kcal / 1200 g dish is 333 kcal, macros to 0.1. Three equal portions are thirds. "Left" across three portions on three days, never negative. An over-portion asks "Only N g left. Log anyway?" and is allowed. Every item and weight writer throws while the dish has portions and works again once they are deleted. The name can change while locked (R1). Closing a new dish before adding anything writes nothing (R2). A dish without a cooked weight says "Enter the cooked weight in Meal Prep first." (R3). Done and empty dishes leave both lists, and their portions stay in the log. A portion of a done dish can still be edited (R9), and "Mark as done" asks first (R10). Items keep their own values when their product changes. Restore empties both tables without their keys, sets orphan `cooked_dish_id` to NULL and removes orphan items. `updateFoodLogEntry` refuses portions. 63 of 66 tests fail before the feature code, and both round 2 tests fail at `e82c2dd`. Security: approved (two rounds). |

Cleanup: lane A `dc991f0` (removed the stale "not wired into any screen" comment on `getDailyLogsBetween`), lane B `d29a90d` (the `jest.config.js` comment now names `expo-camera`). Both changed comments only. A docs branch (`ae42f90`, `d5a3b72`, `3a09c08`, `fcf9fff`) brings `CLAUDE.md` up to date: migrations end at v42, the barcode lookup as a network call, product memory and dishes in the meal-prep pipeline, the restore rule for absent tables, the gym tracking mode, the gym calendar drawer entry and the `expo-camera` mock. I checked its unverified claims against the code and sent one clause back (`fcf9fff`).

---

## 3. Parked

None.

No issue came close to the cap: #469 and #471 used one round trip each, the others none. Both send-backs were mine, from tester side notes, after the tester had approved.

---

## 4. Found during sprint

Filed, labelled `found-during-sprint`. **None was worked**, apart from the one comment that the lane A cleanup fixed.

- **#473**: in Full mode the weekly review ignores a gym tick on a planned rest day (`weeklyReviewHelpers.ts`), so Today's tick can vanish from "Gym sessions". Attendance's "Gym days" counts it, so the two modes now disagree.
- **#475**: `npx expo install --check` lists 11 packages one patch behind SDK 58's pins, already so on `main`. Not updated in this sprint, because `.claude/SPRINT.md` §3 allowed only the `expo-camera` change in `package.json`.
- **#474, Sprint 7: small findings**, 15 checkboxes (1 done):
  - UPC-A and EAN-13 forms of one code are two products.
  - Offline is detected from the error text.
  - An offline scan waits about 17 s.
  - `package_g` 0.
  - `QuickAddSheet`'s `[visible]`-only effect.
  - Editing a portion above what is left has no confirm.
  - A 0 kcal portion shows the raw limit error.
  - A portion whose dish row is gone shows a generic error.
  - Two small races in the Settings gym choice.
  - Taps during a calendar month load.
  - A failed calendar reload after a failed write.
  - The auto-backup suites fail outside UTC.
  - An unused `Row` import.
  - The stale `getDailyLogsBetween` comment (done).

---

## 5. Integration branch state

- **Branch:** `sprint/auto-fixes`. The last commit that changes code is the lane B merge `6ab71ba`. The docs merge `0f2031f` changes only `CLAUDE.md`. State and report commits follow. State commit `88625c9` is an accidental re-apply of an earlier state patch (one duplicate log line). `619c37b` supersedes it.
- **typecheck:** pass at `0f2031f` (exit 0).
- **tests:** 3064 passed / 3064, 175 suites at `0f2031f`, with `--maxWorkers=2`, exit 0. The baseline on `main` `fcc2ec2` was 2796 / 157. After lane A: 2848 / 164. After lane B: 3064 / 175. Each step is exactly the previous total plus the lane's own suites and tests.
- **`src/db/schema.ts`:** 39 lines added against `main`, none removed: v41 and v42, `CREATE TABLE IF NOT EXISTS` / `CREATE INDEX IF NOT EXISTS` plus three `ALTER TABLE food_log ADD COLUMN`.
- **GitHub CI `test` check:** success on `d5e8743` (lane A), `27582ea` (both lanes) and `88625c9` (+docs).
- **Size:** 87 files changed, +6845 / −163 against `main` (state file and report excluded). 59 commits besides merges and state commits: 22 in lane A, 33 in lane B, 4 docs.
- **Changed outside `src/`:**
  - `package.json`: `expo-camera ~58.0.15`, nothing else.
  - `package-lock.json`: `expo-camera`, `barcode-detector`, `zxing-wasm`.
  - `app.json`: the `expo-camera` plugin with the camera permission text, `microphonePermission: false`, `recordAudioAndroid: false`.
  - `jest.config.js`: the `^expo-camera$` mapper and its comment.
  - `__mocks__/expo-camera.js` (new, 18 lines).
  - `CLAUDE.md`.
- **`build-check.yml` will run on the PR**, because `package.json`, `package-lock.json` and `app.json` changed. It is the only check that compiles the native Android app.
- **Not changed:** `eas.json`, `babel.config.js`, the workflows.
- **Note on timezones:** `npm test` is `cross-env TZ=UTC jest`, so every gate run was UTC, on Windows. The #469 and #470 testers also ran their suites under Europe/Zurich, Pacific/Kiritimati and America/Los_Angeles. CI runs Linux.
- **Left on disk:** the lane worktrees `C:/git/ht-lanes/lane-a` (now on `sprint/docs-7`) and `lane-b`, and the work orders and rulings in `C:/git/ht-lanes/wo/`. All lane branches and `sprint/docs-7` are pushed.

**Opening the PR.** This uses the GitHub MCP, as the sprint protocol requires. The `gh` CLI is not used. Do this only after §7 is fully ticked. Call `mcp__github__create_pull_request` with:

```
owner: NevinJulian
repo:  healthtracker
base:  main
head:  sprint/auto-fixes
title: Sprint 7: gym tracking setting, gym calendar, barcode scanning, cooked dishes
body: |
  Autonomous sprint 7. See SPRINT_REPORT.md on the branch for per-issue tests, round trips and the review list.
  Merge with a regular merge commit, never squash.

  Closes #469
  Closes #470
  Closes #349
  Closes #471
```

---

## 6. What I would not merge without reading

1. **The `expo-camera` dependency (#349).** It is the sprint's only native change: `package.json`, the lock, the `app.json` plugin, `src/components/BarcodeScanner.tsx`, and a hand-written `__mocks__/expo-camera.js` that every Dashboard, Meal Prep and quick-add suite now loads. The tester compared the mock with the installed 58.0.15 type definitions. The only difference is that the real permission hook starts as `null`, and the component handles that. Still, the mock is what the tests trust. Turning off the microphone and audio recording in the plugin was the analyst's pick, accepted by me (349 R3) after the option names were confirmed in the installed plugin. Expo Go shows its own camera prompt, so the permission text in `app.json` is only seen in a real build.
2. **Restore deletes more data on purpose.** A backup without a key for `food_product`, `cooked_dish` or `cooked_dish_item` (any backup made before this branch) leaves those tables empty after restore, as `food_log` does since sprint 6. Restore also sets `food_log.cooked_dish_id` to NULL where the dish is gone, and deletes dish items whose dish is gone. The portion rows themselves are never deleted. All of it runs inside the restore transaction, after the pre-restore safety snapshot. Security approved it twice. It is the widest "absent means empty" rule so far.
3. **The dish writers in `src/db/database.ts` (#471).** The lock (no item or weight change while a dish has portions) is enforced in the writers, inside the queued write unit, not only in the UI. Two deviations from the work order, both accepted by me:
   - `createCookedDish` takes an optional first item and weight and writes them in one transaction. That is how R2's lazy creation avoids a stray empty dish.
   - `dishPortionBasis` has an `allowDone` flag that only `updateDishPortion` sets (R9).

   `updateFoodLogEntry` now makes one extra read and refuses dish portions, so editing a portion always goes through the dish.
4. **"Mark as done" is the only way to put a dish away, and it can't be undone in the app.** Decision 11 excludes deleting a dish, and nothing lists done dishes. I added the confirm (R10) instead of filing it, because the button sits right under "Log a portion". A done dish stays in the database and in backups. If you want an undo or a done list, that is a new issue.
5. **Rulings of mine, so you can overrule them:**
   - **#471 R1:** the dish name is not locked (the analyst locked it). Decision 8 locks items and weight only. Existing portions keep the label they were logged with.
   - **#471 R2:** "+ New dish" opens an unsaved draft. The dish row is written by the first ingredient or weight. The analyst created it on tap, which with no delete in scope would leave an undeletable empty dish after every stray tap.
   - **#471 R3:** quick add lists every open dish. One without a cooked weight shows "Enter the cooked weight in Meal Prep first." instead of the grams field.
   - **#471 R4:** a failed online ingredient search says "Nothing found online, or no network. Enter it by hand.", because `lookupNutrition` can't tell the two apart.
   - **#471 R9 / R10:** see §1 and item 4.
   - **#349 R1:** 0 is a valid per-100 g value (water, salt).
   - **#349 R2:** editing a product updates it in place by id, and old entries keep their macros until their grams are edited.
   - **#469:** "Gym days" (attendance) counts every ticked day, rest days included. Full's "Gym sessions" still ignores rest days, which is #473.
6. **Edits to existing tests, all authorised in a work order or ruling:**
   - #469 `805f7e2`: `getGymTrackingMode` / `setGymTrackingMode` added to 30 / 11 mock factories, nothing else.
   - #470: the drawer order list in `AppNavigator.drawer.test.tsx`.
   - #349 (R4): `foodLog.test.ts` finds v40 by version instead of "last", the version assertion becomes 41, and a new CSV header test. `getFoodProduct` was added to the `DashboardScreen.quickAdd` mock.
   - #471 (R6): the 41 → 42 version assertions, and `listOpenCookedDishes` in 6 mock factories. Under R8, `foodProduct.test.ts` finds v41 by version instead of "last", with the exact-SQL comparison kept, and its stale title is fixed. R8 was needed because the required v42 append made #349's "v41 is the last entry" false. The developer's first try at that edit was blocked by its brief. I did not make the edit myself. I ruled, and the developer retried once.
7. **Red commits, if you bisect:**
   - Every "tests" commit is red by design until its feature lands: `1ec7337`, `61e284d`, `a9a5b7c`, `f38ea74`, `d479422`, `f790e0e`.
   - Within #471, `foodProduct.test.ts` is red from `227862e` (v42) to `e82c2dd` (R8).
   - `cookedDish.test.ts` fails on the skeleton at setup, because the tables don't exist yet. That proves the suite needs the feature, not that each assertion is sharp. The tester covered sharpness with scratch tests (share maths, lock, R2 rollback) and deleted them afterwards.
8. **`QuickAddSheet.tsx` grew the most.** It now holds scanning, product entries, dish portions and the extracted `DayChips`. The tester checked that the day chips render the same markup as before, and that an entry without grams shows exactly the old text. It is the busiest file on the Today path.
9. **The auto-backup suites.** During #471 the developer saw `backup.autoBackup` and `SettingsScreen.autoBackups` fail once and pass on a rerun. The tester reproduced 32 failures every time, but only when calling jest directly outside UTC, and I confirmed both suites green under `npm test` on both branches. Every gate run in this sprint through `npm test` was green. I can't prove the developer's one failure was the timezone. If CI ever flakes there, start with #474's last test item.
10. **`CLAUDE.md`** was edited by a developer agent to describe the sprint's features. I checked its claims against the code, but read it anyway: it is what every future agent will believe.
11. **Picks the decisions didn't make (wording and layout):**
    - **#469:**
      - Settings card "Gym tracking" with chips "Full" / "Attendance only" and the subtitle "Attendance only hides exercises, sets and lifting stats. Nothing is deleted."
      - Attendance keeps the "HAMMER MULTI-GYM" header and drops its subtitle and pills.
      - The mode is read on every focus.
    - **#470:**
      - Weekday initials M T W T F S S, and "N gym days" / "1 gym day".
      - Gym days are filled in the accent colour, and today has an outline.
      - Days you can't tap are dimmed.
      - Cell labels "Day 5, gym" / "Day 5, no gym".
    - **#349:**
      - Scanner "Scan a barcode" / "Point the camera at the barcode.", typed fallback "Barcode (8 to 14 digits)".
      - Form "Product values per 100 g". Its notices: no network, "Open Food Facts is busy…", "Product not found…".
      - Limits: 5000 g, 900 kcal and 100 g of a macro per 100 g.
      - Barcode lookups use the 429 pause but not the 10-per-minute search budget.
      - Hand-entered products get source `manual`.
    - **#471:**
      - Tabs "Weekly Plan" / "My Inventory" / "Dishes". Rows read "name · date · N kcal · N g left".
      - Empty state "No open dishes. Tap + New dish."
      - Cooked weight hint "Without the pot".
      - Ingredient sources "Scan", "Saved products", "Basics", "Search by name", "By hand", with "Whole pack (N g)" only when the size is known.
      - The dish date can be set within the last 7 days, using the day chips.
      - Weight is saved with an explicit "Save weight" button.

---

## 7. Before the PR

**Setup.** On the PC: `git fetch`, `git checkout sprint/auto-fixes`, `npm ci --legacy-peer-deps` (needed, `expo-camera` is new), then `npx expo start -c`. On the phone, open Expo Go (SDK 58) and scan the QR code. Use test entries you can delete afterwards.

- [ ] **Startup (native change, `.claude/SPRINT.md` §8):** the app opens and reaches Today without a red screen. Close it fully, open it again from Expo Go: it reaches Today again.
- [ ] **#469** (decision 5):
  1. In Settings, set Gym tracking to Attendance only.
  2. Today's gym section shows only "Went to the gym". Tick it and untick it.
  3. Analytics shows no Strength progression and no Lifting card. Streaks is still there.
  4. Weekly review shows "Gym days N" and no Lifting or New bests.
  5. Set Gym tracking back to Full. Today shows the exercises and "Log sets" again, Analytics shows both cards, and earlier sets are still there.
- [ ] **#470** (decision 6):
  1. Open "Gym calendar" from the drawer (directly below Weekly review). This month shows your gym days filled and today outlined, and the count matches.
  2. Go back one month and forward again.
  3. Tap a past day without a gym check: it fills and the count goes up. Tap it again: it clears.
  4. Tick the gym on Today, then open the calendar again: today is filled.
- [ ] **#349** (decision 10):
  1. On Today, tap "+ Quick add", then "Scan a product", and allow the camera (Expo Go asks with its own text).
  2. Scan a yoghurt or another package from the fridge: its name and values per 100 g appear.
  3. Enter 150 g and Save. The Today row shows the product with 1.5 times its kcal per 100 g.
  4. Turn on flight mode and scan the same package again: it opens without network. Cancel, and turn flight mode off.
  5. Scan a product with an in-store label (meat or cheese counter): the form opens. Fill it in and save.
  6. Scan that label again: it opens from memory.
  7. Delete the test entries.
- [ ] **#471** (decision 13, steps 10–11 added for R9 and R10):
  1. In Meal Prep, open "Dishes" and tap "+ New dish". Name it "Test pasta".
  2. Add ingredient → Scan a pasta package → "Whole pack".
  3. Add ingredient → Scan a sauce jar → "Whole pack".
  4. Add ingredient → Basics → "olive oil", 10 g. The dish total is the sum of the three.
  5. Enter a cooked weight of 1200 g and tap "Save weight".
  6. Log a portion of 400 g for Today. Today shows "Test pasta" with a third of the dish's kcal, and the Dishes tab shows 800 g left.
  7. On Today, tap "+ Quick add" → "From a dish" → "Test pasta" → 300 g → Save. The Dishes tab shows 500 g left.
  8. Open the dish and try to change an ingredient: it says the dish is locked.
  9. Delete both portions on Today: 1200 g left, and the ingredients can be edited again.
  10. Log a 200 g portion for Today. Open the dish, tap "Mark as done": a dialog "Mark as done?" appears. Tap Cancel: the sheet stays open and the dish is still listed. Tap "Mark as done" again and confirm: the dish leaves the Dishes tab and quick add.
  11. On Today, open the "Test pasta" entry, change 200 to 250 and tap Update. The kcal go up by a quarter, with no error. Delete the entry.
- [ ] **Cold review:** a fresh Claude Code session with none of this sprint's context runs `/code-review` on `main...sprint/auto-fixes`.
- [ ] **Cold review fixes**, if any, before the PR.
