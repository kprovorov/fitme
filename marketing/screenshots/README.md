# Fitme iOS marketing screenshots

## Captures

> [!IMPORTANT]
> The [App Store sets](app-store/README.md#localized-caption-composition) use six of the **ten Scenes** in the [run plan](#run-plan). The [capture workflow](#generating-the-screenshots) produces 150 Bare and 150 Framed screenshots. It leaves the Store and site exports alone. The **ten November scenes** below belong to the previous layout. After the first complete replacement, find them at the commit named by `collection.json`'s `previousCollection` and verify them against the [November manifest](capture-manifest-2026-11-21.json).

In the November collection, `iphone/` holds one set per App language, captured 2026-11-21: `en-US`, `uk-UA`, `es-ES`, `ca-ES`, `de-DE`, `fr-FR`, `it-IT`, `ja-JP`, `ko-KR`, `nl-NL`, `pl-PL`, `pt-BR`, `pt-PT`, `zh-Hans-CN` and `zh-Hant-TW`. Each set has the same ten scenes, and the matching `framed/` folders hold black Pro-style frames. Filenames describe the screen or state. The captures are 1206×2622; the framed PNGs are 1332×2748 with transparent backgrounds. The [capture manifest](capture-manifest-2026-11-21.json) lists every file with its SHA256, including the November App Store exports.

### November scenes

- Arnold generating a plan.
- Logging a set.
- A finished Workout with two PR trophies and a muscle map.
- Arnold changing a weight.
- Exercise progress.
- The next workout.
- The post-workout plan update.
- An exercise video and form tips.
- Workout history.
- Arnold's model picker.

These replace the earlier sets for two app updates: the new Library (ADR 0022), which changes exercise names and thumbnails in every scene and the redesigned exercise detail screen, and the new Profile button on Home.

### Locales

| Source folder | App language | Listing folder |
| ------------- | ------------ | -------------- |
| `en-US`       | `en`         | `en-US`        |
| `uk-UA`       | `uk`         | `uk`           |
| `es-ES`       | `es`         | `es-ES`        |
| `ca-ES`       | `ca`         | `ca`           |
| `de-DE`       | `de`         | `de-DE`        |
| `fr-FR`       | `fr`         | `fr-FR`        |
| `it-IT`       | `it`         | `it`           |
| `ja-JP`       | `ja`         | `ja`           |
| `ko-KR`       | `ko`         | `ko`           |
| `nl-NL`       | `nl`         | `nl-NL`        |
| `pl-PL`       | `pl`         | `pl`           |
| `pt-BR`       | `pt-BR`      | `pt-BR`        |
| `pt-PT`       | `pt-PT`      | `pt-PT`        |
| `zh-Hans-CN`  | `zh-Hans`    | `zh-Hans`      |
| `zh-Hant-TW`  | `zh-Hant`    | `zh-Hant`      |

### Device and build

- iPhone 18 Pro simulator, iOS 27.2, with a status-bar override: 9:41 (09:41 in 24-hour regions), full signal and a full battery.
- The Release build of this checkout. Its JavaScript bundle was rebuilt to carry the model picker fix (#697), so the picker shows all four models.
- The Polish finish scenes (`workout-summary-prs`, `next-workout`, `update-plan`) were recaptured with the plan update unit fix (#698) as well. Without it, "kg" wrapped onto a line of its own in Polish.
- Each locale was launched with its own `AppleLanguages` and `AppleLocale` (for example `pl-PL` / `pl_PL`), so dates and numbers follow that region. `en-US` uses US formatting.

### Demo data

> [!NOTE]
> This is a record of the 2026-11-21 capture, not instructions. Since then Covers and the Legacy Library are gone (ADR 0030): routines have no Cover, and there is no legacy bundle. `LIBRARY_V2_BUNDLE` is now `LIBRARY_BUNDLE`, and it names the `fitme-library` bundle. For the next capture, follow [How to reproduce](#how-to-reproduce) and the `refresh-marketing-screenshots` skill.

- A dedicated Clerk development account on a local database, seeded with `seed/seed.sql`.
- The seed has seven weeks of history with a weekly goal of 4, so History shows the chart and a streak.
- Plan and routine names were translated per locale after seeding.
- The local API and Arnold served the new Library from a bundle built from `fitme-library` (then `LIBRARY_V2_BUNDLE`). Covers came from the Legacy Library's bundle (then `LIBRARY_BUNDLE`), and media came from the Supabase `library` bucket.

### How each scene was made

- **Arnold scenes:** real model replies in each language. Arnold changed all four Upper A bench targets to 85 kg, and the database confirmed it each time.
- **PR scene:** the Workout's logged weights were raised in the database. The last set was then logged in the app and the workout finished there, so the trophies were awarded by the real finish.
- **Plan-update scene:** Barbell Squat was swapped for Front Squat in the app. The other sets were filled in the database, and the workout was finished in the app. "Keep plan as is" was chosen.

### Framing

The frames are drawn illustrations, not official device mockups. [`frame.py`](frame.py) draws the frame's three layers into [`frame/`](frame/): `base.png` under the screen, `screen-mask.png` (how much of each pixel the screen covers, its top-left corner at (63, 63)) and `overlay.png` over it (the Dynamic Island and a faint reflection on the glass). Rerun it only to change the frame (`python3 marketing/screenshots/frame.py marketing/screenshots/frame`, needs Pillow), and commit the layers with every Framed screenshot built again from its committed Bare one, their hashes in `collection.json` and [the app's intro images](#the-apps-intro-images).

The simulator draws its own Dynamic Island into some captures and not others, always in the same place (284×110 px, 42 px down). The frame's island sits exactly over it, a pixel larger on every side, so a Framed screenshot looks the same either way; `scripts/marketing-screenshots-frame.test.mjs` fails if it stops covering it. Before FIT-1448 the frame's island was wider and sat higher, so the simulator's showed under it. The November framed PNGs, the App Store sets and the site's exports in `apps/site/public/screens/` were made with that one.

`node scripts/marketing-screenshots.mjs frame` builds the Framed screenshots from the layers, in Node with no install, blending them as Pillow did. See [Framing and checking a run](#framing-and-checking-a-run).

The site's `apps/site/public/screens/` assets are separate exports: the framed `en-US` captures scaled to 776 px wide. `home.png` is `workout-tab` and `workout-exercise.png` is `bench-press`. `workout.png` is `workout-log-set` from the November collection (`collection.json`'s `previousCollection`), since no Scene shows the Workout screen yet. Re-export them from `framed/en-US/` when the scenes change.

### The app's intro images

The mobile app's onboarding intro shows three Scenes of the Framed screenshots, `bench-press`, `plan-detail` and `arnold-plan-proposal`, in every App language. It ships its own copies in `apps/mobile/assets/intro/`: the top of each Framed screenshot, the part the design shows, as a WebP 1128 px wide. `pnpm --filter @fitme/mobile intro-images` (`apps/mobile/scripts/intro-images.mjs`) makes them from `framed/` and the App languages in `selection.json`, and records in `apps/mobile/assets/intro/manifest.json` the sha256 of the screenshot each was made from. It reads the screenshots and never changes them.

**A refresh that changes any of these three Scenes has to run it** and commit the images with the screenshots. The mobile app's unit test (`apps/mobile/scripts/__tests__/intro-images.test.ts`) fails until it does, naming each outdated image and the command.

### November App Store sets

The November sets used `compose-app-store.py` to combine these framed captures with the existing captions for scenes 01–09 and a new subline naming all four models on scene 10. The [November manifest](capture-manifest-2026-11-21.json) records those 150 exports.

### Known limits

- Arnold's wording and exercise choices differ between languages; the screen states match.
- Long Japanese exercise names can break before a trailing long-vowel mark.
- Long exercise names are cut with "…" in the PR summary rows (German, Dutch, Polish) and in the progress header (Dutch, Polish). This is the app's own truncation.
- On the `next-workout` scene's Routine card, the "+2" muscle badge drops onto a line of its own in Ukrainian, German and Polish.

## Run plan

The automated capture (project "Automate localized iPhone marketing screenshots", ADR 0031) replaces the ten November scenes with ten Scenes of its own, each captured in every App language. [`selection.json`](selection.json) owns them:

- `scenes`: each Scene's stable id, which is also its filename, a description, and for the bench press and the four Exercise detail Scenes the Exercise slug it shows. Ids never reuse a November filename, so the first replacement shows as removals and additions.
- `languages`: one entry per App language. `folder` is the device language with its region (`ca-ES`, `zh-Hant-TW`): the folder under `iphone/` and `framed/` and the iOS language a capture launches in. `listingLocale` is the Store listing's code for the same language (`ca`, `zh-Hant`), a key of `apps/mobile/store.config.json`. The App language itself (`ca`, `zh-Hant`) is the key.

`node scripts/marketing-screenshots.mjs plan` prints the run plan as JSON: the chosen `scenes` and `languages`, one `captures` entry per pair (`scene`, `appLanguage`, `folder`, the `bare` and `framed` paths, `iphone/<folder>/<scene>.png` and `framed/<folder>/<scene>.png`), and `complete`, true only when every Scene in every App language is chosen (150 captures, 300 PNGs). `--scenes` takes Scene ids and `--languages` App language codes, comma-separated; an omitted or blank filter means all of its values, and both together select their cross product. A selection lists its captures in the full plan's order (App languages in Fitme's order, then Scenes in the config's), named exactly as in a full run. It's a dry run: no simulator, secret or network, and nothing is written.

The plan fails, printing every problem, on an unknown, misspelled, repeated or empty selector (a folder or Listing locale given as an App language names the App language meant), and on a config that doesn't match Fitme: an App language without a mapping (naming the entry it expects), a mapping for a language Fitme doesn't support, a folder iOS would resolve to another App language (`pt-BR` for `pt-PT`, `zh-Hans-TW` for `zh-Hant`), a Listing locale the Store listing hasn't got, or a folder or Listing locale two App languages share. A newly supported App language therefore fails every plan until it's mapped. The plan is also the list of entries later steps must find: the translated Scene content needs one entry per `captures` pair (a Scene in an App language), the Library data each listed Scene's `exerciseSlug` in each listed App language, and framing one Bare and one Framed screenshot at each pair's `bare` and `framed` paths. None keeps a list of its own, so a newly mapped App language is expected everywhere at once. `--scenes` or `--languages` given twice is refused rather than one silently replacing the other.

### Framing and checking a run

Both commands take the run plan's `--scenes`, `--languages` and `--config`, and `--root`, the directory holding `marketing/screenshots/` (the checkout by default), so they run against a capture run's output as well as the checkout. Neither needs a simulator, secret or network.

`frame` builds each planned pair's Framed screenshot from its Bare screenshot and writes it whole or not at all. A Bare screenshot must be an 8-bit greyscale, RGB or RGBA PNG without interlacing, exactly 1206×2622 portrait and fully opaque; anything else (another size, landscape, a translucent pixel, a file that isn't a PNG or doesn't decode) is refused and its Framed screenshot isn't written, since a capture is never resized or repaired. The same Bare screenshot always gives the same Framed pixels, and the same bytes with the same Node (its zlib); compare pixels, not hashes, across Node versions.

`check` validates the requested set and prints every pair, by Scene and App language, with each file's sha256 and its problems, as JSON (`captures`, `ok`, and `problems` for files that are no pair's); each problem is also printed as `<path>: <problem>`, and any problem exits 1. For each pair:

- Both files are there and decode; the Bare screenshot is 1206×2622 and opaque, and the Framed screenshot is 1332×2748 with an alpha channel.
- Every screen pixel away from the rounded corners and the island is the Bare screenshot's own, at (63, 63). A screen shifted by up to 4 px is named as such, and so is a screen showing another planned pair's Bare screenshot.
- The island and every pixel off the screen are the frame's own: the band, bezel, buttons and glass reflection, and a transparent exterior (alpha 0, whatever colour is under it).
- No two Bare screenshots of the requested set have the same pixels.

The Bare and Framed folders hold the collection and nothing else: a folder that isn't an App language's, or a file that isn't one of its Scenes' PNGs, fails the check. A selection doesn't check the collection's other pairs. The November captures aren't Scenes of the collection, so `check` fails on this checkout until the first complete replacement removes them.

### Running a capture

`run` takes the run plan's filters and `--config`, plus:

```sh
node scripts/marketing-screenshots.mjs run [--scenes a,b] [--languages x,y] \
  --out <dir> --provenance <file> [--attempt-timeout <seconds>] -- <command> [args…]
```

It runs every planned pair, in the plan's order, through the one-attempt command after `--`. The command is the Maestro driver on the trusted runner, or a controlled executable in tests. It's started without a shell. The command gets the runner's environment, including the private `SCREENSHOTS_*` values the driver needs. It also gets the following variables:

- `MARKETING_SCENE` and, for a Scene showing one Exercise, `MARKETING_EXERCISE_SLUG`.
- `MARKETING_APP_LANGUAGE`, and `MARKETING_FOLDER`, the device language with its region (`zh-Hant-TW`), and `MARKETING_REGION`.
- `MARKETING_ATTEMPT`, from 1 to 3.
- `MARKETING_ATTEMPT_DIR`, a new empty directory that is also its working directory. No other attempt sees it, and it's deleted once the attempt ends.

A successful attempt writes the Bare screenshot to `bare.png` in that directory and exits 0. A failed one exits non-zero, and may write one reason code alone on the first line of a file named `reason` there. The codes are `wrong-language`, `clipped`, `missing-media`, `missing-content`, `loading`, `overlay`, `unexpected-request`, `device-unavailable` and `app-crashed`. Any other text in that file is recorded as `unreported`, and a `reason` file fails the attempt whatever the exit code. The runner adds its own codes: `timed-out` (still running after `--attempt-timeout`, 900 s by default), `not-started`, `unreported` (non-zero exit with no code), `no-screenshot`, `invalid-screenshot` (with the validator's problems; see Framing and checking a run) and `duplicate` (the pixels of a pair captured earlier in the run, as a screen left over from the previous Scene or language would show). When the command exits or times out, its process group is killed, so nothing it started in that group outlives the attempt. A helper it moves into a group or session of its own is the command's to stop. A run stopped by `SIGINT`, `SIGTERM` or `SIGHUP` kills the running attempt's group and removes its directory first, then exits as the signal would (130 for Ctrl-C) with no manifest written. Nothing else the command prints or writes is read. Its output is discarded, so the driver can't leak debug output, a credential or a private file into the report.

A failed pair is retried at once in a fresh directory, at most three attempts in all. A captured pair is never captured again, and a pair that fails three times doesn't stop the others. A captured Bare screenshot is re-encoded, which drops any metadata chunk, then framed, and the Framed screenshot is checked against it as `check` checks a pair. Only then are both written to `--out` under `marketing/screenshots/iphone/<folder>/<scene>.png` and `marketing/screenshots/framed/<folder>/<scene>.png`, so `check --root <dir>` runs against the output as it is.

`--out` must be new or empty. Besides the pairs that passed, it gets `manifest.json`, which holds:

- `ok`, true only when every requested pair was captured, and `complete`, the plan's own: every Scene in every App language.
- `selection`: the Scene ids and App languages chosen.
- `provenance`: the `--provenance` file as given.
- `runner`: the Node version.
- `maxAttempts` and `counts`: planned, captured, failed and attempts.
- `captures`: one entry per pair, holding its Scene, its `exerciseSlug` (`null` for a Scene without one), App language, folder, region and `outcome`. Each attempt has its number, outcome and reason, plus the problems for an invalid or duplicate screenshot. The `bare` and `framed` paths have their sha256.
- `failures`: every failed pair by Scene, App language and folder, with its reasons in order.

The manifest has no timestamps, durations or absolute paths, so the same result gives the same manifest. The `--provenance` file is supplied by the workflow and is strict. It holds `sourceCommit`, the full commit hash; `device`, `fixtures` and `media`, short one-line labels with no `@`; and `tools`, tool names to versions. An unknown or missing key is refused. A file holding any `SCREENSHOTS_*` value is refused before the first attempt, and so is an `--out` that isn't empty. Should a manifest ever hold one, the run writes none, takes the pairs back out of `--out` and exits 1.

`run` exits 0 only when every pair was captured. When a pair fails three times, it prints one line per failed pair to stderr, as `<scene> in <App language> (<folder>): failed: <reasons>`, and exits 1. The pairs that passed and the manifest are still in `--out`, ready to download. A run whose manifest says `ok: false` never goes on to a pull request. A filtered run that captured every requested pair is `ok` but not `complete`, so the first replacement of the whole collection needs both.

### Staging a run

`stage` takes a successful run's output to review. It applies the run to the checkout's collection and stages exactly the paths that change in the Git index. Then it writes the review material outside the repository. It commits nothing and opens no pull request:

```sh
node scripts/marketing-screenshots.mjs stage --from <run output> --report <dir> [--root <checkout>]
```

`--from` is a `run --out` directory, outside the repository. It's checked again from its files, whatever its `manifest.json` says. The run must be `ok`, and its selection must give the plan its `captures` list in order. Every pair must be captured, and the output must hold its manifest and the requested pairs only. Each file must be the bytes the manifest hashed, with no PNG chunk but the image's, so no text or timestamp gets in. Every pair must pass the pair check, with no two the same image. A failed, incomplete, duplicate or unrequested output is refused with every problem, and nothing is staged. So is a manifest or report holding a private `SCREENSHOTS_*` value, an index that already holds staged changes, and screenshots that differ from HEAD.

What it stages depends on what the checkout tracks:

- **The first complete replacement.** Until the checkout holds exactly the collection, only a complete run is taken: every Scene in every App language, 150 pairs. Every tracked file under `iphone/` and `framed/` that isn't a collection path is removed: the November collection's 300 PNGs. The 300 new ones are added in the same change, and `collection.json` is created. Its `previousCollection` is the commit the replaced files stay in, so `git show <commit>:marketing/screenshots/framed/en-US/next-workout.png` still reads the Store listing compositor's inputs. The [November manifest](capture-manifest-2026-11-21.json) stays where it is.
- **A refresh.** Once the checkout holds exactly the collection, a complete or a filtered run is taken. So is a filtered run that brings every pair the collection is missing, with nothing outside it to remove: a new Scene's first run in every App language adds its 15 pairs and leaves the others alone. A pair counts as changed only when its decoded pixels differ, and only changed pairs are written, with their `collection.json` entries. A changed pair's file whose bytes HEAD already holds is left as it is: a Bare change hidden by the frame, for example, stages the Bare screenshot alone. A run that differs only in its provenance or its PNG bytes stages nothing. Its report says `changed: false`, and no pull request is needed.

`collection.json` is the collection's own record. It holds every pair's Scene, App language, folder and the sha256 of both files, plus the run it came from: `runs`, keyed by a hash of the run's provenance. It has no timestamps, so an unchanged pair never changes it.

Nothing outside `iphone/`, `framed/` and `collection.json` is touched: not the Store listing's sets in `app-store/`, the November manifest, the frame layers, the Scene content or the site's `apps/site/public/screens/` exports. After staging, it verifies the staged paths and those files' hashes. It also checks that the folders hold nothing outside the collection, that no two Bare screenshots of the collection have the same pixels, and that `collection.json` hashes its files. Every pair the run brought has passed the pair check already, and the rest are as HEAD has them. If anything is off, the checkout is put back as HEAD has it.

`--report` must be new or empty, and outside the repository. It gets `report.json` and `report.md`, a pull request body:

- the run's provenance and the commit it was compared with;
- the counts;
- each changed pair with how many pixels of its Bare and Framed screenshots differ, and the box holding them (GitHub's file view shows each changed image before and after);
- the added and removed files, grouped by folder.

The command prints `changed`, the counts and the number of staged paths as JSON. It exits 0 when it staged the run or found nothing to stage, and 1 when it refused.

`scripts/marketing-screenshots-stage.test.mjs` runs `run` and `stage` against temporary Git histories. By default it uses two Scenes in every App language, so CI stays fast. `MARKETING_STAGE_FULL=1 node --test scripts/marketing-screenshots-stage.test.mjs` runs the same tests on the real selection instead: the whole 150-pair replacement of the 300 November files, then the refreshes. It takes several minutes.

## Generating the screenshots

**Generate marketing screenshots** (`.github/workflows/marketing-screenshots.yml`) runs everything above on GitHub: **Actions → Generate marketing screenshots → Run workflow**, on `main`. Manual dispatch is its only trigger. It needs nothing on your machine and never signs in to or changes a real account.

- **Inputs.** Two dropdowns: `scenes` (`all`, or one Scene id) and `languages` (`all`, or one App language code), both `all` by default; both on `all` is the whole collection, 150 pairs. A dropdown takes one value, so a run is every Scene or one, in every App language or one. Its options are `selection.json`'s Scenes and the App languages in the [run plan](#run-plan)'s order: a Scene or App language added there goes into the workflow's options in the same pull request (`scripts/marketing-workflow.test.mjs` fails until it does).
- **The first run** must leave both on `all`: while `iphone/` and `framed/` hold anything but the collection (the November captures), only a complete run replaces them, and a filtered dispatch is refused at once rather than after hours of captures. Its pull request removes the November collection's 300 PNGs, adds the 300 new ones and creates `collection.json`.
- **A new Scene's first run** is that Scene in all App languages (`scenes: workout-tab`, `languages` on `all`). Until its pull request is merged, `check` reports its pairs missing, and any other filtered dispatch is refused.
- **Later runs** can be filtered: `scenes: plan-detail` refreshes one Scene in every App language, `languages: uk` every Scene in one, both together that one pair. Each image comes out exactly as a full run would make it, and only pairs whose pixels changed are staged.

### Following a run

1. **guard** checks the branch, filters and first replacement rule before reading any private inputs. It gives the other jobs the resolved list of Scenes and App languages. Every job checks out the same dispatch commit.
2. **build** checks the translated Scene content and verifies that the production bundle excludes capture modules. It builds the Release simulator app once using Xcode 27.2 and reports elapsed time every minute. The `marketing-capture-app` artifact contains just the app in a tar archive to preserve executable permissions and framework links. The job has no access to the private environment.
3. **Capture <language>** runs once per selected App language. GitHub schedules these jobs in parallel as macOS runners become available. Each restores the app, checks the iPhone 18 Pro and iOS 27.2 runtime, and prepares only its own pinned Library data and media. After dependency installation the job boots the simulator, sets its language and warms up Maestro. Each Scene gets up to three independent attempts of ten minutes each, with a fresh fixture server and a clean install. Each attempt rechecks the device settings even if warmup failed. The job timeout is 345 minutes.
4. **deliver** waits for every selected language to succeed. It combines the `marketing-language-<language>` artifacts in plan order, checks that their selections, commit and tool versions agree, and runs `stage` on the combined result. This checks file hashes, frames and duplicate pixels across languages. Download `marketing-screenshots` for the whole run and its manifest. Only this job can write to the repository. When images changed, it opens one review pull request against `main` from `marketing-screenshots/run-<run id>` with the before/after report.

Open **Capture <language> → Capture the screenshots** for live progress. Each line identifies the language, Scene number and name. The log shows attempts, elapsed time, failure codes and retries, with a heartbeat every minute during long attempts. After each Scene the job estimates its own remaining capture time from the average so far. If warmup fails, the first Scene retries device setup and early estimates can run high. The job summary lists captured pairs, attempts and failures. Locally, set `MARKETING_PROGRESS=1` for the same logs on stderr. Stdout stays JSON and the manifest stays deterministic.

**If a language fails**, the other jobs keep running and delivery is skipped. Its artifact contains the passing pairs and `manifest.json` when the runner finished. **Show the attempts' reasons** prints the sanitized driver log. Use **Re-run failed jobs** for a transient failure while the artifacts are available (14 days). This reuses the app and successful languages and replaces the failed languages' artifacts. A retry of a language job captures all its selected Scenes again. A code fix needs a new dispatch on the updated `main`.

Only the main-only `marketing-screenshots` environment supplies private inputs. Each language job passes `SCREENSHOTS_LIBRARY_TOKEN` to the fetch step alone and the athlete's email to the capture step alone. Delivery uses the email to check the staged report. The Library clone, snapshot and media cache stay in the runner's temp directory and are removed after the job. No private inputs or raw diagnostics go into artifacts.

Dispatches have separate artifacts and review branches. Starting one leaves earlier runs alone. The app, fixtures, validation and report use the dispatch commit. Just before committing, delivery fetches current `main` and carries the staged screenshots onto it so unrelated workflow edits made during capture stay intact. If the selection, collection manifest or either screenshot directory changed on `main`, delivery stops before pushing. The validated `marketing-screenshots` artifact is still available for review. Check the intervening changes before starting a new run.

The workflow never approves, merges or publishes anything. A pull request opened with the workflow's token starts no checks of its own. Close and reopen it to run them.

When the pull request changes `bench-press`, `plan-detail` or `arnold-plan-proposal`, check out its branch, run `pnpm --filter @fitme/mobile intro-images` and push the app's new intro images to it before merging (see [The app's intro images](#the-apps-intro-images)).

### The first replacement

1. Run the workflow on `main` with both inputs on `all`. After the shared build, follow the 15 language jobs as they capture ten Scenes each.
2. Open the pull request it links in the run's summary. Check that it removes exactly the November collection (300 files under `iphone/` and `framed/`), adds 300 files and `collection.json`, and touches nothing else (`app-store/`, the November manifest and `apps/site/public/screens/` unchanged).
3. Review the images: every Scene in every App language, in its language and region's units, with its content whole on screen. Look at the Framed screenshots too (transparent outside the frame, the screen at its place).
4. Close and reopen the pull request to run its checks, then approve and merge it by hand.

### Review evidence

- **Repeated pixels.** Run the same commit twice with the same selection, or a single Scene after a full run: the second run's `stage` stages nothing and its summary says no image changed (the comparison is by decoded pixels, not bytes). `apps/mobile/capture/README.md` (Repeatability) records the one known exception, a few pixels of iOS's Liquid Glass controls differing by at most 2 of 255 between launches.
- **Isolation.** Each run's log shows the production bundle check passing, and every attempt fails on any request no fixture answered or that the app tried to send off the machine (`unexpected-request`). The run refuses a provenance or manifest holding a `SCREENSHOTS_*` value, and `stage` refuses a record or report holding one, the athlete's email included. A dispatch on any other ref stops in the guard's first step, before the environment, a secret or the private Library is reached; the environment's branch rule refuses it as well.

`scripts/marketing-dispatch.test.mjs` covers the ref and selection checks over temporary Git histories, and `scripts/marketing-workflow.test.mjs` reads the workflow file for what it promises: dispatch only, main only, the Library token in the Library's fetch alone and the email in the capture and the staging's check alone, write access in the delivery job alone, only the simulator app and screenshot runs uploaded and nothing private cached. The success, failure and unchanged outcomes are `scripts/marketing-screenshots-run.test.mjs`' and `scripts/marketing-screenshots-stage.test.mjs`' (above), over controlled one-attempt commands.

## Library inputs

The Scenes show the real Library: names and text from the private `fitme-library` repository and its thumbnails and videos. [`library.json`](library.json) pins the revision they come from, a full commit id; changing it is the deliberate way to take a new Library into the screenshots.

`node scripts/marketing-library.mjs prepare --plan <plan.json> --source <fitme-library clone> --out <dir>` turns a run plan (the `plan` command's JSON) into a local snapshot:

- `--source` is a git clone of `fitme-library` holding the pinned revision, with Git LFS pointers only. Everything is read from that revision's objects, whatever is checked out.
- Each planned Scene with an `exerciseSlug` gets that Exercise's thumbnail and video. `--requests <file>` adds the Exercises other Scenes show, by slug: `{ "plan-detail": { "thumbnails": [...] }, "arnold-warmup": { "thumbnails": [...] } }`, each key a Scene of `selection.json`; a planned Scene that shows Exercises with none requested fails. The Library Scene needs none: its rows are each planned App language's first page (20 Exercises), worked out from the whole index at the revision, sorted as the in-memory Library sorts them, before anything is pruned.
- Every needed Exercise must exist at the revision and have English (the bundle requires it) and every planned App language's translation, a first-page Exercise included: the app would show English, so the snapshot refuses instead.
- Media is checked against the pinned Git LFS oid (sha256) and size. It comes from the cache (`--cache`, by default `~/.cache/fitme/marketing-library`), the clone's checked-out LFS content, or `--media-url`, the public `library` bucket (`<base>/<slug>/<oid>.<ext>`). The cache is keyed by oid, so verified bytes are reused across attempts, App languages and pins; a corrupt cached file is replaced.
- The downloader requests one file at a time. HTTP 429 pauses the queue and retries the same file with exponential backoff, waiting at least as long as `Retry-After` specifies. If the next delay would exceed two minutes of total waiting for that file, preparation stops without replacing the snapshot.
- `--out` gets `bundle.json` (the Library bundle's version 2 shape, pruned to the needed Exercises with English and the planned languages), `manifest.json` (the revision, each language's first page and total, each Scene's Exercises and every media file with its oid and size) and `media/`. `loadSnapshot` and `serveMedia` in the same script serve it: the app's thumbnail URLs on the render endpoint, at any `width` and `height`, and its object URLs, with `Range` support so the video seeks.

Missing slugs, translations or media, an unreadable translation, a malformed pointer, two pointers giving one oid different sizes and a digest mismatch fail with every problem listed, naming slugs, App languages, media kinds and short oids only, before anything is written. The snapshot and the cache hold private Library content: the command refuses either inside this repository (links resolved first, so a linked `--out` is written where it points) and a cache inside `--out`, which every run replaces, and neither belongs in a shared cache, a log or an artifact.

## Scene content

[`content/`](content/) holds what the captures show, apart from navigation and the app's own strings. Edit it there; no flow or fixture keeps a copy.

- [`content/training.json`](content/training.json) is the one fictional athlete, shared by every App language: Kirill Provorov's Profile, the Upper / Lower Split (muscle gain, intermediate, gym, four 60-minute days) with its four Routines of five different Exercises each, the `history`, the bench press Scene's state, the warmup's two Exercises and the Workout tab's own week (`workoutTab`). Exercises are Library slugs only, never Library text. Weights are in kg, each Exercise on its `load`'s metric increment. `units.regions` names the regions that train in another measurement system (`US`); every other region is metric. The `history` is the last full rotation, one finished Workout per Routine in the Plan's order (Thursday to Sunday before the capture), each after the one before it and after the Plan was made: a finish moves its Routine to the end of the rotation, so after a full one the Plan shows its Routines in their own order and Upper A is next. A Workout logged its Routine's targets except where its `results` say otherwise (Upper A's bench press: 80 kg × 8, 8, 7 and 6). `capturedAt` pins the capture instant, a Monday, and every timestamp is a fixed number of minutes before it; the open Upper A Workout starts after the last finish. `workoutTab` has a `capturedAt` of its own, the Saturday after, since on the shared Monday morning the tab's week would be empty: one more rotation that week (its Monday Workout is the one the bench press Scene has open), which leaves Upper A next again and makes the shared history last week's, and the Weekly streak, at most the whole weeks since the Plan was made.
- [`content/languages/`](content/languages/) holds one file per App language (`en.json`, `zh-Hant.json`): the Plan's name, each Routine's name by its key, and both Arnold Conversations (the User's `message` and Arnold's `reply`). Arnold's replies are short and never restate the cards beside them. The translations were written by an agent; a human reviews each change.

`scripts/marketing-content.mjs` reads and checks it. Its `loadSceneContent(capture, { email })` is the loader a capture uses: it takes a capture from the [run plan](#run-plan) (`scene`, `appLanguage`, `folder`) and the athlete's email, which comes from a GitHub Actions secret at run time and is never committed or printed, and answers a new, frozen snapshot of that Scene in that App language:

- `athlete`, `profile` and `units`: the athlete in the units of the folder's region. US English gets pounds and inches; every other region kilograms and centimetres.
- `plan`: the saved Plan as `GET /v1/plans/{id}` answers it, with Routine names in the App language and weights in the region's unit.
- `workouts`: the history's four finished Workouts as `GET /v1/workouts/{id}` answers them, oldest first, and for `bench-press` also the open Upper A Workout at its starting state, each Exercise with the `previous_sets` the API's rule gives (ADR 0025; a bodyweight set's weight `null`).
- `workoutExercise` (`bench-press` only): the bench press's `starting` state (set 1 logged), the set the Scene `logs` through the app (set 2), and the `expected` state after it: sets 1 and 2 logged, set 3 current, set 4 locked and the 120 s rest timer at 84 s (1:24).
- `conversation` (`arnold-plan-proposal` and `arnold-warmup`): the User's message, Arnold's reply and the tool calls behind the cards. The proposal is `propose_plan`'s new-Plan input built from the saved Plan, so the card and the Plan detail Scene show the same Plan. The warmup is two `show_exercises` calls with one slug each, so each draws its own Exercise card.
- `exerciseNotes`: none, in every Scene.
- `weeklyStreak` (`workout-tab` only): the Weekly streak in weeks. That Scene's `capturedAt` is its own, and its `workouts` go on with that week's four finished Workouts.

Every Scene shows the same athlete, Plan and history, the Workout tab's a week further on. The proposal Scene's athlete already has the saved Plan, which doesn't change the card. Ids are uuids derived from what they name, so every load, Scene and App language gives the same ids and bytes.

Pounds are the kilograms × 2.20462 rounded to the US increment of each load: 5 lbs for barbells, dumbbells and cables, 10 lbs for machines, and 1 lb for kettlebells, whose US bells keep their kg size (24 kg is 53 lbs). So the bench press is 180 lbs × 8 over Previous sets of 175 lbs. The check refuses a weight off its metric increment, one over the Public API's bound in pounds, and two weights of one Exercise that would meet or swap in pounds.

`node scripts/marketing-content.mjs check` checks the content against every capture of the full run plan, a selective run's included: a missing, extra or incomplete App language file, blank text, Routine names a language shares, a Conversation left in English, a Plan outside the Public API's bounds, a history out of the rotation's order or overlapping itself, or a `bench-press` Scene showing another Exercise all fail it, printing every problem. `show --scene <id> --language <code>` prints one snapshot as JSON, without the email.

## App Store upload

Each of the 15 Listing locales has six 1320×2868 RGB images in [`app-store/iphone-6.9/`](app-store/iphone-6.9/), starting with bench press. See [Making a Screenshot set](app-store/README.md#making-a-screenshot-set) for the Figma source, phone placement and visual review. Run `node scripts/app-store-screenshots.mjs check` to validate the exports. Release CI stages the numbered images for upload as described in [Staging for upload](app-store/README.md#staging-for-upload).

**Yes: EAS CLI 27.2.0 supports screenshot uploads from `apps/mobile/store.config.json`.** Verified 2026-11-01 for FIT-500 against the tagged source. Support and non-interactive ASC API-key auth arrived in [18.5.0](https://github.com/expo/eas-cli/blob/v27.2.0/CHANGELOG.md#1850---2026-04-02); [18.6.0](https://github.com/expo/eas-cli/blob/v27.2.0/CHANGELOG.md#1860---2026-04-10) fixed asset uploads stuck in `AWAITING_UPLOAD`. Use 18.6.0 or later for that fix; this investigation verifies 27.2.0 specifically. Release CI pins **27.2.0** in [`build-mobile.yml`](../../.github/workflows/build-mobile.yml); `eas.json`'s `>= 27.2.0` is only a minimum. The [web schema reference](https://docs.expo.dev/eas/metadata/schema/) currently omits screenshots; the [27.2.0 schema](https://github.com/expo/eas-cli/blob/v27.2.0/packages/eas-cli/schema/metadata-0.json#L319-L328) includes them, and [`createAppleTasks`](https://github.com/expo/eas-cli/blob/v27.2.0/packages/eas-cli/src/metadata/apple/tasks/index.ts) registers `ScreenshotsTask` for the [upload pipeline](https://github.com/expo/eas-cli/blob/v27.2.0/packages/eas-cli/src/metadata/upload.ts).

The config shape the CLI reads, merged into the existing locale objects (the paths below are examples, not approved assets; the release staging will write these entries from the folders, never by hand):

```json
{
  "configVersion": 0,
  "apple": {
    "info": {
      "en-US": {
        "screenshots": {
          "APP_IPHONE_67": [
            "../../marketing/screenshots/app-store/iphone-6.9/en-US/01.png"
          ]
        }
      },
      "uk": {
        "screenshots": {
          "APP_IPHONE_67": [
            "../../marketing/screenshots/app-store/iphone-6.9/uk/01.png"
          ]
        }
      }
    }
  }
}
```

Paths resolve from **`apps/mobile/`**, not the config file's directory. Thus the English example resolves to `marketing/screenshots/app-store/iphone-6.9/en-US/01.png` at the repo root. EAS `metadata:pull` instead writes images under `apps/mobile/store/apple/screenshot/<locale>/<display-type>/`; that private export directory stays gitignored. Commit approved exports in the separate App Store directory so the release checkout contains them; never stage a whole pull export.

Use **`APP_IPHONE_67`** for the 1320×2868 iPhone screenshots. CLI 27.2.0 [pins `@expo/apple-utils` 2.2.1](https://github.com/expo/eas-cli/blob/v27.2.0/packages/eas-cli/package.json#L47), whose [display-type enum](https://unpkg.com/@expo/apple-utils@2.2.1/ts-declarations/expo__app-store/app-store.d.ts) includes `APP_IPHONE_67` and no `APP_IPHONE_69`. [Apple's specifications](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/) accept 1320×2868 for this large iPhone display group and allow **1–10 images per device size and locale**, in PNG/JPG/JPEG format. The EAS schema accepts arbitrary display-type keys and string arrays: it does **not** validate the display type, count, file existence, dimensions or filename pattern. The screenshot task has no additional filename rule; it uses the basename, so keep basenames unique within each set and use numbered names to make the intended order clear.

The [27.2.0 screenshot task](https://github.com/expo/eas-cli/blob/v27.2.0/packages/eas-cli/src/metadata/apple/tasks/screenshots.ts) syncs each configured, nonempty locale/display-type set:

- Creates a set if missing. Keeps a **completed** remote screenshot when basename and byte size match; it does not compare image contents, so a same-size replacement needs a new filename.
- **Deletes existing screenshots in that set that it does not retain**, including same-name replacements with a different size or incomplete processing. Uploads new files, waits for processing, then reorders by the config array.
- A missing local file keeps an existing completed screenshot with that basename regardless of size. Otherwise it warns and skips the upload; deletions have already happened, so a successful push alone does not prove every image was uploaded.
- Unlisted locales/display types, absent screenshot fields, and empty objects/arrays are skipped. **An empty array does not clear a set.** Today's text-only config leaves screenshots untouched.

[`metadata:push`](https://github.com/expo/eas-cli/blob/v27.2.0/packages/eas-cli/src/commands/metadata/push.ts) passes `--non-interactive` through to [metadata authentication](https://github.com/expo/eas-cli/blob/v27.2.0/packages/eas-cli/src/metadata/auth.ts), which can retrieve the existing submission API key from EAS credentials. Screenshots use the same authenticated app context; no separate screenshot credential is required. Apple still requires metadata permissions: its [asset-management roles](https://developer.apple.com/help/app-store-connect/manage-app-information/manage-your-app-store-assets) are Account Holder, Admin, App Manager or Marketing. A Developer key that can upload builds alone is not proof of screenshot permission. This investigation does not inspect the stored key's role or test screenshot uploads against ASC.

**Release tags:** [Release run 41300472511](https://github.com/kprovorov/fitme/actions/runs/41300472511/job/124830211269) checked out `v2.4.1` (`87d55cd28c9c16da2ca6d568e8558b858158087d`); its listing push succeeded at **2026-11-01 11:19:03 UTC / 12:19:03 Madrid**. [The workflow checks out the release tag](https://github.com/kprovorov/fitme/blob/v2.4.1/.github/workflows/build-mobile.yml#L42-L45), so later screenshot commits cannot reach that version through its release CI, including a rebuild of the same tag; the Update App Store Screenshots workflow pushes `main`'s sets to a still-editable draft instead (see [Updating a pending release](app-store/README.md#updating-a-pending-release)). The [App Store screenshots shipped from the repo](https://linear.app/provorov/project/app-store-screenshots-shipped-from-the-repo-b89e8a9bd811) project defines the reusable contract; the approved image set and its intended release are supplied separately.

Verification: a scratch copy of the current listing with both blocks above passed AJV against the pinned schema; a non-string path was rejected. This proves the config shape only. [`metadata:lint`](https://github.com/expo/eas-cli/blob/v27.2.0/packages/eas-cli/src/commands/metadata/lint.ts) has no login context and is designed to avoid service calls, but no metadata command was run, per FIT-500's scope. No credentials or App Store Connect calls were used.

## How to reproduce

> [!NOTE]
> This is how the November collection was made. The Scenes come from the [Generate marketing screenshots](#generating-the-screenshots) workflow instead.

Use a Release simulator build with the local Public API and Arnold, a dedicated Clerk development user, and a local database seeded with `seed/seed.sql`. Translate the demo plan and routine text for the selected language. The committed fixture bundle holds made-up Exercises, so build a real bundle from `fitme-library` (`pnpm build <out>` in a checkout with Git LFS pointers only) and pass its absolute path to the API and Arnold as `LIBRARY_BUNDLE`. Point the API's `SUPABASE_URL` at the Supabase project whose public `library` bucket holds the media. The `refresh-marketing-screenshots` skill has the full steps. Capture with the device tooling at 3×, then run the framing command above. Never run the seed against production: it replaces the selected user's local workout, plan and profile data.
