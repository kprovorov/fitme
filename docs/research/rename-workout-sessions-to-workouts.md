# Renaming `workout_sessions` to `workouts`: what it touches

Research note, 2026-12-23, against `main` at `a98f53c4`. It plans no tickets and changes no code.

## Question

The request is "rename `workout_sessions` to `workouts`". What does that touch, what can't simply be renamed, and what is a safe path? The request names one table. ADR 0029 expects the whole domain term to change later, Workout Session to Workout (`docs/adr/0029-a-plans-day-is-a-routine-workout-means-the-session.md:27`). This note maps both.

For how other apps use the words, see [the industry naming section](rename-workouts-to-routines.md#6-industry-naming-primary-sources) of the previous note: Hevy, HealthKit and Health Connect all give "workout" or its equivalent to the training performed.

**Verified** means read in the code or an official doc, or run on this worktree's local Postgres 17.11 inside transactions that were rolled back. **Inferred** is marked as such.

## Decided

Everything here is decided (Kirill, 2026-12-23 and 2026-12-24) and recorded in [ADR 0036](../adr/0036-a-workout-session-is-a-workout.md): the rename goes everywhere, with no frozen list. **Where this note recommends keeping a name, the ADR wins.** The findings below still hold, but for two corrections:

- **Arnold's card id `workout` is free.** Every build from 2.11.0, the current minimum, announces `routine` instead. `show_workout` can be reused too, if a saved result carrying `plan_id` is never read as a Workout.
- **The analytics clash is small and closed.** Of the 59 events where `workout_id` is a Routine's id, 53 are `Workout Started` and `Workout Completed` and 6 are Plan Update events, the last on 2026-12-09. The import of Mixpanel's history was cancelled (FIT-883), so none will be added.

The ChatGPT and Claude listings are both live. The status line in `integrations/chatgpt/README.md` said otherwise when this note was written; #1160 has corrected it since.

## Summary

- **The database and contract name is free.** No table, view, API field or MCP input called `workouts` still means a Plan's day. A few code names do clash once "session" is dropped (see [Clashing identifiers](#clashing-identifiers)). The contract steps landed in #955, #976 and #977.
- **A table-only rename works, but leaves two names for one thing.** The database would say `workouts` while the code, `/v1`, MCP and Arnold say Workout Session. ADR 0029 rejected a similar split for Routines, new copy over old code (`docs/adr/0029-a-plans-day-is-a-routine-workout-means-the-session.md:17`). Users would see no change.
- **The three-migration recipe works here, with two additions.** `ON CONFLICT`, row locks, `LOCK TABLE`, triggers and RLS all worked through views in a local test. New this time:
  - Four trigger functions name the tables and columns in their bodies, so the swap has to replace them.
  - `personal_records.workout_session_id` can't hide behind a view, because its table keeps its name. It needs a twin column and a sync trigger, or it keeps its old name.
- **`/v1` is easier than last time.** The name is in 11 paths (16 operations) and 10 schema names, but in no request or response field. Old and new paths can be served side by side.
- **Three names need care**, because `workout` meant a Routine there until this month (the ADR reuses all three):
  - the analytics property `workout_id`
  - Arnold's tool `show_workout`
  - Arnold's card id `workout`
- **Renaming MCP tools now costs something.** Both listings are live, and on ChatGPT a new tool name is unavailable until it's approved, so the MCP server has to serve both names for a while.
- **The last rename took 46 issues, 40 pull requests and 8 days.** This one has almost no copy and no `/v1` fields to change, but more database work.

**Recommendation when this was written** (the ADR went further, with no frozen list): don't rename the table on its own. Either rename the term everywhere except a frozen list, or leave it. That list is not tiny: 9 contract names would keep the old term. See [Two scopes compared](#two-scopes-compared).

## Two scopes compared

|  | Database only | Everywhere |
| --- | --- | --- |
| Changes | 4 public tables, 1 private table, 6 columns, 5 functions, the generated schema, and about 765 table references in 34 service and integration files | The same, plus core types, services, `/v1` paths, 7 MCP tools, mobile routes and hooks, catalog keys, docs and a skill |
| Migrations | 3 | 3 |
| App release and version gate | Not needed: no client reads Postgres (ADR 0019) | Needed before the old `/v1` paths go |
| User-visible change | None | Six English strings at most |
| Result | Two names for one concept | One name, apart from the frozen list |
| Size | Inferred: 3 to 5 pull requests | Inferred: somewhat smaller than the Routines project (40 pull requests) |
| Main risk | The swap touches every Workout Session read and write | The same, plus old builds and MCP listings |

Why I'd avoid the table-only version:

- It takes on the riskiest part, the swap, and gains the least from it.
- Every service would translate between `workouts` and `WorkoutSession`. ADR 0012 and ADR 0029 both chose one name per concept (`docs/adr/0029-a-plans-day-is-a-routine-workout-means-the-session.md:16`).

These are the names I suggested keeping. **The ADR renames the first four rows** and keeps the last two:

| Keep | Why |
| --- | --- |
| Analytics events and properties (`workout_session_id`, `session_id`) | Frozen by ADR 0026, and `workout_id` already means a Routine in the history |
| Arnold's `show_workout_session` tool and `workout_session` card id | Saved Conversations hold them, and the shorter names are taken |
| Arnold's other three tools with the term (see [Arnold](#arnold)) | Installed builds key status text and screen refreshes by tool name |
| The job's schedule, function path and Sentry monitor slug | Renaming a schedule resets its state and history (`AGENTS.md:318`) |
| `get_workouts_history`, `workout_count`, `workout_duration` | Already right under the new meaning |
| Applied migrations and dated records | Never edited |

Contract names that would still say "workout session": the analytics property `workout_session_id`, four Arnold tools and one card id, and the job's schedule, function path and monitor slug. That is 9. The 7 MCP tools would make it 16 only if they weren't renamed. The [bare session names](#bare-session-names) are separate. So even "everywhere" leaves the old term in the contracts with the longest memory.

## 1. Footprint

**How it was counted.** A script read every tracked text file (`git ls-files`, symlinks and binaries skipped) and counted `workout_session`, `workout-session`, `workoutSession`, `WorkoutSession` and "workout session" with a space. Each match counts once, and plurals are included. A bare "session" is not counted (see [Bare session names](#bare-session-names)).

Total: **8,030 matches in 425 files**. Without generated files and migrations: 6,984.

| Where | Files | Total | Non-test / test | snake | kebab | camel | Pascal | spaced |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| apps/mobile | 167 | 2,389 | 1,197 / 1,192 | 210 | 655 | 305 | 711 | 508 |
| packages/services | 29 | 1,300 | 665 / 635 | 25 | 13 | 835 | 247 | 180 |
| apps/api | 27 | 788 | 337 / 451 | 3 | 201 | 98 | 228 | 258 |
| AGENTS.md | 1 | 537 | 537 / 0 | 60 | 141 | 12 | 122 | 202 |
| apps/mcp | 15 | 383 | 129 / 254 | 146 | 6 | 15 | 167 | 49 |
| .agents (skills) | 9 | 299 | 290 / 9 | 125 | 41 | 15 | 77 | 41 |
| docs | 27 | 289 | 289 / 0 | 66 | 78 | 11 | 23 | 111 |
| apps/arnold | 30 | 274 | 90 / 184 | 68 | 31 | 0 | 115 | 60 |
| packages/supabase (pgTAP) | 14 | 219 | 0 / 219 | 204 | 0 | 0 | 1 | 14 |
| packages/i18n | 18 | 156 | 150 / 6 | 60 | 1 | 84 | 0 | 11 |
| apps/jobs | 12 | 91 | 50 / 41 | 12 | 42 | 0 | 24 | 13 |
| packages/core | 17 | 79 | 53 / 26 | 10 | 8 | 0 | 38 | 23 |
| scripts | 5 | 64 | 31 / 33 | 0 | 21 | 20 | 10 | 13 |
| integrations | 2 | 30 | 30 / 0 | 12 | 12 | 2 | 0 | 4 |
| GLOSSARY.md | 1 | 25 | 25 / 0 | 0 | 0 | 0 | 0 | 25 |
| apps/site | 7 | 20 | 20 / 0 | 9 | 0 | 0 | 0 | 11 |
| apps/web | 3 | 18 | 7 / 11 | 0 | 10 | 0 | 1 | 7 |
| marketing | 3 | 15 | 15 / 0 | 10 | 1 | 2 | 0 | 2 |
| packages/db, README, observability | 3 | 8 | 7 / 1 | 0 | 2 | 5 | 0 | 1 |
| **Generated** (Drizzle schema and relations, database types, `openapi.json`, API client types) | 5 | 472 |  | 89 | 22 | 87 | 58 | 216 |
| **Applied migrations** (never edited) | 30 | 574 |  | 544 | 1 | 0 | 4 | 25 |

- Biggest hand-written files: `AGENTS.md` (537), `packages/services/src/workout-sessions.ts` (415), the exclusivity skill's `VALIDATION.md` (183), `apps/mobile/hooks/queries/workout-sessions.ts` (150).
- 114 file or folder paths carry the name, 61 of them in `apps/mobile`.
- The `marketing` and `scripts` rows are the App Store and marketing screenshots. `marketing/screenshots/seed/seed.sql:140` inserts straight into `workout_sessions` and its two child tables on a local database. It would keep working through the old-name views and break at the contract step, so it has to move with the swap. The Scene content's `workoutSessions` key (`scripts/marketing-content.mjs:1790`) is internal to those scripts.

### Bare session names

These mean the Workout Session but don't say "workout". A full rename has to decide on each. Leaving them is defensible: "session" still reads correctly.

- `/v1` error codes `session_in_progress` and `session_finished`, and the `session` field of an Exercise history entry (`apps/api/openapi.json:1287`)
- MCP's `sessionId` input (`apps/mcp/src/tools/sessions.ts:42`)
- analytics `session_id` (`apps/mobile/lib/analytics.ts:114`)
- the mobile route segment `/sessions/[sessionId]`
- `personal_records_session_exercise_key`

## 2. Collisions with the old meaning

"Workout" meant a Plan's day until #977 merged on 2026-12-09. What is left of that meaning:

| Where | Real conflict? | Detail |
| --- | --- | --- |
| Analytics `workout_id` | **Yes** | In PostHog (raw SQL, test accounts not filtered out, read 2026-12-23), 59 events since 2026-11-30 carry `workout_id` meaning a Routine. `Plan Update Suggested` and `Plan Update Declined` carry it beside `workout_session_id`. Renaming the latter would give one property two meanings on one event. This is a floor: the project's events start on 2026-11-30, so older history isn't in these counts. |
| Arnold's `show_workout` | **Yes** | The app draws a saved `show_workout` result as the **Routine** card, with no end date (`apps/mobile/components/chat/cards/registry.ts:35`). Its result is `{ plan_id, workout_id }` (`apps/mobile/components/chat/cards/routine-card-result.ts:13`). ADR 0029 left this question to this rename (`docs/adr/0029-a-plans-day-is-a-routine-workout-means-the-session.md:32`). |
| Arnold's card id `workout` | **Yes, small** | Builds before 2.11.0 announced it for the Routine card. The gate stops them, but it never blocks when its check fails (`AGENTS.md:670`). |
| Old Plan Proposals (`workouts`, `removed_workout_ids`, `workouts_added`) | No, if left alone | Read only from saved Conversations (`apps/mobile/lib/plan-proposal.ts:128`, `apps/mobile/lib/plan-proposal-state.ts:67`). |
| `/v1` descriptions | **Yes, wording** | Three Plan Update descriptions still say "the Workout" for a **Routine** (`apps/api/src/routes/workout-sessions.ts:467`, `:475`, `:480`). After the rename they would read as the session. They were left because oasdiff was seen to treat a reworded `oneOf` member as a removal (`:462`). oasdiff 1.35.0 locally did not flag one such rewording. |
| pgTAP `routines.test.sql` | **Yes, by design** | It asserts there is no table or view named `workouts`, `workout_exercises` or `workout_exercise_sets` (`packages/supabase/supabase/tests/database/routines.test.sql:97`), and that no policy names them (`:147`). Run locally, that policy check would fail on 5 policies. |
| Core's name tests | **Yes, by design** | `routine-names.test.ts` expects `core.Workout` and `core.WorkoutExercise` not to exist (`packages/core/src/__tests__/routine-names.test.ts:73`). `arnold.test.ts` expects the card id `workout` to be unknown (`packages/core/src/__tests__/arnold.test.ts:81`). |
| Tests that old request names are refused (API, MCP, Arnold) | No | They check that Plan writes refuse `workouts` and a start refuses `workout_id`. Still correct. |
| MCP `workoutId` | Low | `start_workout_session` refuses it as an old Routine id (`apps/mcp/src/tools/sessions.ts:126`). If `sessionId` became `workoutId` on other tools, the name would return with a new meaning. |
| `WorkoutExercise` in mobile | Low | The old plan card has its own `WorkoutExercise` and `WorkoutDay` types, meaning a Plan's day (`apps/mobile/lib/plan-card.ts:21`). Confusing beside a core `WorkoutExercise`, but not a compile error. |
| Older ADRs | Wording | Ten ADRs carry the note "A Workout here is now a Routine … Workout Session is unchanged" (for example `docs/adr/0013-one-open-workout-session-per-user.md:8`). Each needs a second note. |
| Old installed builds | No | The minimum is 2.11.0, the first Routine build. |
| `workout_duration` | No | It means how long the training takes (`docs/adr/0029-a-plans-day-is-a-routine-workout-means-the-session.md:24`). |
| `workout_count` in the Lifetime totals, `counts.workouts_*`, `get_workouts_history` | No | They already mean the session. |
| `workout_count` in analytics | **Yes, small** | On old Plan Proposal events it counted **Routines**. ADR 0029 renamed it to `routine_count` (`docs/adr/0026-product-analytics-go-straight-to-posthog-in-the-us.md:8`). One such event is in PostHog. Don't reuse the name there. |
| Screen names in analytics | **Yes, if routes become `/workouts/[workoutId]`** | `/plans/[planId]/workouts/[workoutId]` was the **Routine** screen until early December. PostHog has 60 views of it, last seen 2026-12-09, plus 162 of the session screens nested under it. A top-level `/workouts/[workoutId]` is a different string, so nothing merges, but a filter on "workouts" would mix the two. |

**Is anything still using "workout" for a Plan's day?** Yes, but only the three `/v1` descriptions, the saved-Conversation readers, tests that check the old names are gone, codegen fixtures, dated records, and names Users typed.

### Clashing identifiers

A script dropped "session" from every identifier that has it in `apps`, `packages` and `scripts`, then looked for the result in the same app or package. No file path collides. No table or variable in `packages/services/src` is called `workouts`, `workoutExercises` or `workoutExerciseSets`. These do meet an existing name:

| Renamed | Meets | Effect |
| --- | --- | --- |
| Catalog `counts.workoutSessions_*` | `counts.workouts_*` (`packages/i18n/src/catalogs/en.json:505`, `:507`) | **Same keys.** Delete the unused pair instead of renaming it. |
| `ShownWorkoutSession` | `ShownWorkout`, the old Routine card's result (`apps/mobile/components/chat/cards/routine-card-result.ts:13`) | Two schemas in two files. Confusing, not an error. |
| `WorkoutSessionExercise` | `WorkoutExercise`, a Plan's day in the old plan card (`apps/mobile/lib/plan-card.ts:21`) | The same |
| `WorkoutSession`, `WorkoutSessionExercise`, `WorkoutSessionExerciseSet` | Core's tests that those short names are gone | The tests need new text |
| `workout_session_id`, `show_workout_session` | `workout_id`, `show_workout` | Covered in the table above |

Near misses, which don't collide but would sit very close:

- `/v1`'s `WorkoutSessionSummary` (a row in a list) would become `WorkoutSummary`, while the app calls its finish screen the Workout Summary (`apps/mobile/lib/workout-summary.ts`, the `workoutSummary` catalog section).
- `startWorkoutSession` in the services would become `startWorkout`, which mobile already uses for its Start action (`apps/mobile/hooks/start-workout.ts:211`). Different packages, and the meaning matches.
- The catalog section `workoutSession` would become `workout`, beside `startWorkout`, `finishWorkout`, `discardWorkout` and `workoutSummary`.

## 3. Contracts that can't just be renamed

### Public API `/v1`

`/v1` is additive only (`AGENTS.md:309`). What carries the name:

- **11 paths, 16 operations**, starting at `apps/api/openapi.json:4246`. The new ones would be `/v1/workouts…`, `/v1/workout-exercises…` and `/v1/workout-sets…`. No `/v1/workouts`, `/v1/workout-exercises` or `/v1/workout-sets` path is in any committed version of the spec (all 155 commits that touched it were checked).
- **10 schema names**, such as `WorkoutSession` and `StartWorkoutSession`.
- **No property, query parameter or enum value** contains `workout_session`. The error codes don't either.

I ran oasdiff 1.35.0 with the repo's severity file on edited copies of the spec. CI pins 1.33.0 (`.github/workflows/public-api.yml:80`), so these results still need its confirmation:

| Change | Result |
| --- | --- |
| Add the new paths beside the old ones | Passes |
| Reword every "Workout Session" description | Passes |
| Rename the schema components | 5 failures (`response-property-all-of-removed`) |
| Remove the old paths | 16 failures, one per operation |

So the path is: serve both, move the app and web, raise the minimum version, then remove the old paths through the allowlist. The allowlist is empty today (`.github/oasdiff/allowed-breaking-changes.txt`). Component names either wait for that step or use the allowlist too.

### MCP

- Seven tool names carry the term: `get_`, `list_`, `start_`, `finish_` and `delete_workout_session(s)`, `remove_set_from_workout_session` (`apps/mcp/src/tools/sessions.ts:38`) and `set_workout_session_set_note` (`apps/mcp/src/tools/notes.ts:154`).
- The names are repeated in the server's instructions (`apps/mcp/src/server.ts:16`), the site's guide (`apps/site/lib/mcp.ts:249`) and the ChatGPT package's review cases (`integrations/chatgpt/fitme/plugin.json:49`).
- MCP switched in one step for Routines, because clients fetch schemas every session (`AGENTS.md:406`). That step changed inputs, not tool names.

**Both listings are live** (confirmed by Kirill, 2026-12-23). Our own sources contradict each other on it:

| Source | Says |
| --- | --- |
| `integrations/chatgpt/README.md:3` | "not uploaded, submitted, or published" |
| The Routines project spec (P-FIT-74, 2026-12-02) | an unsubmitted draft |
| `apps/site/lib/plugins.ts:13` and `:20` (added 2026-12-05, #969) | links to a ChatGPT and a Claude listing |

Real traffic comes from both, though a hand-added connector looks the same:

- In the last 30 days PostHog has MCP events from `Anthropic/ClaudeAI` (5 people), `openai-mcp` (4) and `openai-mcp (ChatGPT)` (4), test accounts not filtered out.
- FIT-1267 found about 330 requests from `openai-mcp` and 1,600 from `Claude-User` on 2026-12-20.

The platforms' own docs say:

- **ChatGPT** scans a published server daily. "New tools remain unavailable until approved", and "Removals take effect after a scan" ([OpenAI, Upload and submit your plugin](https://developers.openai.com/plugins/deploy/submission)). A one-step rename could therefore leave ChatGPT users without session tools for a while. Serving both names until the new ones pass avoids that.
- **Claude** needs no resubmission to change tools, but the tool names shown on the listing need an edit that a reviewer approves ([Claude, Manage your listing after publishing](https://claude.com/docs/connectors/building/after-publishing)).

Use of the session tools is small: `list_workout_sessions` had 11 calls in the last 30 days and no other session tool had any (PostHog, raw SQL, test accounts not filtered out, read 2026-12-23). MCP analytics were switched on on 2026-12-02 (FIT-987), so that is three weeks of data.

### Arnold

- Four tools carry the term: `get_open_workout_session`, `remove_set_from_workout_session`, `set_workout_session_set_note` and `show_workout_session` (the list starts at `packages/core/src/arnold.ts:37`). So does the card id `workout_session`.
- Installed builds announce `workout_session`, and Arnold drops any id he doesn't know (`apps/arnold/agent/lib/client-context.ts:103`). A renamed card needs both ids until the gate.
- The app draws saved cards from `show_workout_session` results (`apps/mobile/components/chat/cards/workout-session-card-result.ts:12`). That reader would stay for good, as `show_workout` did.
- The app also keys three things by tool name: the status line's catalog strings (`packages/i18n/src/catalogs/en.json:114`), the list of edits that refresh screens (`apps/mobile/lib/arnold-chat.ts:238`) and the card registry. An installed build that meets a renamed edit tool would not refresh the changed screen (inferred from that list).
- **The prompt and tool descriptions** say "workout session" too: `agent/instructions.md` on 18 lines (for example `apps/arnold/agent/instructions.md:73`) and nine tool files.
- **The evals:** 8 files in `apps/arnold/evals` name the tools or the term, including the shared stubs (`apps/arnold/evals/fixtures.ts`). They run a real model and aren't in CI, so a prompt or tool rename needs them run by hand (`AGENTS.md:96`).

### Mobile, analytics and traces

- **Routes:** `/workout-sessions/[workoutSessionId]` with its `summary` and `exercise-picker`. Screen events are named after the route (`apps/mobile/hooks/screen-events.ts:17`), so their charts split at the release.
- **Query keys:** `["workout-session"]`, `["open-workout-session"]` and `["workout-sessions-history"]` (`apps/mobile/hooks/queries/workout-sessions.ts:43`, `:173`, `:544`). In memory only, so safe.
- **Stored on the phone:** the finish suggestion's key holds a session id but not the name (`apps/mobile/hooks/finish-workout-suggestion.ts:10`). No migration needed.
- **Sentry:** spans are named by URL path (`apps/mobile/lib/request-spans.ts:19`), so p50 and p95 per route restart under the new paths. The template code itself needs no change.
- **Analytics:** names are frozen (`docs/adr/0026-product-analytics-go-straight-to-posthog-in-the-us.md:27`). ADR 0029 made one exception, for Routines.

### Jobs

The schedule, the function path (`apps/jobs/vercel.json:19`) and the Sentry monitor slug (`apps/jobs/src/monitors.ts:13`) all say `forgotten-workout-sessions`. Never rename the schedule (`AGENTS.md:318`). The internal function names can change freely.

## 4. Database

### What carries the name

| Today | New name |
| --- | --- |
| `workout_sessions` | `workouts` |
| `workout_session_exercises` (`workout_session_id`) | `workout_exercises` (`workout_id`) |
| `workout_session_exercise_sets` (`workout_session_exercise_id`) | `workout_exercise_sets` (`workout_exercise_id`) |
| `workout_session_progress` (`workout_session_id`) | `workout_progress` (`workout_id`) |
| `private.workout_session_exercise_progress` (both columns) | `private.workout_exercise_progress` |
| `personal_records.workout_session_id` | `personal_records.workout_id` |

The first three new names are exactly the old names of `routines`, `routine_exercises` and `routine_exercise_sets`. They are free now, but anyone reading an older migration or research note will meet them with the other meaning.

Read from the local catalog, these carry the name too:

- **18 constraints** (primary keys, foreign keys and checks), one of them truncated by Postgres: `workout_session_exercise_progr_workout_session_exercise_id_fkey`
- **9 indexes** beyond the primary keys, including `workout_sessions_one_open_per_user_idx` (`packages/supabase/supabase/migrations/20261029120000_one_open_session_per_user.sql:87`). No app code names that index (the exclusivity skill's scripts do: `.agents/skills/verify-workout-session-exclusivity/scripts/mutation-check.mjs:18`): the start infers it from its columns (`packages/services/src/workout-sessions.ts:1452`).
- **4 policies** by name. Two more, on `personal_records`, refer to the table in their text.
- **5 functions**: four trigger functions (`packages/supabase/supabase/migrations/20261101100000_workout_session_progress.sql:54`, `:70`, `:86`, `:119`) and `private.close_extra_open_workout_sessions()`
- **4 triggers**
- **14 of 20 pgTAP files**

In code: `USER_DATA_TABLES` lists the tables in lock order (`packages/services/src/delete-user-data.ts:30`). It follows the generated schema, and the order must not change.

### Does the views approach work?

I ran the swap and the expand locally, each in a rolled-back transaction, using statements shaped like the services' own. The [`CREATE VIEW`](https://www.postgresql.org/docs/17/sql-createview.html), [`LOCK`](https://www.postgresql.org/docs/17/sql-lock.html) and [`ALTER TABLE`](https://www.postgresql.org/docs/17/sql-altertable.html) docs agree with the results.

| Behaviour through a `security_invoker` view | Result |
| --- | --- |
| Insert, update, `DEFAULT` values | Works, both directions |
| Delete | Works. Tested after the swap only, as `service_role`. |
| `ON CONFLICT (user_id) WHERE finished_at IS NULL DO NOTHING` | Works, both directions. A second start writes 0 rows. |
| `FOR NO KEY UPDATE`, `FOR UPDATE` | Works |
| `LOCK TABLE` on the views | Works. The docs say it locks the underlying tables too. |
| Triggers on the base table | Fire; the Progress count was right |
| RLS between two Users | Holds: the other User sees nothing and can't insert |
| Policy text after a rename | Follows the new table and column names by itself |
| Policy, constraint and index **names** | Don't follow; rename each one |
| Foreign key cascade on delete | Works |
| `GROUP BY id` while selecting another column | **Fails** on a view and works on the table. No service query does this on the session tables today. |

What needs more than last time:

1. **Trigger functions.** The swap for Routines had none (FIT-995). Here their bodies are plain text, so a rename doesn't update them. With the private table renamed and its function left alone, adding an Exercise failed with "relation does not exist". The swap has to replace all four in the same transaction.
2. **`close_extra_open_workout_sessions()`** kept working through the old-name view, then failed once the view was dropped. Replace it before the contract step.
3. **`personal_records.workout_session_id`.** Both old and new code use the table name `personal_records`, so one view can't serve both. Renaming the column outright made old code fail. The options:
   - a twin `workout_id` with a sync trigger and its own unique constraint, as `routine_id` had (`packages/supabase/supabase/migrations/20261202120000_routines_expand.sql:93`). It filled both ways in the test.
   - leave that one column's name alone
4. **Atomicity (inferred).** The swap must land as one transaction, or requests fail between its steps. Supabase's docs say its GitHub integration runs each migration in a transaction, and imply the CLI does by default ([Supabase, CLI workflows](https://supabase.com/docs/guides/local-development/cli-workflows)). I didn't check which one production uses. Our own migrations don't rely on it: one carries its own `BEGIN` and `COMMIT` (`packages/supabase/supabase/migrations/20261101100000_workout_session_progress.sql:5`), and another uses one `DO` block in case "the migration runner sends each statement on its own" (`packages/supabase/supabase/migrations/20261029120000_one_open_session_per_user.sql:74`). A swap that wraps itself the same way doesn't depend on the answer.

**Not verified:**

- Writes to `personal_records` as the real `fitme` login. Its policies require that login, which the local `postgres` role can't assume. The twin column was tested as `service_role`, which skips RLS.
- Pooled connections with cached function plans while the swap commits.
- The real service suites against both schemas. The last swap ran them both ways before merging, and should be the bar again (#933).

### Why one step isn't enough

Supabase migrates and Vercel deploys on the same merge, in no fixed order, so a rename shipped with its code fails requests for minutes (`docs/adr/0029-a-plans-day-is-a-routine-workout-means-the-session.md:34`). The same three steps apply:

1. **Expand.** Add views under the new names, plus the `personal_records` twin column.
2. **Swap**, shipped with the code. Rename everything, replace the functions, and add views under the old names.
3. **Contract.** Drop the views, the old column and its trigger.

No app gate is involved, so these can follow each other within days. Last time the three landed in about 24 hours (#916, #933, #955).

After the contract, rolling a backend back past the swap breaks it, as it did for Routines.

## 5. What the last rename cost and missed

From the Linear project "Rename Workouts to Routines" (P-FIT-74) and GitHub:

- **46 issues**, all done: 41 planned on 2026-12-02 and 5 added along the way.
- **40 pull requests** (#913 to #990), +16,908 and −17,322 lines.
- **8 days**, 2026-12-02 to 2026-12-10. Most of it merged in the first 24 hours. Then it waited for the App Store release and the version gate, closed on 2026-12-09 (FIT-1024, FIT-1026).

What slipped through the plan:

| Miss | Fix |
| --- | --- |
| A `GROUP BY` that works on a table but not through a view, found by running old code on the new schema | #929, before the swap |
| The API, MCP and Arnold still named the old keys, so the services couldn't drop them | FIT-1038, FIT-1039, FIT-1040 |
| Shims that did nothing after the contract | FIT-1065 |
| The Workout Session exclusivity skill (a TLA+ model and SQL replay) needed a real re-run, not a text edit | FIT-1066 |
| Three `/v1` descriptions still say "the Workout" | Still open (see section 2) |

The skill matters more this time. It models exactly this table and has 252 matches across `SKILL.md` and `VALIDATION.md`.

FIT-1037 (Ukrainian words breaking mid-word) was found during that project's screenshot checks, but its text says the rename didn't cause it.

## 6. Version facts

- **Minimum supported version: 2.11.0** on every platform. Read from `https://api.fitmeproject.com/v1/client-config` on 2026-12-23.
- **Latest tag: v2.12.1**, 2026-12-19.
- **People by app version, last 14 days** (PostHog, raw SQL on app-open and screen events, test accounts not filtered out, read 2026-12-23):

| Version | People | Last seen  |
| ------- | ------ | ---------- |
| 2.11.1  | 41     | 2026-12-23 |
| 2.12.1  | 6      | 2026-12-23 |
| 2.12.0  | 1      | 2026-12-18 |
| 2.10.0  | 2      | 2026-12-10 |

One person can appear under two versions. Most active people are still on 2.11.1, so a gate raised today would stop most of them until they update.

Every supported build calls the old `/v1/workout-session…` paths. The old paths can go only once the first build using the new ones is the minimum.

## 7. User-facing copy

Users already read "workout" for the session. In the English catalog, 70 of 1,111 strings contain "workout", and only six say "workout session":

| Key | Text | Note |
| --- | --- | --- |
| `arnold.cards.workoutSession.gone`, `.failed`, `.loading` | "This Workout Session isn't available anymore." and similar (`packages/i18n/src/catalogs/en.json:180`) | Could say "workout" |
| `finishWorkout.suggestion.finishHint` | "Finishes this workout session" (`packages/i18n/src/catalogs/en.json:616`) | Read by VoiceOver |
| `counts.workoutSessions_one`, `_other` | "{{count}} workout sessions" (`packages/i18n/src/catalogs/en.json:505`) | No screen uses it; only the package's own test does |

- Those changes go into all 15 catalogs in one pull request (`AGENTS.md:439`). Ukrainian already uses one word for both counts.
- 38 English catalog **keys** carry the name. Renaming them is code, not copy.
- **App Store text needs no change.** No listing says "workout session". The en-US and Italian texts use "session" generically.
- Arnold's prompt already uses "workout" for the training.

## Open questions

None. All of them are answered in [ADR 0036](../adr/0036-a-workout-session-is-a-workout.md).
