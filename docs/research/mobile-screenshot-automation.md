# Automating Fitme’s multilingual iOS screenshots

Research note, 2026-12-12, checkout `2900649b`. The [November screenshots](../../marketing/screenshots/README.md#captures) are the historical reference. The data experiment below ran in Node. Simulator capture and CI are **proposed and untested**.

## Agreed scope, 2026-12-13

The [Linear project P-FIT-77](https://linear.app/provorov/project/automate-localized-iphone-marketing-screenshots-6181fa07be9c) holds the implementation specification and agreed testing coverage.

- Generate marketing screenshots on demand through **Run workflow** in GitHub Actions from `main` only. No automatic runs on pushes, pull requests or releases. Visual regression testing is outside this workflow.
- Use Maestro, an isolated Release simulator build and a local fixture server as described in [ADR 0031](../adr/0031-marketing-screenshots-use-an-isolated-simulator-build.md). Keep the content definitions independent of the platform.
- Capture iPhone 18 Pro on iOS 27.2 at 1206×2622 in dark mode with default text size, 9:41 local time, full signal and full battery. Use the existing black illustrated frame at 1332×2748.
- Produce [Bare screenshots and Framed screenshots](../../GLOSSARY.md#marketing-screenshots) only. Leave Store listing exports, captions, website images and publishing untouched.
- Render real app screens, navigation, charts and media using deterministic fictional data. Simulate authentication, subscriptions and service responses. Capture runs require no database or live AI.
- Repeating the same inputs should reproduce the same picture. Keep dates, clocks, workout timers, exercise video frames, training data and Arnold messages fixed.
- Open a PR with the changed images and a before/after comparison for human approval. The comparison helps the reviewer inspect marketing assets. It does not gate unrelated app changes.
- Require a successful full run for the first replacement. On approval, replace the 300 previous bare and framed images with the 270 new ones. Preserve the November manifest as history. Only after that replacement can a selective run update the collection.
- Fail a capture when required content is missing, clipped or outside the visible area. Never shrink fonts or change the app layout to make it fit. Retry each failed Scene and App language combination twice, resetting state each time. If any still fail, provide the successful pairs and a failure report as downloadable artifacts and open no PR.
- Pin a specific `fitme-library` commit. Download and cache the required media for that revision. Update the pin deliberately.

### Scenes and content

A full run covers nine [Scenes](../../GLOSSARY.md#marketing-screenshots) in all 15 App languages. That gives 135 Bare screenshots and 135 Framed screenshots. The Scene names below describe the requested content.

| Scene | What to show |
| --- | --- |
| Workout Session Exercise | Barbell Bench Press with the four sets below. Show the rest timer at 1:24 remaining out of 2:00, keyboard hidden and video paused at a recognizable point. |
| Plan detail | Upper / Lower Split, four days per week, muscle growth, intermediate, 60 minutes. Five distinct Exercises in each Routine. |
| Arnold builds a Plan | “Build me a 4-day gym plan to gain muscle. I have about an hour per workout.” Show Arnold's short introduction and the same Plan as a new Plan Proposal. Collapse the first Routine so all four Routine names can fit with the request. |
| Arnold suggests a warmup | “What's a good warmup before my upper body workout?” Show separate cards with thumbnails and badges for Arm Circles (Front & Back) and Band External Rotation. |
| Library | Top of the unfiltered list, no search. Preserve the app's natural order in each App language. |
| Exercise detail × 4 | One image each for Barbell Bent Over Row, Cable Bar Curl, Kettlebell Single Arm Row and Machine Pulldown. Use the initial scroll position, a chosen frame of each video, guide closed and no Exercise notes. |

- Keep one coherent athlete across Scenes. The simulated User is Kirill Provorov, with the supplied email held in a GitHub Actions secret and excluded from logs and committed configuration. Use fictional training data and no real Clerk account. Each Scene starts independently so running just one gives the same result as a full run.
- Keep shared training data and per-language content in separate version-controlled files, editable independently of the app and navigation flows. Handcraft and translate the User's messages and Arnold's replies. Render the real cards.
- Use pounds for US English and kilograms in the other current regions. Derive both from the same training data, rounded to realistic gym increments. Keep targets and results consistent across related Scenes.
- Default to all Scenes and all App languages. After the first replacement, optional comma-separated `scenes` and `languages` inputs select only the requested combinations. Update only those images. Require complete demo content for every supported App language, including newly added ones.

### Shared Plan and bench press targets

The four Routines in order are **Upper A — Chest & Back**, **Lower A — Quad Focus**, **Upper B — Shoulders & Arms** and **Lower B — Glutes & Hamstrings**. Translate the Plan and Routine names, User messages and Arnold replies for each App language.

| Set | Previous  | Logged result or target | State    |
| --- | --------- | ----------------------- | -------- |
| 1   | 80 kg × 8 | 82.5 kg × 8             | Logged   |
| 2   | 80 kg × 8 | 82.5 kg × 8             | Logged   |
| 3   | 80 kg × 7 | 82.5 kg × 8             | Current  |
| 4   | 80 kg × 6 | 82.5 kg × 8             | Inactive |

## Implementation notes

**Give each Scene a named starting state.** Build Fitme once per manual run. Maestro drives the last interactions and captures the real screens. A local fixture server supplies the training history, Library media and scripted Arnold Conversations.

The scope above records the interview decisions. The specific Exercise selections, code examples and tooling versions below are proposals to verify.

### Proposed Routine contents

These identifiers are from the private Library at `0dd4b350`. Each Routine has five Exercises in thumbnail order. Upper A and Upper B together include the four Exercise detail Scenes.

| Routine | Exercise slugs |
| --- | --- |
| Upper A | `barbell-bench-press`, `barbell-bent-over-row`, `dumbbell-incline-bench-press`, `machine-pulldown`, `cable-pec-fly` |
| Lower A | `barbell-squat`, `machine-leg-press`, `dumbbell-bulgarian-split-squat`, `machine-leg-extension`, `standing-calf-raise-machine` |
| Upper B | `dumbbell-seated-overhead-press`, `kettlebell-single-arm-row`, `dumbbell-lateral-raise`, `cable-bar-curl`, `cable-rope-pushdown` |
| Lower B | `barbell-romanian-deadlift`, `barbell-hip-thrust`, `seated-leg-curl`, `dumbbell-reverse-lunge`, `machine-hip-abduction` |

## What we can already reproduce

- I checked the [last manifest](../../marketing/screenshots/capture-manifest-2026-11-21.json) against the checkout. All 450 hashes and dimensions matched, scene order agreed with the [compositor](../../marketing/screenshots/compose-app-store.py), and the [listing check](../../scripts/app-store-screenshots.mjs) passed for 15 sets and 150 images.
- The [old SQL seed](../../marketing/screenshots/seed/seed.sql) deletes a user's data and writes to `workouts` and `workout_sessions.workout_id`. The [December migration](../../packages/supabase/supabase/migrations/20261203120000_routines_contract.sql) removed both. Keep database setup in [E2E](../../.github/workflows/e2e.yml) for testing real writes.
- **History works without a database.** I used the [real client](../../packages/api-client/src/client.ts) with [Fitme's in-memory API](../../apps/mobile/test-utils/fake-public-api.ts) outside Jest. At 09:41 UTC on 21 November 2026, 27 finished sessions starting 5 October, four per week then three, produced weekly counts `0, 4, 4, 4, 4, 4, 4, 3` and 11 November workouts through [weeklyGoalOverview](../../packages/core/src/weekly-goals.ts) and [monthlyTotals](../../packages/core/src/training-progress.ts). All 15 source tags resolved to distinct [App languages](../../packages/core/src/models.ts). I formatted the History heading and entry count in each [catalog](../../packages/i18n/src/index.ts). This tests the data and strings only.
- Two easy-to-miss gaps surfaced. The fake returned a zero streak until I set it to six. The [real service](../../packages/services/src/weekly-goals.ts) calculates it separately from the chart. The fake also returned 501 for [the minimum-version request](../../apps/mobile/hooks/queries/client-config.ts), which uses direct fetch. Serve that route explicitly and fail the run on unexpected requests, including ones the app tolerates.

## How to specify the content

Keep a typed Scene registry beside the [existing assets](../../marketing/screenshots/). Each entry names a starting state, route, final gesture if needed, expected visible result and output filename. For example, the following proposed input specifies the desired bench press state. The runner must reach that state through the existing screen and its interactions.

```yaml
scene: bench-press
sets: 4
logged: [1, 2]
expect:
  current: 3
  inactive: [4]
  restDurationSeconds: 120
  restRemainingSeconds: 84
```

### Constraints verified in the app and Library

- At private `fitme-library` commit `0dd4b350`, each of `barbell-bench-press`, `barbell-bent-over-row`, `cable-bar-curl`, `kettlebell-single-arm-row` and `machine-pulldown` has 15 files under `exercises/<slug>/locales/`. Use the same slugs across languages. Resolve names and descriptions from the pinned Library.
- Seed set 1, then log set 2 on the [Workout Session Exercise screen](../../apps/mobile/app/plans/%5BplanId%5D/routines/%5BroutineId%5D/sessions/%5BsessionId%5D/exercises/%5BexerciseId%5D/index.tsx) with a rest target. The logging callback starts the [countdown](../../apps/mobile/components/workout-sessions/rest-timer.tsx). Seeding both completed sets alone misses it. The [sets table](../../apps/mobile/components/views/workout-session-exercise-sets-table-view.tsx) locks set 4 while set 3 is unlogged.
- The [Plan detail rows](../../apps/mobile/components/plans/plan-routine-row.tsx) show up to five thumbnails. A longer Routine shows four and a count of the rest.
- For a new Plan use a [Plan Proposal](../adr/0027-arnold-changes-plans-through-plan-proposals.md). Its [first Routine starts expanded](../../apps/mobile/components/chat/cards/plan-proposal-card.tsx). A [saved Plan card](../../apps/mobile/components/chat/cards/plan-card.tsx) represents an existing Plan. An [Exercise card](../../apps/mobile/components/chat/cards/exercise-card.tsx) shows a single Exercise with badges or a list of multiple Exercises. Use separate single-Exercise results for individual cards.
- The [Library](../../packages/library-bundle/src/in-memory-library.ts) sorts by localized name. An authentic unfiltered list needs the correct first page for each App language. The [Exercise detail screen](../../apps/mobile/app/exercises/%5BexerciseSlug%5D/index.tsx) opens separately from its guide.
- The [release validator](../../scripts/app-store-screenshots.mjs) reads the Store listing directory and the [site](../../apps/site/components/home/hero.tsx) uses separate exports. The [existing compositor](../../marketing/screenshots/compose-app-store.py) still requires all ten November filenames. To recompose those older listing images, use the matching framed inputs from `2900649b`. Keep the [November manifest](../../marketing/screenshots/capture-manifest-2026-11-21.json) as a historical record of that checkout.

### Where to put the fixtures

1. **Run the data on the Mac.** Start a loopback-only Node process with the [fake API handlers](../../apps/mobile/test-utils/fake-public-api.ts) and a replay adapter for [eve session events](../../apps/mobile/test-utils/fake-arnold.ts). Point the simulator's API and Arnold URLs at it, following the [CI loopback setup](../../.github/workflows/e2e.yml). Before each launch, stop the previous app and reset the server to the chosen scene and locale. Serve a small startup record containing the route, clock and expected locale. Only the runner can select a predefined state. Avoid installing the Jest global fetch replacement in the app.
2. **Isolate the capture build.** Give the Release simulator build its own bundle ID. Use a build-time [Metro resolver](https://docs.expo.dev/guides/customizing-metro/#aliases) chained into [Fitme's config](../../apps/mobile/metro.config.js) for the startup adapter, simulated Clerk identity and local Pro state. Cover [providers](../../apps/mobile/components/providers.tsx), [auth hooks](../../apps/mobile/components/authenticated.tsx), [token lookup](../../apps/mobile/lib/public-api.ts) and [SDK initialization](../../apps/mobile/app/_layout.tsx). Keep navigation, typography, rendering and query code real. Disable telemetry, purchases and outbound requests. No production route, key or launch flag should enable this. Fail release CI if the capture modules appear in its bundle graph. [Expo public values are readable in the binary](https://docs.expo.dev/guides/environment-variables/).
3. **Control time and state.** Use a fixed timezone and pass the same instant to displayed timers and calendar calculations. [History](../../apps/mobile/components/views/history-month-overview.tsx) uses core helpers that default to today's date independently of [useNow](../../apps/mobile/hooks/use-now.ts). Leave network timeouts and animations running. Clear capture storage between scenes, including [cached exercises](../../apps/mobile/lib/library-cache.ts) and the [saved conversation](../../apps/mobile/lib/arnold-chat.ts). Set the status bar separately to 9:41, full signal and full battery.
4. **Separate content from UI strings.** Make the [locale table](../../marketing/screenshots/README.md#locales) machine-readable and check it against App languages, [native declarations](../../apps/mobile/app.json) and [catalogs](../../packages/i18n/src/index.ts). For example, `zh-Hant-TW` maps to the App language `zh-Hant`, while `uk-UA` maps to `uk`. Each language needs reviewed Plan and Routine names, prompts and replies. Keep the profile's measurement system explicit. Reject missing translations and fallback exercise names.
5. **Script Arnold Conversations.** Use the [proposal tests](../../apps/mobile/__tests__/arnold-plan-proposal-card.test.tsx) as a contract for the handcrafted tool events. This changes the [manual workflow](../../.agents/skills/refresh-marketing-screenshots/SKILL.md), which calls live models. Verify the proposed Plan, Exercise slugs and displayed units against the same athlete's data.
6. **Pin real media.** Prepare only the needed translated entries and media from a version of the [real Library](../../marketing/screenshots/README.md#how-to-reproduce). The [test Library](../../apps/mobile/test-utils/fake-exercises.ts) uses a dummy media host. Serve cached, hash-checked files locally with the right thumbnail sizes and video range support. Keep the private bundle and credentials out of Git and artifacts. Use a protected, read-only download during trusted runs. [Apple's guidelines §§2.3.2–3 and 2.3.9](https://developer.apple.com/app-store/review/guidelines/#accurate-metadata) cover paid features, real app usage, fictional accounts and rights to materials.

## Capture tooling

**Build one Release simulator app, relaunch it per locale with Maestro CLI and collect full-screen PNGs for review.** Start with GitHub Actions on `xcode-27`. Reuse the ad hoc signing and Release build from E2E, where the unsigned app stalled reading Clerk’s token cache. Pin Maestro to CI’s 2.11.0 for the first trial. The workflow records an iOS driver timeout with 2.12.0, and the mobile version file still says 1.39.0 (`.github/workflows/e2e.yml:175-219`, `apps/mobile/.maestro-version:1`).

The [November capture](../../marketing/screenshots/README.md#captures) provides the reference for the bare and framed dimensions. The 1320×2868 Store listing exports belong to a separate process.

### Set the language and region at launch

**Maestro’s device locale option misses two Fitme languages.** [Maestro documents `--device-locale`](https://docs.maestro.dev/maestro-flows/flow-control-and-logic/test-in-different-locales) for `start-device` and `cloud`. It changes system settings and is unavailable on `maestro test`. The [documented iOS list](https://docs.maestro.dev/maestro-flows/flow-control-and-logic/test-in-different-locales/locales-supported-by-maestro) and [2.11.0 iOS parser](https://github.com/mobile-dev-inc/Maestro/blob/cli-2.11.0/maestro-client/src/main/java/maestro/device/locale/IosLocale.kt#L8-L123) include `pt-BR`, `zh-Hans` and `zh-Hant`, but omit `ca-ES` and `pt-PT`. Both are required (`marketing/screenshots/README.md:24-40`).

Instead, use [Flow parameters](https://docs.maestro.dev/maestro-flows/flow-control-and-logic/parameters-and-constants) to supply two strings to [`launchApp.arguments`](https://docs.maestro.dev/reference/commands-available/launchapp). For Polish, try `AppleLanguages: "(pl-PL)"` and `AppleLocale: "pl_PL"`, following the previous capture (`marketing/screenshots/README.md:44-47`). Leave the default restart enabled. Maestro 2.11.0 [prefixes string keys with a dash](https://github.com/mobile-dev-inc/Maestro/blob/cli-2.11.0/maestro-ios-driver/src/main/kotlin/util/IOSLaunchArguments.kt#L5-L20), [converts the argument map](https://github.com/mobile-dev-inc/Maestro/blob/cli-2.11.0/maestro-ios-driver/src/main/kotlin/device/SimctlIOSDevice.kt#L89-L99) and [passes the pairs to the simulator launch](https://github.com/mobile-dev-inc/Maestro/blob/cli-2.11.0/maestro-ios-driver/src/main/kotlin/util/LocalSimulatorUtils.kt#L323-L337). This bypasses the device locale list. [fastlane’s Swift helper](https://github.com/fastlane/fastlane/blob/master/snapshot/lib/assets/SnapshotHelper.swift#L93-L125) uses the same native preference keys.

Check **both** language and formatting on every launch. [Expo SDK 58’s iOS code](https://github.com/expo/expo/blob/sdk-58/packages/expo-localization/ios/LocalizationModule.swift#L144-L159) reads language tags from preferred languages and the region from the current locale. [Expo says these results stay fixed while the iOS app runs](https://docs.expo.dev/versions/latest/sdk/localization/). Fitme resolves the App language from those tags and reads region and 24-hour time separately (`apps/mobile/lib/i18n.ts:41-61`). A translated heading alone cannot establish that the date, decimal separator and clock are right.

[Apple distinguishes app language and region from device-wide settings](https://developer.apple.com/documentation/xcode/testing-localizations-when-running-your-app). Treat launch arguments as app-scoped. Check the status bar and any system-owned UI separately. Reproduce the previous fixed time, signal and battery (`marketing/screenshots/README.md:44`). If a scene needs localized system UI, verify it on a simulator configured for that language.

### Capture the intended moment

Use stable element IDs for navigation and a localized assertion for the scene. [`extendedWaitUntil`](https://docs.maestro.dev/reference/commands-available/extendedwaituntil) fails when its visibility condition times out. [`waitForAnimationToEnd`](https://docs.maestro.dev/reference/commands-available/waitforanimationtoend) succeeds even on timeout. Use the latter only to let transitions settle. For the exercise video, pause at a known frame and wait for evidence the frame loaded. For Arnold, hold the intended message state until capture. The last run used live replies whose wording and exercise choices varied (`marketing/screenshots/README.md:61-65,83-86`).

Use [`takeScreenshot`](https://docs.maestro.dev/reference/commands-available/takescreenshot) with a scene name, no extension and no crop. [The command requests an uncompressed capture](https://github.com/mobile-dev-inc/Maestro/blob/cli-2.11.0/maestro-orchestra/src/main/java/maestro/orchestra/Orchestra.kt#L1122-L1143) and [the iOS handler returns the main screen’s PNG representation](https://github.com/mobile-dev-inc/Maestro/blob/cli-2.11.0/maestro-ios-xctest-runner/maestro-driver-iosUITests/Routes/Handlers/ScreenshotHandler.swift#L12-L22). Give each attempt a fresh [`--test-output-dir`](https://github.com/mobile-dev-inc/Maestro/blob/cli-2.11.0/maestro-cli/src/main/java/maestro/cli/command/TestCommand.kt#L144-L147). Collect only named captures from the Flow’s `takeScreenshot` folder. Reject missing, duplicate or unexpected scenes and wrong dimensions before assembling a review set.

Here is a proposed Library flow after the runner has selected the Scene. The capture build would put the readiness ID on a real visible view after the correct data, locale, fonts and Exercise thumbnails have rendered. The runner supplies an escaped expected heading from the target catalog.

```yaml
appId: com.fitmeproject.ios.screenshots
---
- launchApp:
    clearState: true
    arguments:
      AppleLanguages: "(${LANGUAGE_TAG})"
      AppleLocale: "${APPLE_LOCALE}"
- extendedWaitUntil:
    visible:
      id: "capture-ready-library"
    timeout: 20000
- waitForAnimationToEnd
- assertVisible:
    text: "${LIBRARY_HEADING}"
- takeScreenshot: library
```

For media, wait for [image display](https://docs.expo.dev/versions/latest/sdk/image/#ondisplay) and [first frame](https://docs.expo.dev/versions/latest/sdk/video/#onfirstframerender) events. Verify the paused frame separately after seeking. [ExerciseImage](../../apps/mobile/components/exercises/exercise-image.tsx) keeps its placeholder mounted beneath the picture, so checking that it disappeared would fail even on a good capture.

## GitHub Actions and review

[GitHub’s hosted runners](https://docs.github.com/en/actions/reference/runners/github-hosted-runners) offer an arm64 `xcode-27` VM. Its [published image](https://github.com/actions/runner-images/blob/c0ba054dfb3d1a8c4d74e4b0e854bf8b92173b09/images/macos/xcode-27-arm64-Readme.md#L158-L197) lists the previous iPhone 18 Pro on iOS 27.2 and Xcode 27.2, with 27.1 the default. The [`macos-26` image](https://github.com/actions/runner-images/blob/c0ba054dfb3d1a8c4d74e4b0e854bf8b92173b09/images/macos/macos-26-arm64-Readme.md#L225-L227) lists iOS 26 runtimes. Select Xcode explicitly and fail if the exact device and runtime are unavailable. [Images change weekly](https://github.com/actions/runner-images#image-releases). E2E’s fallback to any available iPhone risks changing every frame (`.github/workflows/e2e.yml:11,229-246`).

1. **Trigger.** Use [manual dispatch](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#onworkflow_dispatch) only. Restrict private inputs to a protected environment allowing only the `main` branch. Check the branch and validate selectors before capture. Record the source commit with the run.
2. **Capture.** Build once and run languages serially at first. [E2E](../../.github/workflows/e2e.yml) reports 30–50 minutes for its build alone. Measure the new job before splitting by language. Allow three attempts per requested pair. Check required content and its visible bounds after rendering, including all four Routine names on the proposal and all four sets above the floating timer. Record commit, runtime, device, tools, fixture and media versions, actual language and region, hashes and failed attempts.
3. **Frame.** Run `node scripts/marketing-screenshots.mjs frame` on each 1206×2622 Bare screenshot, through the frame [frame.py](../../marketing/screenshots/frame.py) draws. Require a matching transparent 1332×2748 Framed screenshot with the same filename. Keep the native pixels unchanged inside the frame apart from the rounded corners and island.
4. **Review.** Verify every requested pair and reject missing, duplicate or unexpected files. On failure, finish the other requested captures, upload successful pairs and a sanitized failure report and fail the run without opening a PR. On success with changes, open one PR with changed pairs in `marketing/screenshots/iphone/` and `marketing/screenshots/framed/`. Show before and after for each change, distinguishing additions and removals. Review clipping, wrong content, missing media, keyboard and overlays. Do not run Store listing composition or publishing.
5. **Protect inputs.** Exclude binaries, raw logs, credentials and private inputs from the PR and any workflow artifacts. [Anyone signed in with repo read access](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/download-workflow-artifacts) can download artifacts.

## When to switch tools

- **XCUITest and fastlane snapshot** are the fallback if Maestro cannot reliably launch or capture a native scene. Apple exposes [launch arguments](https://developer.apple.com/documentation/xcuiautomation/xcuiapplication/launcharguments) and [screen and element screenshots](https://developer.apple.com/documentation/xcuiautomation/xcuiscreenshot). [snapshot](https://docs.fastlane.tools/getting-started/ios/screenshots/) adds device and language runs and an HTML gallery. Its UI test target, scheme and helper would need to survive Fitme’s clean Expo prebuild (`.gitignore:15`, `.github/workflows/e2e.yml:184-185`).
- **EAS Workflows** can [run Maestro against a simulator build ID, pin Maestro and select an available device](https://docs.expo.dev/eas/workflows/pre-packaged-jobs/#maestro). Use a dedicated [Release simulator profile](https://docs.expo.dev/eas/json/) if moving there. Fitme’s `e2e-simulator` enables the development client, which selects Debug by default (`apps/mobile/eas.json:33-45`). First verify the exact runtime and PNG retrieval there.

## How to verify repeatability

Run the same selection twice on the same commit, switching App languages between attempts. Include Catalan, both Portuguese variants and both Chinese scripts. Check the displayed units, localized names, timer, status bar and 1206×2622 geometry. Compare decoded pixels across repeats, investigate any change and verify a deliberately wrong language or missing card fails. Check that running one Scene alone produces the same pair as the full run. Measure total runtime and retry rate on a full manual run.
