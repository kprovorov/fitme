# Can the Library API and `fitme-exercises` go?

> The removal landed in the project "Drop Covers and delete the Legacy Library" (ADR 0030), completed 2026-12-12.

Research note, 2026-12-10. Question: Covers are no longer shown anywhere, so can the Library API (`apps/library`, `library.fitmeproject.com`) be deprecated, and with it the private `kprovorov/fitme-exercises` repo that publishes the Legacy Library (`library.json`)?

Repo facts are cited as `path:line` at commit `3ba4129a`. Production facts come from read-only reads on 2026-12-10:

- the public `GET https://api.fitmeproject.com/v1/client-config`;
- Vercel runtime logs for `fitme-library` (team `provorovcom`);
- Sentry traces for `fitme-library` (org `provorovdev`);
- EAS's production build list;
- one aggregate `select` on the hosted Supabase project;
- `gh api` reads of `fitme-exercises` and `fitme-library`;
- Linear searches.

Anything I couldn't check is marked **(unverified)**, and anything I reasoned out rather than read is marked **(inferred)**. Private content (Cover ids, slug lists, User ids) is left out on purpose, since this repo is public. Only counts appear here.

## TL;DR

"The Legacy Library" is five separate things, and they have different answers:

| # | Thing | Can it go now? | Why |
| --- | --- | --- | --- |
| 1 | **The Library API service** (`apps/library`, the `fitme-library` Vercel project, `library.fitmeproject.com`) | **Yes, after a small client clean-up** | No supported build calls it. The gate is 2.11.0, and 2.11.x never mounts `useCovers`. Only gated 2.6.1–2.10.0 builds still call `GET /covers`. Without it, no supported build loses anything: 2.8–2.10 show no Cover, and 2.6–2.7 (behind the gate) would also lose their Exercises. |
| 2 | **The `library.json` blob and the Library index** that the Public API, MCP and Arnold load | **Not yet** | Every Plan create, whole-Plan save, MCP `create_plan`/`update_plan` with Routines and Arnold `propose_plan` (new Plan, or a change adding a Routine) loads the index to pick Covers. If the index can't load, the write is refused. Deleting the blob today breaks Plan writes. |
| 3 | **The `fitme-exercises` repo** | **Partially.** Archiving is unblocked now. Deleting waits for the blob to go (step 9). | Its only live output is `library.json` plus the 23 Cover images in `exercise-media`. Archiving it stops releases but leaves the published blob in place. The real dependency is the blob, not the repo. |
| 4 | **The `exercise-media` bucket** | **After (1)** | Only the Library API builds URLs on it. No stored slug is a Legacy-only slug any more. |
| 5 | **Covers themselves** (`routines.cover`, the `/v1` `cover` field, `pickCovers`) | **Owner's decision.** It reverses ADR 0014's last consequence. | 338 of 344 Routines hold a Cover id that nothing displays. |

**Verdict: partially.** The Library API service can be removed now, after a client-side clean-up. `fitme-exercises` and the `library.json` blob can't go until the writers stop picking Covers from the Library index. Recommended path: option (a), stop assigning Covers. `cover` stays in `/v1` as always-`null` for new Routines. That's within today's contract.

**Biggest surprise: Plan writes are hard-coupled to a Library nobody reads.** An unloadable `library.json` answers 503 `library_unavailable` on `POST`/`PUT /v1/plans`. The same failure refuses MCP Plan writes and Arnold proposals. The only reason is to pick a decorative id that no screen shows.

## 1. Is Cover unused by every client?

### 1.1 Current code (verified)

