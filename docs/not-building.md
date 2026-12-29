# Not being built

What was considered and dropped, and why, so it is not argued again. Nothing here is a task.

## Out of scope for this app

### Social feed, following, workout sharing, leaderboards, challenges

- **Decision:** Rejected.
- **Why:** Needs a social graph and a server. No value for a single user.
- **Reopen if:** The app gets other users and a server. (#357)

### Cloud sync, multi-device, web app

- **Decision:** Rejected.
- **Why:** Needs a backend, which the architecture rules out. Automatic local backups and CSV export are the substitutes.
- **Reopen if:** A backend is accepted. (#357)

### Recovery or readiness scores

- **Decision:** Rejected.
- **Why:** A phone cannot measure HRV, resting heart rate, sleep stages and the like. A score from self-reported sliders would pose as a measurement. A soreness check-in labelled as a journal entry is fine.
- **Reopen if:** Real wearable data can be imported, see Health Connect. (#357)

### Apple Watch or Wear OS app

- **Decision:** Rejected.
- **Why:** Native Swift or Kotlin outside React Native, not realistic solo. The app is released for Android only.
- **Reopen if:** A second developer with native skills joins. (#357)

### AI photo or meal description logging

- **Decision:** Rejected.
- **Why:** Needs server-side inference. A bundled on-device model would be worse than typing.
- **Reopen if:** A small on-device model beats typing. (#357)

### Automatic meal plan generation

- **Decision:** Rejected.
- **Why:** Expensive to build well, and Eat This Much reviewers report repeating dishes by week 3 to 4. Manual planning and copy meal give the benefit.
- **Reopen if:** Manual planning with copy meal proves too slow. (#357)

### Bundled offline food database

- **Decision:** Rejected.
- **Why:** Cronometer data cannot be redistributed. An Open Food Facts dump is tens to hundreds of MB with no update channel. Scanned and saved products are stored on the phone instead.
- **Reopen if:** A small, updatable, redistributable dataset exists. (#357)

### Grocery delivery and account integrations (Instacart, Strava, MyFitnessPal)

- **Decision:** Rejected.
- **Why:** Partner APIs and OAuth mean accounts and a server.
- **Reopen if:** A backend is accepted. (#357)

### MEV/MRV volume prescriptions

- **Decision:** Rejected.
- **Why:** Population estimates presented with false precision. The app does not prescribe volume.
- **Reopen if:** The app can measure recoverable volume. (#357)

### Fasting timer, standalone step counting

- **Decision:** Rejected.
- **Why:** Low-value add-ons. Today already has a fasting check. A step count of our own would be worse than those of dedicated trackers.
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
- **Why:** No app action deletes a recipe, it is archived. Switching it on risks restoring existing backups.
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
- **Why:** Weeks of work and a risky migration, while `weekly_template` is one fixed 7-day program. The cheaper alternative, double progression (#356), was not picked.
- **Reopen if:** The 21-day cycle no longer gives enough progression. (#357)

## Maintenance

Add to this when something is considered and dropped. A decision with no recorded reason gets made again.
