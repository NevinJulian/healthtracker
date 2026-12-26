# Sprint 10 report

Started 2026-12-26 from `main` `b483a54`. Integration branch: `sprint/auto-fixes`. Two lanes ran in parallel worktrees: A quick add, B small fixes.

## 1. Outcome

Both issues in scope landed on `sprint/auto-fixes`: #497 (lane A) and #495 (lane B). None parked. No round trips: every tester and security verdict was APPROVE in round 1. #497 went back to its developer once before testing, for a double save the rework had made possible (ruling R7, see §6), and once after approval for two extra tests. The integration branch is green: typecheck passes, 194 suites / 3382 tests on Windows (UTC). The GitHub `test` check on Linux: success on the final merge `89ffa07`. Nothing has run on a phone. Nothing is merged to `main` and no PR is open.

#495 was closed when the sprint started. Merging PR #498 had closed it by accident, because the description said "small fixes" right before the issue number, and GitHub reads that as a closing keyword. You chose to reopen it and run lane B.

## 2. Merged

| Issue | Title | Branch | Commits | What the tests assert |
|---|---|---|---|---|
| #497 | feat: rework the quick add sheet into one step at a time | `sprint/lane-a-quickadd` | `31b68e4`, `5c617b2`, `30b9136`, `79548ae`, `c7b52b3`, `0f0179e`, `24ac356` test, `6ecc421` tests | New `QuickAddSheet.steps.test.tsx` (38 tests): each step reached from the start step and Back from it, no label or macro fields outside Enter totals, both greyed dish reasons, the empty and the failed dish list, edit routing for a dish portion, a product entry and a typed entry, late lookup, product load, save and delete results dropped, "Edit values" disabled during a lookup. The `dish`, `scan` and `byWeight` suites and `DashboardScreen.quickAdd` were rewritten for the steps. With the old sheet put back, 62 of the then 111 tests in the sheet suites fail. |
| #495 | Sprint 9: small findings (items 1 and 4, bracketed unit) | `sprint/lane-b-fixes` | `045ba73` test, `d8fb88d` fix, `a39f328` test, `c78d9c1` fix, `187c087` test, `58e489a` fix | `getWeeklyMealPlan` returns booleans for 0, 1 and NULL, the Meal Prep checkbox toggles both ways, the "From the recipe page" note is `Colors.textMuted` on both screens, "2552 (kJ)" reads as 610 kcal and "33 (g)" as 33 g, wrong bracketed units are unreadable. 16 fail before the fixes; the checkbox and editor colour tests are guards that pass on both. |

Items 2 and 3 of #495 were done through #497, as decided.

Lane cleanups: `173dc86` (A: one argument that was always undefined, one type inlined, one doc line) and `7a78298` (B: one comment moved). Docs: `sprint/docs-10`, 2 commits, `CLAUDE.md` only.

## 3. Parked

None.

## 4. Found during sprint

One issue filed with the label `found-during-sprint`. None of it was worked.

- **#499** Sprint 10: small findings, 7 items:
  - Quick add: changing the day chip during a running save can leave the previous day's entries listed.
  - Quick add: Cancel or Back in "Edit values" while Save product is still running keeps the old values on the amount card. **Came with #497.**
  - Quick add: Back and the same entry again while its Update or Delete is still running leaves a stale edit open. **Came with #497.**
  - `DishPortionPrompt`: the cooked weight branch is dead code now.
  - URL import: brackets with more than the bare unit ("2552 (kJ/100g)", "2552 [kJ]") are still read as kcal.
  - URL import: a serving size of "100 (g)" isn't recognised as per 100 g.
  - URL import: "1.000 g" reads as 1.

The two that came with #497 need extra taps while a local database write is still running. Neither loses data without another press. I filed them instead of fixing them for that reason; if you disagree, they belong in this PR.

## 5. Integration branch state

- **Branch:** `sprint/auto-fixes`. The last commit that changes code is the lane A merge `5906576`. The docs merge `89ffa07` changes only `CLAUDE.md`. State and report commits follow it.
- **typecheck:** pass at `89ffa07` (exit 0).
- **tests:** 3382 passed / 3382, 194 suites at `89ffa07`. Baseline on `main` `b483a54`: 3328 / 193. After lane B: 3351 / 193. After lane A: 3382 / 194.
- **How the gate ran:** the baseline ran as one `npm test -- --maxWorkers=2`. After that the suite ran as three parallel shards, each with `--maxWorkers=2`, next to typecheck. CI runs it unsharded.
- **`src/db/schema.ts`:** unchanged. No migration.
- **GitHub CI `test` check:** success on `e486a14` (lane B). Success on `89ffa07` (+ lane A and docs). The separate run on the lane A merge `5906576` was still going when this was written; `89ffa07` holds the same code.
- **Size:** 16 files changed, +986 / −361 against `main` (state file and report excluded). 18 commits besides merges and state commits: 9 in lane A, 7 in lane B, 2 docs.
- **Changed outside `src/`:** `CLAUDE.md` only. No dependency, config, mock or workflow change, so `build-check.yml` will not run on the PR. Nothing native changed.
- **Left on disk:** the worktrees `C:/git/ht-lanes/lane-a` and `lane-b` (now on `sprint/docs-10`), and the work orders and rulings in `C:/git/ht-lanes/wo10/`. All lane branches are pushed.