- **Mobile:** `useCovers` is defined at `apps/mobile/hooks/queries/library.ts:440`, but nothing in `apps/mobile` imports it outside tests (grep, excluding `__tests__`/`test-utils`). It's the only caller of `getLibrary().covers()` (`hooks/queries/library.ts:445`). `getLibrary` (`apps/mobile/lib/library.ts:26`) and the MMKV copy `library.covers` (`lib/library-cache.ts:26`, `:197-212`) are dead code with it. No mobile file reads a Routine's `cover`: the only matches are comments at `lib/plan-draft.ts:435` and `:541`.
- **Other mobile imports from `@fitme/library-sdk`:**
  - `exerciseNameFromSlug`, at `components/chat/cards/exercise-card.tsx:1` and `hooks/queries/library.ts:6`;
  - the error classes `LibraryInvalidRequestError`, `LibraryRateLimitedError` and `LibraryUnauthorizedError`, at `hooks/queries/library.ts:7-9`, used by the Covers retry `retryCoversOnce` (`:208`);
  - the `Cover` type, at `hooks/queries/library.ts:11` and `lib/library-cache.ts:3`.
- **Web:** no use of `cover`, `library-sdk` or `EXPO_PUBLIC_LIBRARY_URL` in `apps/web` (grep).
- **MCP:** imports only `exerciseNameFromSlug` from `@fitme/library-sdk` (`apps/mcp/src/tools/library.ts:9`; `apps/mcp/package.json:21`).

### 1.2 Which build stopped showing Covers (verified)

Covers came in with FIT-456, `3264c35e` (2026-10-31), first shipped in v2.4.0. They left with FIT-957, `087a0385` (2026-12-01): "Covers, the muscle-group badges and Preview leave the card." That change first shipped in **v2.11.0**.

What each tag does with the Library API (`git grep "getLibrary()\.<method>"` per tag, non-test code):

| Builds | Library API calls |
| --- | --- |
| v2.2.0 | `list`, `get`, `lookup` (Exercises) |
| v2.6.1, v2.7.2 | `covers`, `list`, `get` |
| v2.8.0, v2.9.0 | `covers` only |
| v2.10.0 | `covers` only, mounted by `workout-carousel-card.tsx:86` |
| **v2.11.0, v2.11.1** | **none**: `useCovers` is defined but has no caller |

EAS build numbers (production iOS build list): 88 = 2.6.1, 90 = 2.7.2, 91 = 2.8.0, 92 = 2.9.0, 93 = 2.10.0, 94 = 2.11.0, 95 = 2.11.1.

### 1.3 The gate (verified)

- `GET /v1/client-config` answers `{"minimumVersion":{"android":"2.11.0","ios":"2.11.0","web":"2.11.0"}}`.
- The commit dropping the old Workout names from `/v1` (`a1e1461e`, FIT-1027, 2026-12-09) also says "the minimum app version 2.11.0 cut off every build reading the old names".
- `docs/agents/secrets.md:82` still says `MIN_APP_VERSION` is `2.2.0`. **That's stale.**
- The gate has been in every build since v2.0.0 (`e891023f`, FIT-106). The first tag with a Library client is v2.1.0 (`apps/mobile/lib/exercise-library.ts`, the pre-rename name). v1.7.1 and v2.0.0 have none (`git grep` per tag). So every build that ever called the Library API can be gated.

### 1.4 Traffic (verified)

- **Vercel**, `fitme-library` production, runtime logs grouped by path, for the last 7 days or as much as the plan retains. These are counts of log records, not requests: `/` 153, **`/covers` 48**, `/robots.txt` 13, `/favicon.ico` 10, `/sitemap.xml` 9. No `/exercises*` path appears here, nor in Sentry's 14-day transaction list, whose only route is `GET /covers`.
- **Sentry**, `fitme-library`, `GET /covers` transactions over 30 days, by user agent. The counts are sampled: every one is a multiple of 5, consistent with the 0.2 production trace rate.
  - Every caller is `FitmeProject/88` to `/93` (2.6.1–2.10.0), plus a single `node` agent on 2026-11-12 (**unidentified**).
  - There's no build 94 or 95, so no 2.11.x build.
  - About 11 distinct Users.
  - The latest call is build 93 at 2026-12-08T22:42Z, answered 304.
- **Inferred:** the 2026-12-08 calls may predate the gate's raise to 2.11.0. I don't know exactly when it was raised, only that the commit citing it is dated 2026-12-09.
- **Inferred:** even after the raise, a gated 2.10.0 still calls `/covers` once per launch. The app renders while the launch check is in flight (AGENTS.md, Minimum version gate), so Home mounts and fires `useCovers` before the update screen replaces it.

