# Sprint 12 report

Started 2026-12-29 from `main` `a711ac0`. Integration branch: `sprint/auto-fixes`. Lanes A (theme), B (food) and C (data) ran in parallel. Lane D (decision record and final cleanup) started once all three had landed.

## 1. Outcome

All 17 issues landed on `sprint/auto-fixes`. None parked. Seven verdicts were REJECT: #357 twice, #467 once, #505 once, and three inside #511. All were fixed. The integration branch is green: typecheck passes, 218 suites / 4136 tests, and the GitHub `test` check on Linux passed on the final merge. The six small-findings lists (#445, #455, #464, #474, #486, #508) have every box ticked with a note and can close with the PR. Nothing has run on a phone. Nothing is merged to `main` and no PR is open.

## 2. Merged

| Issue | Title | Branch | Commits | What the tests assert |
|---|---|---|---|---|
| #507 | Native dialogs and the keyboard ignore the Appearance setting | `sprint/lane-a-theme` | `cfb4cbd` test, `66bbcc1` | The choice is passed to the system. System hands control back to the phone, and the app follows. |
| #510 | Cooking instructions: grey band and empty green strip | `sprint/lane-a-theme` | `2eb4d92` test, `5c284d6` | The instructions modal is drawn behind the status bar. |
| #485 | Portion counts and day kcal pills hidden from screen readers | `sprint/lane-a-theme` | `7c04772` test, `45d1e8b`, `27c550e`, `ee79d75` | Each pill on Meal Prep and Cooking Tasks has a label, singular and plural. |
| #506 | The native splash screen stays cream | `sprint/lane-a-theme` | `a924f07` test, `b16a9cf` | `app.json` has a dark splash whose colour equals the dark background token. |
| #505 | Light palette: 34 text pairs below WCAG AA | `sprint/lane-a-theme` | `954a6fb`, `7e47a0b`, `58ad19c`, `fdd6f56`, `1874409`, `72ada96`, `e83d864`, `a673632`, `7d5a2d7`, `ed41974`, `46500c1`, `c3cd2d7` test, `bd5f704` | Every listed pair passes in both palettes and the list of light exceptions is gone. Captions rank below normal text. Done rows and future days are dimmed by colour. Each test sits in its fix commit. |
| #457 | Shopping merge joins different products when the comma is in brackets | `sprint/lane-b-food` | `ce2527a` test, `addb403` | Only a comma outside brackets ends the name. |
| #453 | Onion / Onions stay separate lines | `sprint/lane-b-food` | `89f6249` test, `cc11468`, `90fb3be` | English plurals join their singular, and the line keeps its own name. |
| #466 | Density table misses cocoa and cooked rice | `sprint/lane-b-food` | `19fc2be` test, `5c38415`, `6c27c64`, `3f2c3f8` | Cocoa, cacao and Kakaopulver get the powder density, cooked rice its own, uncooked rice stays. |
| #467 | URL import decodes every page as UTF-8 | `sprint/lane-b-food` | `fbbe029` test, `46a2747`, `ed3c2d3` test, `cc59cdf`, `552a72b`, `91928b9` | The charset comes from the byte order mark, the header or a real meta tag. Tags in comments don't count. |
| #499 | Sprint 10: small findings | `sprint/lane-b-food` | `2d5f96d` test, `04b3b8e`, `8c79bbe`, `c47d12c`, `7f9ed70` | Units in brackets, 100 g serving sizes in brackets, thousands separators, and no portion prompt without a cooked weight. |
| #459 | Meal copy can plan a deleted recipe | `sprint/lane-b-food` | `a2823fb` test, `8c62bb1` | A deleted recipe is skipped and counted, the rest of the day is copied. |
| #460 | An exercise with only warm-ups shows as logged but empty | `sprint/lane-c-data` | `d12dda2` test, `e1b8687` | The picker lists only exercises with a working set. |
| #458 | Weight rate understated early, tile shows -0.0 | `sprint/lane-c-data` | `1911b06` test, `cf4ae17`, `6a3b832` | The rate uses the points the chart draws. A change that rounds to zero reads 0.0. |
| #456 | CSV export: order and future days | `sprint/lane-c-data` | `64899c2` test, `15bfba9`, `1e08c2c` | Meals are sorted by meal type, `daily_log.csv` and `food_log.csv` end today. |
| #441 | "Save data" can drop the newest data | `sprint/lane-c-data` | `1d9e5d0` test, `2abc1c1`, `8c752cc`, `0e564d9` | The newest data is written into the main file first, and a cancelled share no longer hides the second file. |
| #357 | Decision record: features not being built | `sprint/lane-d-final` | `0eb1f4f`, `8fd16eb`, `38db627`, `5a6dcf1` | Docs only. Checked entry by entry against the issue and the app. |
| #511 | Final cleanup | `sprint/lane-d-final` | see below | see below |

