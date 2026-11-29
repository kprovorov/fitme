---
name: verify-workout-session-exclusivity
description: "Formally check Fitme's one-open-Workout-Session-per-User rule with TLA+/TLC and replay it in isolated Postgres. Use when changing Workout Session indexes, start/finish/delete transactions, ownership, or concurrency behavior."
---

# Verify Workout Session exclusivity

**Promise:** a User has at most one committed Workout Session whose `finished_at` is NULL, including sessions whose Workout was deleted.

**Harm:** two clients could leave different Workouts open while the app only shows one, hiding the other Workout's in-progress data.

This skill checks this single safety property in a finite model of the database design. It does not prove the TypeScript implementation correct. TLC is used because the risk is the order in which independent transactions read, insert, commit, and roll back. A SQL replay checks that the actual index declaration behaves the way the model assumes.

See [VALIDATION.md](VALIDATION.md) for the maintenance audit, recorded results, and the two deliberately broken variants that this verification caught.

## Run from the repository root

```sh
node .agents/skills/verify-workout-session-exclusivity/scripts/verify.mjs
```

Requirements: Node 24+, Java 11+, and PostgreSQL 17's `initdb`, `pg_ctl`, and `psql` on PATH. Set `PG_BIN` to their directory if needed. On macOS with Homebrew, install with `brew install postgresql@17` and follow its PATH instructions. Never use a hosted or existing project database for this check.

The runner downloads TLC 1.7.4 to the OS temporary directory on first use and verifies SHA-256 `936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88`. `TLA2TOOLS` may point to an existing copy of that exact jar; `JAVA` may select the Java binary. Local execution needs permission to create sockets. The SQL replay creates a fresh Postgres cluster in the output directory, listens only on its private Unix socket, and stops the cluster in `finally`. It strips inherited `PG*` environment settings from every Postgres subprocess so libpq cannot redirect the explicit socket connection through `PGHOSTADDR` or `PGSERVICE`, and sets `LC_ALL=C` for them (matching `initdb --no-locale`), since on macOS a postmaster started with no locale in its environment aborts with "postmaster became multithreaded during startup". `PG_BIN` is resolved by the runner before that filtering. It never reads project environment files or connection URLs.

Output goes to a new `fitme-session-proof-*` directory in the OS temp directory. The printed path contains:

- `WorkoutSessions.tla`, `same-user.cfg`, `two-users.cfg`, `view.mjs`: exact inputs to TLC.
- `same-user.out`, `two-users.out`: full checker results and counterexamples.
- `source.json`: source checkout, extracted index SQL, and modeled key.
- `sql-replay.txt`, `postgres.log`: real SQL outcomes and temporary server log.

Exit 0 means both models and the SQL replay passed. Exit 1 with `FAIL: model and SQL agree` means the property failed in both. An unsupported declaration, a later migration touching the table, a model/SQL disagreement, a missing tool, or a checker error is a verification failure, never a pass. Resolve that failure before relying on the check.

## Read every result with /statechart

Read and follow the installed pstack **`/statechart`** skill for every TLC result, passing the generated model, the relevant generated config, and `view.mjs`. Find its current installation instead of copying its commands or paths into this skill. Give it a fresh output directory for each config. Its report explains invariant violations as shortest paths in the code's terms; when its chart budget permits, a passing result gives the system's statechart. Over the chart budget, a complete TLC pass remains valid even when no chart is produced. If it cannot install TLC itself (no `mise`), point its `TLA2TOOLS` at the pinned jar this runner caches in the OS temporary directory and `JAVA` at your Java binary.

For chart-only preparation without running Java or Postgres:

```sh
node .agents/skills/verify-workout-session-exclusivity/scripts/verify.mjs --prepare-only
```

Read a failure as a sequence such as: both callers see no open Workout Session; one insert commits; the other insert commits; the User now has two open Workout Sessions. Do not weaken `OneOpenPerUser` or restrict away that schedule. A modeled failure must also reproduce in SQL. If it does not, treat the model as suspect until you resolve the mismatch. Do not change product code merely to make this skill pass; report a current-code finding first.