### 1.5 What old builds do if `library.fitmeproject.com` goes (inferred from the code at each tag)

- **2.8–2.10:** `useCovers` "never waits" and keeps the last list on failure (`hooks/queries/library.ts:434-438`). The card shows no Cover, or the cached one. Nothing breaks, and these builds are behind the gate anyway.
- **2.6–2.7:** these also read Exercises from it, so their Library tab would fail. They're behind the gate.
- **No value of `MIN_APP_VERSION` needs to change.** 2.11.0 already excludes every caller.

## 2. Every reader of the Legacy Library

### 2.1 Runtime: the Library index (`library.json` v1, Covers only)

| Reader | Path | What happens when the bundle is gone |
| --- | --- | --- |
| Public API, index | `apps/api/src/library.ts:4-33` (`libraryIndexFromEnv` over `libraryBundleSource`), `create-app.ts:88` | — |
| Public API, `POST /v1/plans` | `routes/plans.ts:599` → `checkSlugsAndPickCovers` → `library.ts:133-137` | `index.lookup([])` is `unavailable` → **503 `library_unavailable`**, nothing written |
| Public API, `PUT /v1/plans/{id}` | `routes/plans.ts:641` → `checkSlugsForCovers` | Same, on **every** whole-Plan save, even one that adds no Routine |
| MCP, index | `apps/mcp/src/library.ts:80-84`, `create-app.ts:104` | — |
| MCP, `create_plan` / `update_plan` with `routines` | `tools/library.ts:87-90` (`requireKnownSlugs`) | "Library unavailable, try again." tool error |
| Arnold, index | `agent/lib/library-index.ts:18-20` | — |
| Arnold, `propose_plan` approval policy | `agent/lib/plan-proposals.ts:661` (in `checkNewPlan`, from `:620`), `:755` (a change that adds a Routine) | Refused with `LIBRARY_INDEX_UNAVAILABLE`, no card shown |
| Arnold, `propose_plan` on Accept | `agent/tools/propose_plan.ts:45` (new Plan), `:158` (only when a Routine is added) via `agent/lib/covers.ts:39` | Tool error, the "not saved" card |

Each loader reports the failed load to Sentry (`@fitme/library-bundle/library-index`). Production reads `library.json` from the shared Blob store over `BLOB_STORE_ID`. The same store holds `fitme-library`'s `exercises.json`, so **delete the blob, never the store**.

### 2.2 Build, tooling and config

- **`apps/library` itself**, and its build: `apps/library/turbo.json` (uncached build; Blob env passed through), `knip.jsonc:59`, `package.json:16` (`dev:library`), `t3.json:81`, `.zed/tasks.json:80`.
- **`scripts/with-dev-env.sh:29`** lists the `Library` Infisical folder, and the comment at `:8` uses it for `clerk:check`. **Unverified** whether `clerk:check` needs anything from `/Library`.
- **`scripts/sim-loop.mjs:958`** maps `EXPO_PUBLIC_LIBRARY_URL`.
- **`.github/workflows/e2e.yml:191`, `:228`** build the app with `EXPO_PUBLIC_LIBRARY_URL`.
- **`.github/workflows/library-api.yml`** is the whole contract workflow.
- **`.github/workflows/public-api.yml:19`** path-filters `apps/library/fixtures/**`, because the index's fixture lives there.
- **`.github/oasdiff/check-api-breaking.sh`** comments `:4`, `:7`, `:49` and `:69`, and the allowlist header, refer to `apps/library` as the process reference. Move that text to `apps/api`.
- **`.github/risk-paths.yml:68-69`, `:84-85`.**
- **The fixture is a cross-package import.** `packages/library-bundle/src/source.ts:10` imports `apps/library/fixtures/library.json`, which is the non-production index source. So does the test `src/__tests__/fixture-v2.test.ts:3`. **`apps/library` can't be deleted before the fixture moves or the index readers go.**
- **`@fitme/library-bundle` root export** (the v1 `LibraryBundle` schema, `src/schema.ts`) is imported only by `apps/library`. The other v1 exports are `./library-index` and `./source`.
- **`@fitme/library-sdk`:** the package is the Covers client, plus `exerciseNameFromSlug` (MCP and mobile).
- **`@fitme/core` legacy lists:**
  - `legacyMuscleGroups`/`legacyEquipment` are read by `apps/library`, `packages/library-bundle/src/schema.ts`, `library-sdk/src/types.ts`, the three Cover pickers and `core/src/covers.ts`.
  - **Mobile's `components/muscle-map.tsx` uses `LegacyMuscleGroup` as its region ids, and `lib/choices.ts` labels both lists.** Those have nothing to do with the Library API, so legacy-list removal is its own task.
