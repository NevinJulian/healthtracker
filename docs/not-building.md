# Not being built

What was considered and dropped, and why, so it is not argued again. Nothing here is a task.

## Out of scope for this app

### Social feed, following, workout sharing, leaderboards, challenges

- **Decision:** Rejected.
- **Why:** Needs a social graph and a server. Hevy's feed is its growth engine, not a user feature. No value for a single user of a personal app.
- **Reopen if:** The app gets other users and a server. (#357)

### Cloud sync, multi-device, companion web app

- **Decision:** Rejected.
- **Why:** Needs a backend, which the architecture rules out. Building it means rebuilding the app. Automatic local backups and CSV export are the substitutes.
- **Reopen if:** A backend is accepted. (#357)

### Whoop/Garmin-style recovery or readiness scores

- **Decision:** Rejected.
- **Why:** A phone in a pocket cannot measure HRV, resting heart rate, sleep stages and the like. A score from self-reported sliders would pose as a measurement. A 1–5 soreness check-in labelled as a journal entry is fine.
- **Reopen if:** Real wearable data can be imported, see Health Connect. (#357)

### Apple Watch or Wear OS companion app

- **Decision:** Rejected.
- **Why:** Native Swift or Kotlin outside React Native, not realistic solo. The app is released for Android only.
- **Reopen if:** A second developer with native skills joins. (#357)

### AI photo or meal description logging

- **Decision:** Rejected.
- **Why:** Needs server-side inference. An on-device model small enough to bundle would be worse than typing.
- **Reopen if:** A small on-device model beats typing. (#357)

### Automatic meal plan generation

- **Decision:** Rejected.
- **Why:** Expensive to build well, and Eat This Much reviewers report repeating dishes by week 3 to 4, even with variety maxed. Manual planning and copy meal give the benefit.
- **Reopen if:** Manual planning with copy meal proves too slow. (#357)

### Full offline food database

- **Decision:** Rejected.
- **Why:** Cronometer's verified data is not redistributable. A trimmed Open Food Facts dump is tens to hundreds of MB inside SQLite, goes stale and has no update channel. Scanned and saved products are stored on the phone instead.
- **Reopen if:** A small, updatable, redistributable dataset exists. (#357)

### Grocery delivery and account integrations (Instacart, Strava, MyFitnessPal)

- **Decision:** Rejected.
- **Why:** Partner APIs and OAuth mean accounts and a server. Health Connect covers the only part achievable on the phone.
- **Reopen if:** A backend is accepted. (#357)

### Full MEV/MRV volume-landmark prescriptions

- **Decision:** Rejected.
- **Why:** Population-level estimates presented with false precision. Track volume and show the trend, without telling the user they have exceeded a recoverable volume the app cannot measure.
- **Reopen if:** The app can measure recoverable volume. (#357)

### Fasting timer, standalone step counting

- **Decision:** Rejected.
- **Why:** Low-value add-ons for a strength and meal prep app. Today already has a fasting check. Steps should come from Health Connect rather than being counted separately and worse.
- **Reopen if:** Steps can be imported, see Health Connect. (#357)

## Needs more than Expo Go

All phone checks run in Expo Go.

### Notification actions

- **Decision:** Not being built.
- **Why:** Testing them needs a development build.
- **Reopen if:** Phone checks move to a development build. (#353, #357)

### Health Connect

- **Decision:** Not being built.
- **Why:** `react-native-health-connect` does not run in Expo Go. Its value also depends on owning a wearable or smart scale.
- **Reopen if:** Phone checks move to a development build. (#355, #357)

### Reading nutrition labels with OCR

- **Decision:** Not being built.
- **Why:** Needs a development build. Scanning the barcode and entering the values covers it.
- **Reopen if:** Phone checks move to a development build. (#357)

## Other decisions

### Importing workouts from the gym's app (EGYM, UNIQUE Fitness)

- **Decision:** Not being built.
- **Why:** There is no member API. Gym attendance is tracked in the app instead.
- **Reopen if:** A member API appears. (#357)

### Recipe sources that need an API key

- **Decision:** Not being used.
- **Why:** The app stays keyless: TheMealDB, Open Food Facts, URL import.
- **Reopen if:** The keyless sources stop being usable. (#357)

### `PRAGMA foreign_keys`

- **Decision:** Left off.
- **Why:** No code path deletes a recipe anymore, it is archived. Switching it on puts the restore of existing backups at risk (#396).
- **Reopen if:** A delete path for recipes comes back. (#396, #357)

### Changing the product of a logged quick add entry

- **Decision:** Not being built.
- **Why:** Delete the entry and add it again.
- **Reopen if:** It happens often enough to annoy. (#357)

## Not picked

- **Decision:** Not planned.
- **Why:** Not picked when the feature sprints were planned.
- **Reopen if:** You want it later.

The entries:

- Rest timer between sets (#340)
- Plate calculator (#341)
- Weekly sets and volume per muscle group. Weekly review (#346) runs without it. (#343)
- Warm-up set generator (#345)
- Supersets and same-muscle exercise substitution (#354)
- Per-exercise double progression. Gym weight keeps the 21-day cycle. (#356)

## Deferred

### Full program templating and block periodization

- **Decision:** Deferred, not rejected.
- **Why:** Weeks of work and the most dangerous migration in the codebase, while `weekly_template` is one fixed 7-day program. Double progression (#356) is the cheaper alternative.
- **Reopen if:** Reassess only after the cheaper wins have landed. The one named for this, double progression (#356), was not picked. (#357)

## Maintenance

Add to this when something is considered and dropped. A decision with no recorded reason gets made again.