## Scope and correspondence to the code

Last manually synchronized with commit **`f8155812a88fa323f3b5e76ccf569b2214ba3e9c`** (equal to remote `main`, fetched and audited on 2026-11-29). Before trusting a check after a change, compare these files to that commit and re-read the covered functions. Move the sync commit forward only after confirming the model still describes them. The 2026-11-29 maintenance audit found the model, bounds, promise, runner and migration guard unchanged: the Plan Proposal save is a new caller of `savePlan`, whose deletion of left-out Workouts is the modeled `RemoveWorkout`, and the Plan request key migration touches `plans` only (see [VALIDATION.md](VALIDATION.md)).

| Real source | Modeled behavior |
| --- | --- |
| `docs/adr/0013-one-open-workout-session-per-user.md`; `GLOSSARY.md` (Workout Session, Discard, Forgotten Workout Session) | `OneOpenPerUser`, the intended property, including orphan sessions. "Finished or discarded" names the two ways an open session ends; a Discard is a deletion. |
| `packages/supabase/supabase/migrations/20261029120000_one_open_session_per_user.sql`: index creation in the final DO block | The runner extracts the actual index declaration; a unique `user_id` index gives `KeyMode = "user"`. A nonunique index gives `"none"`; a unique `workout_id` index gives `"workout"`. Unsupported changes fail closed. |
| `packages/services/src/workout-sessions.ts`: `findOpenSession`, `insertOrResume`, `startWorkoutSession` | `ReadOpen` is a separate READ COMMITTED statement. It does not reserve a key. `Insert` reserves the key; `Conflict` cannot create another row. |
| `packages/db/src/index.ts`: `inRoleTransaction`, `asUser`, `withService` | Insertions stay uncommitted until `Commit`. `Rollback` releases the key and publishes no row. Template-copy statements are inside this transaction but their contents are abstracted away. |
| `packages/services/src/workout-sessions.ts`: `finishWorkoutSession` and `finishForgottenWorkoutSession` (both `finishSession`, claiming through `claimNow` or `claimForgotten`), `deleteWorkoutSession`, `closeForgottenWorkoutSession` with `discardForgottenWorkoutSession` (ADR 0024, `withService`); `packages/services/src/personal-records.ts`: `awardPersonalRecords`, `lockPersonalRecordHistory`, `initializePersonalRecords`; `packages/services/src/weekly-goals.ts`: `recordWeeklyGoal`; `packages/services/src/profile.ts`: `lockProfileUnits` | `Finish` and `Delete` represent commits that release an open session's unique key. Pending finish/delete transactions retain the key until commit; their rollbacks change no relevant state. The Profile/advisory locks, Personal record award, rotation, and Weekly goal write remain inside the same transaction; none reopens or reassigns a session. Historical initialization only reads finished sessions and writes awards/completion, not session rows. Both claims update only a row matching `openSessionOf` (`finished_at IS NULL`, the User's own id), so neither reopens a session: `claimForgotten` writes the last set's `logged_at`, a subquery that is NULL without a logged set, but then its `<= cutoff` condition is NULL too and nothing is updated (a stutter). Discarding a Forgotten Workout Session is `Delete` of an open row, under `FOR UPDATE`, in the caller's one transaction; `closeForgottenWorkoutSession` runs at most one of the two. Their internal data and lock ordering are excluded. |
| `packages/supabase/supabase/migrations/20261031130000_personal_records.sql`; `packages/db/src/schema.ts`: `personalRecords`; `packages/db/src/relations.ts` | The child FK references a session and cascades on its deletion; its policy reads ownership and finished state. It does not write the parent or change its unique index. The reviewed migration's complete SHA-256 is pinned in the runner. |
| `packages/supabase/supabase/migrations/20261124120000_personal_records_write_policies.sql` (FIT-778); `packages/db/src/schema.ts`: the `personal_records_backend_*` policies | Replaces that table's `FOR ALL` write policy with one per write command, the clauses unchanged: `workout_sessions` appears only in the insert and update `WITH CHECK`'s `EXISTS (SELECT …)`. A refused award rolls its finish back, which leaves the session open and the key held (a stutter in the model); no session is written and the index isn't touched. The complete migration SHA-256 is pinned. |
| `packages/supabase/supabase/migrations/20261101100000_workout_session_progress.sql`; `packages/db/src/schema.ts`: `workoutSessionProgress`, `workoutSessionExerciseProgressInPrivate`; `packages/db/src/relations.ts`; `packages/services/src/weekly-goals.ts`: `getWeeklyGoals` | Backfill reads sessions and their children under table locks. Four triggers maintain only progress-cache tables in the source write's transaction; the session trigger copies ownership/timestamps to its cache, never back to the parent. Cache rows cascade on source deletion. Weekly streak reads only the cache and goal log. Trigger failure can roll back a start/finish/delete but cannot create, reopen, or reassign a session or change the unique index. The complete migration SHA-256 is pinned. Cache correctness and its lock ordering are excluded. |
| `packages/db/src/schema.ts`: `workout_sessions` and `workout_sessions_workout_id_fkey` | `RemoveWorkout` models `ON DELETE SET NULL` for a committed session. A NULL Workout does not release the User's key. |
| `packages/services/src/plans.ts`: `updatePlan`, `savePlan` (`deleteLeftOut`, the kept rows' `UPDATE … FROM (VALUES …)`), `createPlan` (its optional `requestKey`); `packages/services/src/plan-proposals.ts`: `savePlanProposal`, `lockPlan`; `apps/arnold/agent/tools/propose_plan.ts`; `packages/services/src/delete-user-data.ts`: `deleteUserData`; `packages/services/src/plan-update.ts`: session timestamp write | Workout replacement and the whole-Plan save's deletion of left-out Workouts can orphan sessions through the same `ON DELETE SET NULL` (`RemoveWorkout`); the save's in-place updates write only Workout `order`, `name` and `description`, never a session or a Workout id. A Plan Proposal's Accept is one `asUser`: `savePlanProposal` (whose `removedWorkoutIds` are left out of `savePlan`, so their sessions, an open one included, become orphans that keep the User's key) or `createPlan` with a request key (a new Plan; a repeat writes nothing). `lockPlan`'s ROW EXCLUSIVE on `workout_sessions` and its Plan/Workout/Exercise/set row locks affect scheduling only; nothing in the save writes a session row. Account deletion removes sessions (`Delete`, one row at a time overapproximates the batch commit for this safety property). Plan Updates only stamp `plan_changes_applied_at`, outside the modeled state. New child-table locks and deletions do not add or reopen sessions. |
| `apps/api/src/services.ts`; `apps/mcp/src/services.ts` | Facades keep start/finish/delete each in one `asUser` transaction. Additional API table locks affect scheduling, not the index or commit boundary. After a start or finish, the API facade reads Previous sets (`withPreviousSets`) and the MCP facade reads Exercise notes (`noted`) in that same transaction before it commits, each only when the result is `started` or `finished`: a read failure there rolls the start back (`Rollback`) or leaves the finish undone (a stutter). |
| `packages/services/src/lifetime-totals.ts`: `getLifetimeTotals`; `packages/services/src/exercises.ts`: `getExerciseHistory`; `packages/services/src/workout-sessions.ts`: `getPreviousSets`, `withPreviousSets`; Arnold's `get_exercise_history`, `get_weekly_goal`, `get_lifetime_totals`, `show_exercise_history`, `show_weekly_goal`, `show_lifetime_totals`, `show_workout_session`, `show_workout` (over `apps/arnold/agent/lib/exercise-history.ts`, `weekly-goal.ts`, `lifetime-totals.ts`) | Read-only over sessions (and the progress cache, or earlier sessions' Exercises and sets); no modeled effect. |
| `packages/services/src/workout-sessions.ts`: `listForgottenWorkoutSessions`, `removeSetFromWorkoutSession`, `setWorkoutSessionSetNote`, `rotateWorkout`; `apps/api/src/services.ts`: `removeSetFromWorkoutSession`, `setWorkoutSessionSetNote`; `apps/mcp/src/services.ts`: `removeSetFromWorkoutSession`; `packages/services/src/plan-update.ts`: set removals; `apps/arnold/agent/tools/get_open_workout_session.ts`, `remove_set_from_workout_session.ts` | The listing reads open sessions without a lock. Removing a set deletes one child row of an open session under its row lock (Arnold's tool calls the same service in one `asUser`); set removals delete Plan sets. A set note row-locks the set's session (`FOR NO KEY UPDATE`, open or finished) and updates only `workout_session_exercise_sets.note`. `rotateWorkout` now also filters on the User. Arnold's read tool only reads. None writes a session row; no modeled effect. |
| `apps/jobs/src/jobs/forgotten-workout-sessions.ts`: `forgottenWorkoutSessions`, `inTransaction`, `defaultDeps`; its entries `src/create-handler.ts` (the schedule, inside the cron monitor) and `src/run-forgotten-workout-sessions.ts` (by hand, local databases only) | The only production caller of the Forgotten Workout Session services: `listForgottenWorkoutSessions` in one `withService` transaction, then each id through `closeForgottenWorkoutSession` in a `withService` transaction of its own, one after another, so each close is one `Finish` or `Delete` (or a stutter) with its own commit. `transaction_timeout` / `statement_timeout` abort a close, which rolls it back (no relevant state change). Overlapping or repeated runs are more concurrent `Finish` / `Delete` callers, which the model already allows in any order. |
| `packages/services/integration/workout-session-lifecycle.test.ts` | Existing service integration tests complement this database-design check; this runner does not execute them. |

The runner rejects a newer migration mentioning `workout_sessions` or its unique index until its impact is reviewed. Reviewed exceptions require exact complete-file SHA-256 values:

| Migration | SHA-256 |
| --- | --- |
| `20261031130000_personal_records.sql` | `bd431d7748c13666b728072e463a35b5c063329902a7a58a58440c736eb39c69` |
| `20261101100000_workout_session_progress.sql` | `7b1a09093747e2e7ac00da82a4acaa40fefcf15dcf35ffc21cbc13ca45ae8653` |
| `20261124120000_personal_records_write_policies.sql` | `d4387eac788bdb8268473caebfa286af3595b1960e525ae7264dc2e1c40d67aa` |
| `20261127120000_workout_sessions_user_started_at_index.sql` | `cc9cb64bb5c8f0552974e74dbe4ebb3470c5e05605e924dabc30e7d2de31f31d` |

`20261127120000_workout_sessions_user_started_at_index.sql` (FIT-851) creates the nonunique `workout_sessions_user_id_started_at_idx` on `(user_id, started_at, id)` for the Previous sets lookup. A nonunique index reserves no key and writes no row, so it has no modeled effect; `packages/db/src/schema.ts` lists it.

Editing any of these files or adding another session-related migration fails closed again. The Weekly goal migration (`20261031120000_weekly_goal_changes.sql`), historical completion migration (`20261031140000_personal_record_initializations.sql`), and Weekly goal bounds migration (`20261101110000_weekly_goal_target_bounds.sql`) write only their own tables and have no modeled effect. `20261109130000_plan_details_optional.sql` relaxes `plans` columns only, and `20261128120000_plan_request_keys.sql` adds `plans.request_key` with its partial unique index on `plans(user_id, request_key)`; neither names `workout_sessions`. `20261126120000_notes.sql` adds a nullable `note` column and its CHECK to `workout_session_exercise_sets` and creates `exercise_notes`; it never names `workout_sessions` or its index, so the guard passes it, and it has no modeled effect. `20261109120000_revoke_anon_table_grants.sql` revokes anon's grants on every `public` table, `workout_sessions` included, without naming it: grants cannot create, reopen or reassign a session or change the index, and RLS/authentication is excluded, so it has no modeled effect. The guard matches table and index names only, so a statement reaching the table through `ALL TABLES IN SCHEMA` or a dynamic `EXECUTE` passes it unseen; review such migrations by hand. The extractor is intentionally narrow, not a general SQL parser. It does not introspect any deployed database or prove that migrations were applied.

**Bounds:** three insertion transactions with fixed Workout choices A, B, A for one User, and a second configuration A, B, C where the third writer belongs to another User. Each configuration starts either empty or with one existing orphan session. Each insertion commits or rolls back once; committed sessions can be finished, deleted, or orphaned in every permitted order. TLC exhausts these finite state spaces without depth limits or state constraints.

**Assumptions:** Postgres enforces nondeferrable unique indexes against committed and uncommitted conflicting keys; ownership is non-NULL and fixed; the initial database satisfies the invariant. Both service preflight reads and direct SQL inserts are allowed, so the property does not depend on clients cooperating. A direct insertion from `ready` deliberately overapproximates callers bypassing the service.

**Excluded:** migration cleanup of preexisting duplicates; RLS/authentication correctness; implementation of Postgres itself; statement-level deadlocks, fairness and eventual success; exact retry counts or response payloads; template contents; finished-session edit restrictions (including the `logSet` row lock, and set notes, the one set write a finished session allows); Personal record, Weekly goal, Weekly streak, Previous sets, and progress-cache correctness; Profile/table/foreign-key/trigger lock ordering, including the Plan Proposal save's; Plan rotation, Plan Updates and Plan Proposals' merge and version marker; the Forgotten Workout Session cutoff, its backdated `finished_at` and its re-check against `logSet` (and ADR 0024's reliance on one open session per User for Personal record order, which this model does not check); ownership reassignment and reopening finished sessions; multi-insert transactions; arbitrarily many Users/requests; deployment drift. No new production insertion or reopen path was found in the maintenance audit. The new progress integration fixture explicitly reopens/rekeys a session via direct SQL; those transitions remain excluded from this model, and those integration tests are not run by this checker. A pass is exhaustive for this finite model, not a proof at every size or of the whole app.

## Prove the checker can fail

After changing this verification or its covered index declaration, run:

```sh
node .agents/skills/verify-workout-session-exclusivity/scripts/mutation-check.mjs
```

After changing the migration guard, also run its scratch-source regressions (no Java or Postgres needed):

```sh
node --test .agents/skills/verify-workout-session-exclusivity/scripts/verify.test.mjs
```

They require the reviewed migrations to prepare successfully, and require an index drop appended to any reviewed file or introduced in a new migration to be rejected (six scenarios).

After changing the SQL runner's process or connection setup, also run its real-Postgres isolation regressions:

```sh
node --test .agents/skills/verify-workout-session-exclusivity/scripts/replay.test.mjs
```

The mutation checker copies the real migration sources into temporary scratch folders, removes `UNIQUE` in one copy, and changes `(user_id)` to `(workout_id)` in another. Each scratch checkout must fail `OneOpenPerUser` in TLC and reproduce two committed open sessions in Postgres. It then reruns the unmodified repository and requires a pass. Repository product code is never mutated. If either mutation is missed, or a tool cannot run, repair the verification before handing it off.

The SQL replay installs the exact extracted index declaration on a minimal `workout_sessions` table. It repeats empty preflight reads followed by competing committed inserts, checks NULL Workout references, then checks rollback, finish, and independent User behavior. It replays a violating schedule; it is not a full database migration or a concurrent service integration suite.

The unique-index reservation and wait assumptions follow [Postgres's index uniqueness rules](https://www.postgresql.org/docs/17/index-unique-checks.html). The checker is the pinned [TLC 1.7.4 release](https://github.com/tlaplus/tlaplus/releases/tag/v1.7.4).

For changes that have drifted without being rechecked, use **`/maintain-formal-verification-skill`** to bring this skill and its coverage record back in line.