- **Env names:**
  - `apps/library`: `LIBRARY_BUNDLE`, `BLOB_STORE_ID`, `SUPABASE_URL`, `CLERK_JWT_KEY_PRODUCTION`/`_DEVELOPMENT`, `UPSTASH_*`, `SENTRY_*`.
  - `api`/`mcp`/`arnold` (index source only): `LIBRARY_BUNDLE`.
  - mobile and EAS: `EXPO_PUBLIC_LIBRARY_URL`.
  - Infisical folder `/Library` and its sync `library-sync` (`docs/agents/secrets.md:15`). That section also says all 10 Infisical syncs are used, so removing `library-sync` frees one, for example for `apps/jobs`.
- **Vercel:** `fitme-library` builds on every `main` push, with no `ignoreCommand` (`docs/agents/secrets.md:35`). Its build fails in production without the `library.json` blob. **Remove the project before the blob**, or every `main` push makes a failed deployment.

### 2.3 Docs that describe it

- AGENTS.md: the `apps/library`, `library-sdk` and `library-bundle` sections, and the mobile `lib/library.ts` / `useCovers` lines.
- `GLOSSARY.md:61` (Cover), `:67` (Legacy Library), `:69` (Library API).
- ADR 0007 and ADR 0008 (already "partly superseded"), ADR 0010, ADR 0014 (`:25`), ADR 0018 (exercise slugs), ADR 0022 (`:37`, `:55`: "The Library API, `fitme-exercises`, the legacy lists and catalog entries, and the Legacy Library's index go once Covers have moved or gone").
- Skills: `refresh-marketing-screenshots`, `write-swift` and `verify-workout-session-exclusivity/VALIDATION.md` mention it.
- `docs/agents/issue-tracker.md` (the `exercises` label), `secrets.md`.

**Stale docs found:**

- `docs/agents/secrets.md:82` says `MIN_APP_VERSION` is 2.2.0; it's 2.11.0.
- The private repo's docs call `exercise-media` private, but the bucket is `public = true` (`storage.buckets` read).
- AGENTS.md still describes old slugs resolving through `replaced_slugs`. Production's v2 bundle dropped the map in FIT-761 (`fitme-library` commit "drop the slug map from the bundle", 2026-11-24). Only the committed fixture keeps it.

## 3. `fitme-exercises` vs `fitme-library`

From `gh api` reads on 2026-12-10:

- **`fitme-exercises`:**
  - Last push 2026-11-13. Not archived.
  - 77 Exercises and **23 Covers** (`covers/<id>/`).
  - Workflows `ci.yml` and `release.yml`. Each `main` push validates, uploads new media to `exercise-media` over S3, publishes `library.json` to Blob, and POSTs a deploy hook that rebuilds `apps/library` (FIT-187).
  - Cover masters are kept outside the repo. The served copies are in Git LFS.
- **`fitme-library`:** last push 2026-11-24. 588 Exercises. **No Covers** (top level: `exercises/`, `src/`, `movekit-fingerprints.json`, …). It publishes `exercises.json` and the `library` bucket.
- **What only `fitme-exercises` still does:**
  1. It holds the Covers and their metadata.
  2. It publishes the `library.json` that the index reads.
  3. It owns the media in `exercise-media`: 177 objects, 23 of them under `covers/` (`storage.objects` count).
  - Nothing else consumes it. The deploy hook targets only `apps/library`.