**#511** has 204 boxes: 69 fixed, 18 already done, 116 won't fix, 1 moved to #514. The notes in the six lists say which commit fixed what. The work came in nine packages, each with its own tester:

| Package | Commits | Content |
|---|---|---|
| Shared | `d75a7b8`..`8b08725` | Pills are read by screen readers, new tokens, dead state removed. |
| Data | `94cccfa`..`ad6163c` | A test pins all 44 migrations. The schema check runs before the first write. A restore cleans up flags and units. The calorie goal is capped at 5000. |
| Training | `bc1e35b`..`1d13b8e` | A failed save on Today or in the gym calendar shows an alert. No double set. A loader on Analytics. |
| Settings and start | `235da12`..`ee01547` | Error screen around onboarding, height and age go back after a failed save, Appearance is locked during a restore. |
| Meals | `4281a6e`..`fe2b68f`, `b139a3e`, `57e2798` | "CONSUMED TODAY" only on today, headers for screen readers, jelly beans in Pantry. |
| Recipes | `244f817`..`7af3647` | No double save, cl as a unit, cleaner text and more page formats on URL import. |
| Imports | `65a2562`..`83db78f` | 112 files without unused imports. |
| Comments | `31c6807`..`98d0d80` | 69 files, about 2000 comment lines gone, no code changed. |
| Docs | `74ab4d0`..`68afbc2`, `fd961dd` | `CLAUDE.md`, three READMEs and `DESIGN.md` checked against the code. |

Lane cleanups: `a2ffce6` (A), none needed (B, C), `291ea1e` (D).

## 3. Parked

None.

## 4. Found during sprint

Three issues filed with the label `found-during-sprint`. None were worked.

- **#513** Shopping list: a decimal comma merges different products, "1,5% Milk" and "1,5% Joghurt". It happens in normal use and was there before.
- **#514** Restore keeps this device's rows in tables an older backup doesn't have. Moved from #464, because it decides which data gets deleted.
- **#515** Sprint 12: small findings, 29 items.

## 5. Integration branch state

