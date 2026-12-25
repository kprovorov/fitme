# @fitme/api

REST API for Fitme (the Public API, ADR 0011) built on [Hono](https://hono.dev) with `@hono/zod-openapi` and served with `@hono/node-server`. Reads domain data from `@fitme/core`.

```bash
pnpm dev:api            # tsx watch, http://localhost:3003
pnpm api build          # tsdown bundle → dist/
pnpm api start          # runs dist/node/index.js
pnpm api test           # vitest
pnpm api test:integration # vitest against a running Supabase stack (see below)
pnpm api openapi        # regenerate openapi.json (commit it; CI fails when it's stale)
```

The dev command loads `apps/api/.env` when it exists. Restart it after changing that file.

## Endpoints

- `GET /health` — liveness
- `GET /v1/client-config` — public client config: minimum supported app version per platform (`ios`, `android`, `web`) from `MIN_APP_VERSION_IOS` / `_ANDROID` / `_WEB`, each falling back to `MIN_APP_VERSION` when unset or malformed (neither valid → `null`), cached for 5 minutes
- `GET /v1/arnold/models` — public list of Arnold models and the default id, cached for 5 minutes
- `GET /v1/muscle-groups` — list muscle groups
- `GET /v1/muscle-groups/:muscleGroup` — single muscle group
- `GET /v1/exercises?search&muscle_groups&equipment&language&limit&offset` — the new Library's Exercises (ADR 0022), alphabetical by name in `language` (an App language, default `en`; an untranslated Exercise answers wholly in English), as `{ data, total, hasMore }`: `search` matches the name in `language`, the English name or an alias; `muscle_groups` (primary only) and `equipment` are comma-separated, any of them; `limit` 1–50, default 20
- `GET /v1/exercises?slugs=a,b,…&language` — the batch lookup (at most 40, not combined with the list parameters): `{ data, missing }` in asked order, each entry with `requested_slug`, always equal to its own `slug` (kept for 2.11.x, which matches by it); a slug the Library doesn't have is in `missing`
- `GET /v1/exercises/:slug?language` — one Exercise in full (steps, common mistakes, benefits, both descriptions), or 404 `not_found` for a slug the Library doesn't have. Every Exercise answer carries `Cache-Control: private, max-age=3600` and the Library's content hash as `ETag` (304 on a matching `If-None-Match`); a bundle that can't load answers a reported 503 `library_unavailable`
- `GET /v1/profile` — the signed-in User's Profile with its units, or `{ data: null }` before onboarding
- `PATCH /v1/profile` — changes any of `age`, `gender`, `height`, `weight`, `measurement_system` (only those given; height and weight in the resulting system's units). A new measurement system first converts every stored height and weight of the User (Profile, Plan set targets, Workout Session weights). Answers the updated Profile, or 404 `profile_not_found` without one
- `GET /v1/plans` — the User's live Plans, newest first, each with its Routines in rotation order (name, order, Exercise count) under `routines`, as every Plan response carries them; not paged
- `POST /v1/plans` — creates a Plan with its Routines (under `routines`; `workouts`, their old name, is 400 `invalid_request`), Exercises (by `exercise_slug`) and sets in one transaction, active unless `activate: false`; every slug is checked against the in-memory new Library first (ADR 0022; unknown → 400 `unknown_exercises`, a bundle that can't load → 503 `library_unavailable`, nothing written). Answers 201 with the Plan in full. Not idempotent
- `GET /v1/plans/active` — the active Plan in full, or `{ data: null }` without one
- `GET /v1/plans/:id` — one Plan in full (Routines, Exercises by `exercise_slug`, sets, each in order, plus `weight_unit`), or 404 `not_found`
- `GET /v1/workouts?status=all|in_progress|finished&limit&offset` — the User's Workouts newest first, each with its Routine under `routine` (`null` once it's gone), as every Workout and Plan Update response carries it, and its Exercise, set and logged-set counts, as `{ data, total, hasMore }` (`limit` 1–50, default 20; `offset` default 0; `status` default `all`; past the end is an empty page)
- `GET /v1/workouts/totals` — the User's Lifetime totals over their finished Workouts with a set with positive reps: `{ data: { workout_count, duration_seconds, volume }, weight_unit }`
- `GET /v1/workouts/:id` — one Workout in full, its Exercises (by `exercise_slug` only) and sets in order, with `weight_unit`; 404 `not_found` when it's missing or another User's
- `POST /v1/workouts` — `{ routine_id }` (`workout_id`, its old name, is 400 `invalid_request`, nothing written): starts a Workout for the Routine, its Exercises and sets copied in order (201), or resumes the one already open for it (200), the Workout in full either way; 409 `workout_in_progress` while another Routine's is open; 404 `not_found` for a Routine that's missing, another User's or of a deleted Plan
- `POST /v1/workouts/:id/exercises` — `{ exercise_slug }`: appends an Exercise, with no sets, to an open Workout (201); 409 `workout_finished` for a finished one, 404 `not_found`; the slug is checked as `POST /v1/plans` checks its own. Not idempotent
- `POST /v1/workouts/:id/finish` — finishes it and moves its Routine to the end of the Plan's rotation: `{ data, already_finished }` (`true` on a repeat, which changes nothing); 404 `not_found`
- `GET /v1/workouts/:id/plan-update` / `POST /v1/workouts/:id/plan-update` — previews / applies (once) the Exercise changes a finished Workout made to its Routine; no changes is a 200; 404 `not_found`
- `DELETE /v1/workouts/:id` — deletes it with its sets: 204, also on a repeat and for an id the User has no Workout with (another User's is left untouched)
- `GET /v1/workout-exercises?exercise_slug&limit&offset` — the User's history for one Exercise, newest Workout first, each entry with its Workout's `{ id, started_at, finished_at }` under `workout` and its logged sets, as `{ data, total, hasMore, weight_unit }` (`limit` 1–50, default 20; an Exercise never done is an empty page)
- `PUT /v1/workout-exercises/:id` — `{ exercise_slug }`: replaces an Exercise of an open Workout in place, its sets kept with their targets zeroed; 409 `workout_finished` for a finished one (nothing changed), 404 `not_found`; the slug is checked as `POST /v1/plans` checks its own
- `DELETE /v1/workout-exercises/:id` — removes an Exercise of an open Workout with its sets (the others keep their `order`): 204, also on a repeat and for an id the User has no Workout Exercise with (another User's is left untouched); 409 `workout_finished` for a finished one (nothing changed)
- `POST /v1/workout-exercises/:id/sets` — `{ reps_completed, weight_completed }`: adds a set, logged now and with no targets, to an open Workout (201); 409 `workout_finished` for a finished one, 404 `not_found`. Not idempotent
- `PATCH /v1/workout-sets/:id` — `{ reps_completed, weight_completed }` (in the User's unit): logs a set of an open Workout and answers it with `weight_unit`; 409 `workout_finished` for a finished one (nothing written), 404 `not_found`
- `DELETE /v1/workout-sets/:id` — removes a set of an open Workout (the others keep their `order`): 204, also on a repeat and for an id the User has no set with (another User's is left untouched); 409 `workout_finished` for a finished one (nothing changed)
- `PUT /v1/workout-sets/:id/note` — `{ note }`: sets the User's note on a logged set, of a finished Workout too, blank text clearing it, and answers the set; 409 `set_not_logged` for a set with no reps, 404 `not_found`
- `/v1/workout-sessions…`, `/v1/workout-session-exercises…` and `/v1/workout-session-sets…` — the old names of every `/v1/workouts`, `/v1/workout-exercises` and `/v1/workout-sets` path above (ADR 0036): the same handlers and answers, but they refuse with `session_in_progress` and `session_finished`, and an Exercise history entry carries its Workout under `session`. They're going: they stay only until the minimum app version is a build that uses the new paths, so call the new ones

`/health` and the global routes above answer without a token. Every other route, unknown ones included, needs `Authorization: Bearer <Clerk session token>`, verified networkless against `CLERK_JWT_KEY` (a token with a `sid`; `sub` is the User id); a missing or invalid one answers 401 `unauthorized`, so an unknown route answers 404 only to a signed-in caller. CORS preflights answer before auth.

The contract is `openapi.json`, generated from the route definitions by `src/openapi.ts`. `/v1` is additive only (a breaking change means `/v2`); the Public API workflow fails a pull request on a stale document or a breaking change.

Responses are JSON. Successful responses wrap the payload in `data`; failures return `{ error: { code, message } }` with a matching HTTP status. Invalid input (a non-uuid id included) answers 400 `invalid_request`. A response carrying weights carries `weight_unit` (`kg` / `lbs`, from the User's Profile, read first and share-locked in the same transaction so a concurrent conversion can't relabel the weights; `kg` without one): weights are returned as stored, never converted.

## Layout

- `src/index.ts` — Node entrypoint, `PORT` env (default 3003)
- `src/app.ts` — Vercel entry: starts `@fitme/observability`, then default-exports `createApp()`
- `src/create-app.ts` — `createApp({ clerkJwtKey, createServices, exerciseLibrary, identifyUser, rateLimiter, reportError })` (each defaults to the real one): request spans, global middleware, the public routes, then auth, the User-data routes and the error/not-found handlers (unhandled errors are reported before the 500; 4xx aren't)
- `src/auth.ts` — `requireCaller` (the verified caller, `{ userId, kind: "session" }`, and their services) and `requires(permission)`, each User-data route's declared `read` / `write`
- `src/services.ts` — `UserServices`, the per-User facade: each method runs one `@fitme/services` function inside `asUser` for the verified User id (a read carrying weights first share-locks the Profile and reads its weight unit in the same transaction, so a conversion can't commit in between); routes never pass a User id
- `src/routes/v1.ts` — versioned routers mounting resource routers from `src/routes/`: `publicV1` (no caller) and `userV1` (after auth)
- `src/exercise-library.ts` — the new Library (ADR 0022: `exerciseLibraryFromEnv`, the bundle from production's Blob store, `LIBRARY_BUNDLE` or the committed fixture, loaded on the first Exercise read and kept, media on `SUPABASE_URL`), which `src/routes/exercises.ts` serves
- `src/library.ts` — the slug check every write carrying an Exercise slug runs before its transaction, against the new Library (`checkExerciseSlugs`, with `slugRefusal` mapping a refusal to its 400 or 503)
- `src/schemas.ts` — shared schemas (`ErrorResponse`, `Id`, `MuscleGroup`, `WeightUnit`, the documented 400 and 401 responses) and `invalidRequest`, every router's validation hook
- `src/workout-families.ts` — the two families of paths Workouts are served under (ADR 0036), as names: `src/routes/workouts.ts`, `workout-exercises.ts` and `workout-sets.ts` build the same routes for each
- `src/openapi.ts` — writes `openapi.json` (`pnpm api openapi`)
- `src/merge-identities.ts` / `scripts/merge-identities.ts` — the one-off identity merge in PostHog and its command (see Identity merge)

## Tests

`src/__tests__/` drives `createApp` through `app.request` with Clerk session tokens signed by a test RSA key, fake services (`src/test/harness.ts`: an unfaked method fails the request) and the new Library in memory (`testExerciseLibrary`), with a recording reporter and Sentry user.

## Integration tests

`integration/` runs the same seam against a real Supabase stack (`pnpm db start`): the real services facade through `asUser` on the stack's Supavisor pooler (the vitest config reads its URL from `supabase status`; `FITME_DATABASE_URL` overrides it), as made-up Clerk-style `user_…` ids with test-signed tokens, and the new Library in memory (`switchableLibrary`). CI runs it in `.github/workflows/integration-tests.yml`.

`integration/merge-identities.test.ts` reads the identity map there, from rows it inserts and rolls back in the same transaction (a retired id can't be deleted), asserting only on its own rows.

## Identity merge

A one-off script folding each pre-Clerk identity into its User in PostHog (project "Product analytics on PostHog"). A User who joined before the move to Clerk (ADR 0001) has two people in the imported analytics history: events from before the move carry their old Supabase UUID, later ones their User id. Postgres kept the map: every row of `private.retired_user_ids` with a `rekeyed_to` is one old UUID and the User id it became (158 on 2026-11-26). It reads them through `withService` (read-only, no lock), checks the whole map is one-to-one (a UUID or a User id appearing twice stops it before anything is sent, naming the id), then sends PostHog's US ingestion endpoint (`https://us.i.posthog.com/i/v0/e/`) one `$merge_dangerously` event per pair, one after another: the User id as `distinct_id`, the person that stays, and the UUID as `properties.alias`, the person folded into it. **A merge can't be undone.** Run it only after Mixpanel's history has been imported into PostHog.

Environment (read from the process, no file is loaded):

| Variable | Value |
| --- | --- |
| `FITME_DATABASE_URL` | production's `fitme` login transaction-pooler URL with `?application_name=merge` |
| `VERCEL_ENV` | `production`; anything else refuses to run unless `--not-production` is passed, so a local stack's rows never reach the real project |
| `POSTHOG_PROJECT_API_KEY` | the US project's API key (public by design); unset, it refuses to run |

```bash
pnpm api merge:identities --dry-run                    # every pair and the count; sends nothing
pnpm api merge:identities --only <uuid> --only <uuid>  # just these pairs (a UUID not in the map stops it)
pnpm api merge:identities                              # every pair
```

Run it in three steps:

1. `--dry-run`. Check the count matches the map (158 on 2026-11-26) and that no line names a repeated id.
2. `--only` with a handful of UUIDs from the dry run. In PostHog, open each User-id person: its distinct ids should list the UUID, and its events should run from before the Clerk move to now. Searching for the UUID should find that same person, not a second one. If PostHog's ingestion warnings show a refused merge, stop.
3. The rest, without `--only`. A re-run sends every pair again, and PostHog doesn't document whether a repeated merge is harmless, so after a failure retry with `--only` and just the failed UUIDs.

It prints one line per pair (`merged <uuid> -> <User id>`, `failed <uuid> -> <User id>: <reason>`, or `would merge` on a dry run) and a total: ids and counts only. A failed send doesn't stop the others; the run exits 1 at the end if any failed. PostHog may answer 200 to an event it then refuses, so step 2's check in PostHog is what proves a merge. Errors go through `sanitizeError`, so no SQL, parameter or Postgres message is printed. The process ends about 10 s after its last line (the pool's idle clients).