- **Slug map and rewrite: done.**
  - FIT-748 / FIT-760 ran the rewrite on production. FIT-792 (`4491170f`) removed the script: "the slug map is gone from the bundle (FIT-761)".
  - A read-only check on production found **0 rows** with a Legacy-only slug (one of the 61 `fitme-exercises` slugs that aren't also `fitme-library` slugs):
    - `routine_exercises`: 0 of 1,682
    - `workout_session_exercises`: 0 of 1,519
    - `personal_records`: 0 of 9
    - `exercise_notes` had no rows at all.
  - `fitme-exercises` content is no longer needed to resolve any stored slug.
- **Archiving vs deleting:** archiving the repo stops releases but leaves `library.json` in Blob and the media in the bucket. The writers keep working. Deleting the repo loses the Covers' served copies (the masters are elsewhere). Only delete it after Covers are dropped (option a), or after they've moved (option b).

## 4. Linear

From read-only searches on 2026-12-10. The "cover" issue search was first page only.

- **No open issue matches "Library"**: Backlog, Todo and In Progress were searched; the one In Progress hit is FIT-155, TypeScript 7. The only Backlog hit for "Cover" is unrelated (FIT-1064). The "fitme-exercises" and "Legacy" searches covered the first page only, and every hit there is done.
- **Done and relevant:**
  - FIT-957 (Covers leave the cards)
  - FIT-908 (Arnold reads the index again, for Covers, in the Arnold redesign)
  - FIT-789 (`library-sdk` keeps only `covers()`)
  - FIT-787 (Library API takes Clerk tokens only)
  - FIT-759 (go live: new Library, gate raised)
  - FIT-760 / FIT-761 (slug rewrite, map dropped)
  - FIT-792 (scripts removed)
  - FIT-458 (Cover backfill run)
- **Projects:** all completed ("Library API", "Rename the Exercise Library API to the Library", "Exercise slug checks off the Library API", "Replace the Library with MoveKit", "Workout tab redesign with Workout Covers").
- The only decision on record is ADR 0022's "Covers stay there until they move or go, which is a separate piece of work". No ticket exists for that work.

## 5. Options for the Cover dependency

**Facts:**

- `routines.cover` is nullable `text` (`migrations/20261030120000_workout_covers.sql:4`).
- In `/v1` `cover` is `required` and `nullable: true` (`apps/api/openapi.json:527-551`, `:650-681`).
- In production, 338 of 344 Routines have one. All 24 Routines created since 2026-12-01 do.
- `planVersion` hashes `routine.cover` (`packages/services/src/plan-proposals.ts:53`).

| Option | What changes | Contract / DB | Cost |
| --- | --- | --- | --- |
| **(a) Stop assigning Covers** | The three writers drop the index and `pickCovers`, and new Routines store `null`. | `/v1` unchanged, since `null` is already a valid answer and oasdiff sees nothing. MCP's `cover` text (`apps/mcp/src/tools/plans.ts:28-30`) still holds. No migration needed. Stored ids can stay; nulling them would change every Plan's version marker once, so a waiting Plan Proposal would be refused as `plan_changed` one time. Dropping the field or column later is a deliberate removal through `.github/oasdiff/allowed-breaking-changes.txt`. It's safe at gate 2.11.0, because 2.11.x reads no `cover` (inferred from §1.1). | Smallest. Removes a write-path failure mode. **Reverses ADR 0014's last consequence** ("the server still picks and stores them … so a later screen can show them again"), so it needs the owner's call and an ADR update. |
| (b) Move Covers into the v2 bundle | `fitme-library` gains Covers. The schema-v2 and in-memory Library gain them. The writers pick from the v2 Library they already load. | `/v1` unchanged. | Real work across two repos, plus a licence question for the public `library` bucket. ADR 0022 already flags that bucket's licence risk. Only worth it if Covers will be shown again. |
| (c) Keep `library.json` for Covers only | Delete `apps/library`. Keep `fitme-exercises`, or freeze the blob, plus the index and the v1 `./source`/fixture. | None. | Keeps a second bundle, loader, fixture and Blob object alive for an id no screen shows, and Plan writes still fail when it can't load. |

**Recommendation: (a).** No screen has shown a Cover since 2.11.0, and every build that did is gated. (a) is additive-safe and takes the Legacy Library out of the write path. If Covers come back, (b) can be built then from `fitme-exercises`' served copies, as long as the repo is archived rather than deleted. Keep existing `cover` values. There's no reason to bump every Plan's marker.

## 6. Ordered removal list

Each step is sized as one ticket.

1. **Decide on Covers and record it** (human). Take option (a), (b) or (c). Update ADR 0014 and ADR 0022, and `GLOSSARY.md` Cover, Legacy Library and Library API.
2. **Mobile: drop the Covers client.**
   - Remove `useCovers`, `retryCoversOnce`, the `library.covers` MMKV copy and `lib/library.ts`.
   - Remove the fake Library in `test-utils` and `setup.ts`.
   - Remove `EXPO_PUBLIC_LIBRARY_URL` from EAS, Infisical `/Mobile`, `e2e.yml` and `sim-loop.mjs`.
   - Move `exerciseNameFromSlug` to `@fitme/core`, or a mobile util.
   - No app release is needed for the server side: the gate already excludes every caller.
3. **MCP: import `exerciseNameFromSlug` from its new home.** Drop `@fitme/library-sdk` from `apps/mcp/package.json`.
4. **Delete `packages/library-sdk`.** Blocked by 2 and 3.
5. **Turn off the Library API.**
   - Remove the `fitme-library` Vercel project, or first point `library.fitmeproject.com` at a 410.
   - Remove the `fitme-exercises` deploy hook secret.
   - Remove the Infisical `/Library` folder and `library-sync`.
   - Remove the `fitme-library` Sentry project.
   - Remove the `library.fitmeproject.com` DNS record.
   - Remove the Clerk JWT keys and the Upstash `library:user` prefix.
   - Can run in parallel with 2–4. Nothing supported calls it (§1).
6. **Writers stop picking Covers (option a).** Do this as three tickets, one per app:
   - `apps/api`: `checkSlugsForCovers` becomes `checkExerciseSlugs`; drop `libraryIndexFromEnv` and its `LIBRARY_BUNDLE` use.
   - `apps/mcp`: `requireKnownSlugs` without the index; drop `withCovers`.
   - `apps/arnold`: drop `library-index.ts`, `covers.ts` and the policy's index checks.
   - `coverNewRoutines` becomes optional or is removed in `@fitme/services`, as a fourth ticket or folded into the first.
7. **Delete `apps/library`**, with its workflow, `risk-paths` lines, `knip`/`t3`/`zed`/`dev:library` entries and the `with-dev-env.sh` folder. Rewrite the oasdiff comments to point at `apps/api`. Blocked by 5. The fixture import in step 8 also blocks it: run 8 first, or in the same PR.
8. **`@fitme/library-bundle`: drop the v1 parts.**
   - Remove the root schema export, `./library-index`, `./source` and their tests.
   - Rewrite `fixture-v2.test.ts`'s dependency on the v1 fixture.
   - Remove `apps/library/fixtures` from `public-api.yml`'s path filter.
   - Blocked by 6.
9. **Delete the `library.json` blob** (never the store). Blocked by 5 and 6, so nothing loads it and no `fitme-library` build runs.
10. **`fitme-exercises`.** Archiving is unblocked now: an archived repo takes no pushes, so no release or deploy hook can fire. Deleting is blocked by 9, and should wait until (b) is ruled out for good.
11. **Empty the `exercise-media` bucket.** Blocked by 5. Keep `covers/` until 10 is final, if (b) is still possible.
12. **Optional contract step:** drop `cover` from `/v1` and MCP outputs (oasdiff allowlist, safe at gate ≥ 2.11.0), then `routines.cover` (migration plus Drizzle and Supabase types regeneration). Blocked by 6.
13. **Separate clean-up, not blocking:**
    - the legacy lists in `@fitme/core` and the catalogs (mobile's muscle map uses `LegacyMuscleGroup` ids);
    - the stale docs in §2.3.
