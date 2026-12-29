# Sprint 11 report

Started 2026-12-28 from `main` `3b6a5e1`. Integration branch: `sprint/auto-fixes`. Lane A built the theme first. Lanes B (today) and C (food) started once #350 had landed, and ran in parallel with the rest of lane A.

## 1. Outcome

All four issues landed on `sprint/auto-fixes`: #350, #501, #502 and #503. None parked. No round trips: every tester and security verdict was APPROVE in round 1. The integration branch is green: typecheck passes, 205 suites / 3767 tests on Windows (UTC). The GitHub `test` check on Linux passed for #350 and for lanes B and C. The run on the final merge was still going when this was written. Nothing has run on a phone, so nobody has seen the dark colours on a real screen yet. Nothing is merged to `main` and no PR is open.

## 2. Merged

| Issue | Title | Branch | Commits | What the tests assert |
|---|---|---|---|---|
| #350 | feat: dark mode | `sprint/lane-a-theme` | `beb2cf6` skeleton, `d9ec8fa`, `33b8cc7`, `22f6840`, `510e540` tests, `7690104`, `accf80e`, `42e852b`, `c6007f5`, `6a78f65` test, `de8d095`, `5c2deb4`, `be489d1`, `01935bf` docs, `124d190`, `0b85b59`, `6179445`, `849dbf3` tests | Contrast of 78 text and background pairs in both palettes. The preference is read, saved and defaults to System, also after a failed read or a garbage value. The app follows the phone or the override, repaints without a remount, and is light without a provider. Splash, status bar, header and drawer in both schemes. The Appearance row, a failed save and the re-read after a restore. All 37 old light values pinned. 17 of the first 26 tests fail before the feature. |
| #501 | feat: dark mode for the shared components and Settings | `sprint/lane-a-theme` | `2dfeeb3` test, `c95730b`, `f420307` test, `062f0d3`, `c050f34` test, `b5aa03e`, `0598a46` test, `c1a277f`, `4022c15` test, `0d496f7`, `d654250` test, `5e9d3df`, `ed2af57` docs | Each of the 11 files rendered in dark. No UI file imports a static palette or holds a hex, `rgba(` or `hsl(` literal, new files included. 24 of 65 fail before. |
| #502 | feat: dark mode for Today, analytics and training screens | `sprint/lane-b-today` | `c2698d4` test, `ef8698b`, `552041b`, `a8a07fd`, `5d41a44`, `e1063b9`, `51b1f35` | A static test over the 8 files, and one dark render each for Today, Analytics, Weekly review, Gym calendar and Onboarding. 13 of 51 fail before. |
| #503 | feat: dark mode for the food screens and sheets | `sprint/lane-c-food` | `d4fc76d` test, `7664cf3`, `6524b27`, `c5aea19`, `6314321`, `cb90dc4`, `4350956`, `ca4d202`, `cef2d5e`, `bea96d1`, `a9d248f` | A static test over the 16 files, and 14 dark renders. 38 of 236 fail before. |

Lane cleanups: `11ad6cf` (A), `468bc39` (B), `d77928c` (C). They removed unused imports, the unused `Opacity` token and stale comments. Docs: `sprint/docs-11`, 3 commits, `CLAUDE.md` only.

Overview, Template, the BioForce sheet and Cooking Tasks have no render test, as before the sprint. The static test covers them, and the testers rendered them in both schemes in temporary tests.

## 3. Parked

None.

## 4. Found during sprint

Four issues filed with the label `found-during-sprint`. None were worked.

- **#505** Light palette: 34 text pairs are below WCAG AA. The primary button's label is one of them (2.93:1).
- **#506** The native splash screen stays cream on a dark phone. Only visible in a build.
- **#507** Native dialogs and the keyboard follow the phone, not the Appearance setting.
- **#508** Sprint 11: small findings, 6 items. One came with #350: tapping an Appearance choice while a restore runs can leave the shown and the stored theme different until the next start.

## 5. Integration branch state