**Opening the PR.** This uses the GitHub MCP, as the sprint protocol requires. Do this only after §7 is fully ticked. Call `mcp__github__create_pull_request` with:

```
owner: NevinJulian
repo:  healthtracker
base:  main
head:  sprint/auto-fixes
title: Sprint 10: quick add one step at a time, small corrections
body: |
  Sprint 10. See SPRINT_REPORT.md on the branch for per-issue tests and the review list.
  Merge with a regular merge commit, never squash.

  Closes #497
  Closes #495
```

## 6. What I would not merge without reading

1. **#497, `src/components/QuickAddSheet.tsx`.** Most of the file's logic changed. Read `go`, `openEntry`, `handleBarcode`, `handleSave` and `handleDelete` closely.
   - **Late results depend on one rule.** Each step change creates a new object, and async work applies only if the step is still the object it started from. A future `setStep` that bypasses `go`, or a `go` where the step should stay, breaks it without any error.
   - **R7, a bug the rework made.** Save, then "Edit values" and Cancel while the save was still running, then Save again wrote the entry twice. "Edit values" now does nothing during a write. The developer looked for other routes to a double save and found none, by reading.
   - **You can no longer swap the product of a logged entry.** Scan, Saved products and By weight are only on the start step, and Back leaves the edit. That follows from decisions 1, 2 and 8, but no decision says it outright. Three old tests for it are gone. To swap, delete the entry and add it again.
   - **R1, my reading of a gap.** Decision 3 gives the dish portion step no Back, and decision 8 hides "Change dish" while editing, which would leave an edited portion without a visible exit. So an edited portion shows Back, a new one shows "Change dish".
   - **An extra step the decision doesn't name.** While an entry's dish or product loads, the sheet shows "Loading…". Before, the typed fields showed for that moment, and Update would have saved a product entry as a typed one. If the dish can't be read, only Delete and Back are offered.
   - **If a product entry's product can't be read, the totals step still opens,** as before. Update then drops the product link and the amount.
   - Of the tester's 25 mutations, 9 survived. The two that mattered have tests now. The rest make no visible difference.
2. **The rewritten tests in lane A.** `QuickAddSheet.byWeight.test.tsx` shrank the most. The tester compared each removed test with the mapping table in `C:/git/ht-lanes/wo10/497.md` and found no loosened assertion.
3. **#495, the pattern in `src/api/recipeHtml.ts`.** One regular expression, built from the unit lists. "9 (mg)" or "34 (g)" as energy now counts as unreadable, which drops all page values and falls back to the estimate. Before, those were read as 9 g and 34 kcal.

The rest of #495 needs only a normal read.

**Choices the decisions left open** (quick add):
- The five start rows are full-width ghost buttons. Back is a text link at the top left.
- A greyed dish shows its name and date with the reason on a second line. A dish missing both shows the ingredient reason.
- While the dishes load, the list is empty. If they can't be read, it says "The dishes could not be read."
- Typed values for a new entry now survive a change of the day chip. Before, they were cleared.
- "Looking up the product…" shows on the start and the amount step.

## 7. Before the PR

**Setup.** On the PC, in PowerShell:

```powershell
cd C:\git\healthtracker
git fetch
git checkout sprint/auto-fixes
git pull
npx expo start -c
```

No dependency changed since `main`. On the phone, open Expo Go and scan the QR code.

- [ ] **#497, quick add**
  1. Preparation: open Meal Prep, tab "Dishes". You need two open dishes, both with an ingredient. The first has a cooked weight and at least 100 g left, the second has no cooked weight. To create one: "+ New dish", enter a name, "Add ingredient", "Basics", pick one, enter an amount, "Add". For the first dish also enter "Cooked weight (g)", for example 500, and tap "Save weight". Then "Close".
  2. On Today, tap "+ Quick add". Between the day chips and the entry list, only five rows show: "From a dish", "Scan a product", "Saved products", "By weight", "Enter totals".
  3. Tap "From a dish". The first dish is a normal row with what's left. The second is greyed with "Set the cooked weight on the Dishes tab first" and can't be tapped.
  4. Tap the first dish. Its name, "Change dish", the portion field and Save show, and no label or calorie fields.
  5. Enter 100 and tap Save. The five rows are back and the entry is in the list below.
  6. Tap the entry. The portion step opens with Back, Update and Delete, without "Change dish". Tap Delete and confirm. The entry is gone.
  7. Tap "Enter totals". The label and the four totals show, with Back above. Tap Back. The five rows are back.
- [ ] **#495, Meal Prep checkbox**
  1. Open Meal Prep, "Weekly Plan". Tick a planned meal, then untick it. It changes each time, and no error shows at the bottom.
  2. Only if you have a recipe that says "From the recipe page": the note is muted grey on the recipe and in its editor.
- [ ] **Cold review.** Start a new Claude Code session in `C:\git\healthtracker` with `sprint/auto-fixes` checked out, and run `/code-review` on the diff against `main`. Not in this session, it has seen every rationale.

**Covered by tests only:** a barcode lookup or a product load that finishes after you moved on, failed saves, and dishes or products that can't be read. You can't trigger these reliably by hand.