- **Branch:** `sprint/auto-fixes`. The last commit that changes code is the lane D merge `cb239b8`. Only state and report commits follow it.
- **typecheck:** pass at `cb239b8`.
- **tests:** 4136 passed / 4136, 218 suites at `cb239b8`. Baseline on `main` `a711ac0`: 3768 / 206. After lane C: 3794 / 206. After B: 3919 / 206. After A: 4039 / 212.
- **How the gate ran:** six parallel shards, each with `--maxWorkers=2`, next to typecheck. CI runs it unsharded.
- **GitHub CI `test` check:** success on `e9ab5bc` (C), `db340a1` (B) and `cb239b8` (everything).
- **One flaky test:** `DiscoverDetailScreen.inLibrary.test.tsx` failed once while several full runs shared the PC, then passed 6 of 6 alone and in every later run (#515).
- **Android bundle:** built once with `expo export` on `83db78f`, before the comment and docs commits.
- **Migrations:** none. `src/db/schema.ts` differs from `main` only in comments.
- **`app.json`** changed (dark splash), so `build-check.yml` runs on the PR and builds the APK. It must be green. `package.json` and the lock file are unchanged.
- **Size:** 230 files, +3650 / −2817 against `main`. Source without tests: 62 files, +928 / −1186.
- **Left on disk:** the worktrees `lane-a`, `lane-b` and `lane-c` in `C:/git/ht-lanes/`, and the work orders and rulings in `C:/git/ht-lanes/wo12/`. All lane branches are pushed.

**Opening the PR.** Only after §7 is fully ticked. Call `mcp__github__create_pull_request` with:

```
owner: NevinJulian
repo:  healthtracker
base:  main
head:  sprint/auto-fixes
title: Sprint 12: fixes and final cleanup
body: |
  Sprint 12. See SPRINT_REPORT.md on the branch for per-issue tests and the review list.
  Merge with a regular merge commit, never squash.

  Closes #357
  Closes #441
  Closes #445
  Closes #453
  Closes #455
  Closes #456
  Closes #457
  Closes #458
  Closes #459
  Closes #460
  Closes #464
  Closes #466
  Closes #467
  Closes #474
  Closes #485
  Closes #486
  Closes #499
  Closes #505
  Closes #506
  Closes #507
  Closes #508
  Closes #510
  Closes #511
```

## 6. What I would not merge without reading

1. **Restore and start in `src/db/database.ts`.** `65fdd6b` changes values while restoring: every "eaten" flag becomes 0 or 1, every unit except ml becomes g. A backup made today comes back identical, that was tested. `71134e4` moves the schema check ahead of the first write. A mistake in either one affects your data.
2. **"Save data" on the recovery screen**, `2abc1c1` and `8c752cc`. It now writes the newest data into the live database file before copying it. Tested with a real SQLite on the PC, never on a phone. You only see this screen when the app can't start, so no device check covers it.
3. **The recipe page parser**, `src/api/recipeHtml.ts` and `src/api/fetchRecipePage.ts`. Four issues touched code that reads unknown web pages. Text after an unclosed `<script>` in a step is now dropped.
4. **`CLAUDE.md`.** Every later session follows it. The first version had several wrong sentences, some of them old. All were corrected, and the tester found no rule lost.
5. **The comment sweep in `src/db`**, `0f94d21`. No code changed, two independent checks say so. Whether a deleted comment was worth keeping is a judgement, and you may see it differently.

**Behaviour you might not expect**
- **#458:** after 14 days of losing 1 kg a week the card reads about -0.8, after 21 days -0.9. The rest is the smoothing of the trend line, which the decision leaves alone. With few weigh-ins there can be a line without a rate.
- **#499:** a number followed directly by a bracket with no known unit, such as "610 (pro Portion)", now counts as unreadable, so the recipe gets the estimate.
- **#453:** "Pepper" and "Peppers" now join.
- **#511:** "frozen", "canned" and similar words would have lost against new keywords for runner, broad and French beans, so those three stay where they were.

**Choices the decisions left open**
- **#505, light:** `textSecondary` `#5B625B`, `textMuted` `#646963`, `danger` `#A0513B`, `clayDeep` `#93593F`, `goldDeep` `#79662E`. New are `sageFill` `#5D7966` behind text on buttons, chips and checks, and `textDimmed` `#6E736C`. `sage` itself is unchanged.
- **#505, dark:** captions are darker (`#B0B7B1`, `#9EA7A0`), dimmed text is `#858E87`.
- **#511:** the alert after a failed save reads "Failed to save your change. Please try again."
- **#357:** the issue names no reopen condition for these entries, so the ones in the file were chosen: social feed, cloud sync, recovery scores, watch app, AI logging, meal plan generation, offline food database, grocery integrations, MEV/MRV, fasting and steps, OCR, gym app import, API-key recipe sources, changing the product of a logged entry.

**Reverting.** `6c27c64` alone has a failing test, `3f2c3f8` corrects it. `2abc1c1` alone has three red screen tests, `8c752cc` corrects them. Revert each pair together.

## 7. Before the PR

**Setup.** On the PC, in PowerShell:

```powershell
cd C:\git\healthtracker
git checkout sprint/auto-fixes
git pull
npx expo start -c
```

On the phone, open Expo Go and scan the QR code. The checks build on each other, so do them in this order.

- [ ] **#453, shopping list**
  1. Open the drawer, Shopping. If there is an open onion line, tick it, tap "Clear done" and confirm with "Clear".
  2. Drawer, Recipes, open "Spelt Pasta with Lean Beef Ragù", leave the servings as they are and tap "Add to Shopping List".
  3. Do the same with "Freezer Beef & Lentil Bolognese (Batch)".
  4. Drawer, Shopping. There is exactly one onion line: "Onion, diced", 4 whole.
- [ ] **#507, dark dialogs**
  1. Set the phone itself to light. In the app: drawer, Settings, Appearance, "Dark".
  2. Drawer, Today, "+ Quick add", "Enter totals". Type the label "Test" and 100 kcal, tap "Save".
  3. Tap the "Test" entry, then "Delete". The confirm dialog is dark. Confirm it.
  4. The keyboard may stay light. It is a separate app that can follow the phone, so that is not a fault.
- [ ] **#510, cooking instructions** (still in Dark)
  1. Drawer, Cooking Tasks, tap one of the two recipes from the first check.
  2. The green header reaches the top edge, without a grey band and without an empty strip above "← Back". "← Back" does not touch the status bar icons. "Finished Cooking" sits fully above the navigation bar. Tap "← Back".
- [ ] **#511, walk in Dark**
  1. Open every drawer entry once and scroll to the end. Look only for something broken or unreadable. Captions are clearly dimmer than titles.
  2. On Meal Prep, only today's card says "CONSUMED TODAY".
- [ ] **#505 and #511, walk in Light**
  1. Settings, Appearance, "Light". Open every drawer entry again.
  2. Recipes: the selected category chip and the round buttons are a slightly darker green and easy to read.
  3. Today: tick a planned meal. The row looks faded and is still readable. Untick it.
  4. Schedule: future days look faded and are still readable.
  5. Gym calendar: tap today. The ring around today stays visible. Tap again to undo.
  6. Cooking Tasks: open a recipe once more. The header looks right in Light too.
- [ ] **#507, back to the phone**
  1. Settings, Appearance, "System", with the phone on light. The whole app is light, and so is the next dialog.
- [ ] **Cold review.** In PowerShell, start a fresh session that knows nothing of this sprint:

  ```powershell
  cd C:\git\healthtracker
  claude
  ```

  Then type:

  ```
  /code-review main...sprint/auto-fixes
  ```

**After the release**, not before the PR: set the phone to dark and open the installed app. The splash screen is dark (#506). Expo Go can't show it.

No device check by decision: #357, #441, #456, #457, #458, #459, #460, #466, #467, #485, #499.