- **Branch:** `sprint/auto-fixes`. The last commit that changes code is the lane A merge `90743a2`. The docs merge `300244b` changes only `CLAUDE.md`. State and report commits follow it.
- **typecheck:** pass at `300244b`.
- **tests:** 3767 passed / 3767, 205 suites at `300244b`. Baseline on `main` `3b6a5e1`: 3398 / 194. After #350: 3424 / 198. After lane C: 3502 / 199. After lane B: 3515 / 200. 231 of the tests are the static check, which runs once per file and pattern.
- **How the gate ran:** three parallel shards for the baseline, six after that, each with `--maxWorkers=2`, next to typecheck. CI runs it unsharded.
- **GitHub CI `test` check:** success on `c342b24` (#350) and on `b7ec0fc` (+ lanes B and C). In progress on `300244b` (everything). Check that it passed before opening the PR.
- **`src/db/`:** unchanged. No migration.
- **Changed outside `src/` and `App.tsx`:** `CLAUDE.md`, `app.json` (`userInterfaceStyle` is `automatic`), `package.json` and `package-lock.json` (`expo-system-ui ~58.0.7`, nothing else). So `build-check.yml` will run on the PR and build the APK. That is the first time this package gets compiled.
- **Size:** 77 files, +3250 / −1167 against `main`, state file and report excluded.
- **Left on disk:** the worktrees `C:/git/ht-lanes/lane-a`, `lane-b` (on `sprint/docs-11`) and `lane-c` (detached at `ed2af57`), and the work orders and rulings in `C:/git/ht-lanes/wo11/`. All lane branches are pushed.

**Search for leftover static colours**, outside `src/theme/`:

- `git grep -n "Colors\." -- src App.tsx`: no hit in app code. In tests, `DarkColors.` and `LightColors.` are expected values. Four plain `Colors.` hits are left, all in tests that check light mode: `RecipeDetailScreen.pageNutrition.test.tsx:49`, `RecipeEditorScreen.pageNutrition.test.tsx:86`, `WeeklyReviewScreen.test.tsx:223` and `:224`.
- Hex and `rgba(` literals in `src/screens` and `src/components`: none.
- `src/services/notifications.ts:146` keeps its hex. It is the notification channel's light colour, not UI.

**Opening the PR.** This uses the GitHub MCP, as the sprint protocol requires. Do this only after §7 is fully ticked. Call `mcp__github__create_pull_request` with:

```
owner: NevinJulian
repo:  healthtracker
base:  main
head:  sprint/auto-fixes
title: Sprint 11: dark mode
body: |
  Sprint 11. See SPRINT_REPORT.md on the branch for per-issue tests and the review list.
  Merge with a regular merge commit, never squash.

  Closes #350
  Closes #501
  Closes #502
  Closes #503
```

## 6. What I would not merge without reading

1. **The dark palette, on a phone.** `src/theme/tokens.ts`. The ratios are computed, the look is not. I expect the grey levels to need a second look: `textSecondary` (`#DCE3DD`) and `textMuted` (`#C9D2CB`) are close to `textPrimary` (`#F0F4F0`). They have to be, because done rows and future days are dimmed to 60 % and must still reach 4.5:1. The price is that captions stand out less from normal text than in light. Darker captions would need a different way of dimming.
2. **The startup path in `App.tsx`.** There is one more await between `initDatabase` and the first screen, which reads the preference. It can't fail the start: a failed read keeps the phone's scheme. Worth reading because a mistake here would affect every start.
3. **The contradiction in #350.** Decision 1 keeps the light values, decision 2 wants 4.5:1 in both palettes. 34 light pairs already fail. I kept the light values and pinned the 34 with their current ratio in `LIGHT_EXCEPTIONS`. So the light half of the gate stops new failures but doesn't fix the old ones (#505). Dark has no exceptions.
4. **What the gate leaves out.** Disabled buttons (2.75 to 3.44 in dark, WCAG exempts them), and a gym day in the calendar that can't be tapped (#508).
5. **`CLAUDE.md`.** The theme section is new and every later session will follow it.

The conversions in #501 to #503 are long but mechanical. A script compared old and new source of every file with the light values filled in and found no changed light value or layout style. A normal read is enough.

**Choices the decisions left open:**
- Eight new tokens. Beyond the overlays and translucent whites the decision names, `shadow`, `sageDeepFill`, `textOnPanel` and `textOnSage`. One colour did two jobs in light: `sageDeep` is both a text colour and the Today hero's background, and dark needs two values for that.
- Two overlay tokens, because light uses 0.45 and 0.55.
- All other dark values, listed in `C:/git/ht-lanes/wo11/350.md`, appendix A.
- In light, the status bar icons are now dark on every screen. They were white on the cream header. The decision asks for it, and it is the only visible change in light mode.
- The choices read System, Light and Dark. For screen readers they are "Light appearance" and so on, because the activity level already has a "Light".
- If saving the choice fails, the theme still changes for this session and an alert says "Couldn't save appearance".
- `iconChipIconColor` is gone, with the one test that only checked it returns a string.

`c6007f5` on its own fails `AppNavigator.drawer.test`. `124d190` corrects it, so revert those two together.

## 7. Before the PR

**Setup.** On the PC, in PowerShell:

```powershell
cd C:\git\healthtracker
git fetch
git checkout sprint/auto-fixes
git pull
npm ci --legacy-peer-deps
npx expo start -c
```

`npm ci` is needed because `expo-system-ui` is new. On the phone, open Expo Go and scan the QR code. If the app opens, the new package doesn't crash it in Expo Go.

It is one walk through the app. In steps 2 to 4, look for only two things: text you can't read, and blocks that stayed light.

- [ ] **#350, switching**
  1. Open the drawer, Settings, and find "Appearance". Tap "Dark". The header, the background and the status bar turn dark at once. Open the drawer. It is dark too.
  2. Tap "Light". Everything looks as before, except that the status bar icons are dark now.
  3. Tap "System". Pull down the Android quick settings and switch the dark theme on, then off. The app follows both times.
  4. Tap "Dark" again, close Expo Go fully and open the app again. After the loading screen it is dark straight away. Leave it on Dark for the rest.
- [ ] **#501, Settings**
  1. Scroll through all of Settings once.
- [ ] **#502, training**
  1. From the drawer open Today, Schedule, Analytics, Weekly review, Gym calendar and Template, one after the other. Scroll each to the end.
  2. On Today, scroll to the end and tap "+ Add Extra Workout". The BioForce sheet opens. Scroll it, then close it.
- [ ] **#503, food**
  1. Open Meal Prep and look at all three tabs. On "Dishes", open one dish and close it.
  2. Open Cooking Tasks and Shopping.
  3. Open Recipes, then one recipe, then its editor. Leave without saving.
  4. Open Discover, then one recipe there.
  5. On Today, tap "+ Quick add". Tap "From a dish", then Back, then "Enter totals", then Back, then close the sheet.
- [ ] **Cold review.** Start a new Claude Code session in `C:\git\healthtracker` with `sprint/auto-fixes` checked out, and run `/code-review` on the diff against `main`. Not in this session, it has seen every rationale.

**Covered by tests only:** Onboarding, the recovery screen, a failed read or save of the setting, and a restore that brings another setting with it.

**Only a build can show:** whether Android follows the phone's setting outside Expo Go, which is what `expo-system-ui` is for, and the cream splash screen (#506). `build-check.yml` proves that the APK compiles, not how it looks. Look at it once after the release.
