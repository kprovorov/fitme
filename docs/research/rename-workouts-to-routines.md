# Renaming a Plan's Workout to Routine: what it touches

Research note, 2026-12-02. Facts only, gathered for a later spec. It plans no tickets and sets no order.

## Question

The domain term **Workout** means a Plan's Workout: the template a User trains from, in rotation order inside a Plan. What would renaming it to **Routine** involve, and what limits that rename?

## Summary

- The glossary lists "Routine" as a term to avoid for Workout (`GLOSSARY.md:25`). It was added on purpose in #394 (commit `6a59fe20`). So the rename reverses a recorded decision. Yet the en-US App Store subtitle already says "Routine" (`apps/mobile/store.config.json:7`), and the Figma frame for the Workout carousel is named `Routines` (`apps/mobile/components/workouts/workout-carousel.tsx:27`).
- In User-facing text, "workout" usually means the **performed** thing, not the template: Start Workout, Finish workout, "No workouts yet" in History, "N of M workouts" for the Weekly goal. About 103 of 1,095 English strings contain "workout". Only some of them mean the Plan's Workout (see [User-facing text](#2-user-facing-text)).
- Several things can't simply be renamed in place:
  - Public API `/v1` is additive only, and oasdiff enforces it. Affected: `PUT /v1/plans/{id}/workouts`, `workouts`, `workout`, `workout_id`, `workout_duration`, `PlanWorkout`.
  - MCP inputs (`workouts`, `workoutId`).
  - Arnold tool names and the `workout` card id, which installed builds announce and saved Conversations hold.
  - Analytics properties (`workout_id`), frozen by ADR 0026.
  - Mobile route paths, which double as analytics screen names.
- The repo has a full precedent for a domain-wide rename: **Coach → Arnold** (ADR 0012, FIT-287 to FIT-298). It renamed the DB table in place, kept the old API route and codes until the minimum version gate cut off old builds, and then removed them through the oasdiff allowlist. **Exercise ids → slugs** (expand/contract migrations) is the precedent for a column change.
- On a rough count, non-session `workout` appears about 11.7k times in 483 tracked files. Hot spots: `packages/services` (`plans.ts`, `workout-edits.ts`), `apps/mobile` (`lib/plan-draft.ts`, the fake Public API), the migrations, `apps/arnold` (`plan-proposals.ts`), `AGENTS.md`.
- Industry usage: Hevy calls the template a "routine". Strong calls it a "Workout Template". Apple's `HKWorkout` and Health Connect's `ExerciseSessionRecord` both name the **performed** activity, and the planned one is a separate type.
- No Linear issue or project proposes this rename. The search for "routine" matched only incidental mentions.

## Terms in scope vs out of scope

| Term / usage | Same concept as a Plan's Workout? | Would a rename plausibly touch it? |
| --- | --- | --- |
| **Workout** (`GLOSSARY.md:25`): "A single training day inside a Plan: an ordered list of exercises with target sets." | Yes: the concept being renamed. | Yes. |
| **Next Workout** (`GLOSSARY.md:27`) | Yes: a Workout picked by rotation. | Yes, by derivation ("Next Routine"). |
| **Workout Exercise** / Workout Exercise set (tables `workout_exercises`, `workout_exercise_sets`, `packages/db/src/schema.ts:294`, `:342`) | Yes: children of the Plan's Workout. | Yes, if the rename reaches names in code and the DB. |
| **Cover** (`GLOSSARY.md:61`, "assigned to a Workout") | Belongs to a Workout. | Only its wording. |
| **Workout Session** (`GLOSSARY.md:29`): "One occurrence of a User performing a Workout" | No: a performed instance. | Only its definition's wording. Its name stays unless decided otherwise. |
| **Workout Session Exercise** / its sets | No: session side. | No (same as above). |
| **Workout duration** (`plans.workout_duration`, `schema.ts:194`; `planEditor.duration`) | A Plan detail: the target length of each of its Workouts (ADR 0017). | Plausibly ("Routine duration"). It is a Plan column and a `/v1` field. |
| **Workout tab** (Home, `tabs.workout` = "Workout", `apps/mobile/lib/tabs.ts:8`) | Mixed. The tab shows the carousel of the active Plan's Workouts, plus Start / Continue and This Week (sessions). | Open question. It's a tab title, not the entity. |
| **Weekly goal** "Workouts a week" (`planEditor.frequency`, `history.weeklyGoal.progress_*`) | No: it counts finished Workout Sessions (`GLOSSARY.md:35`). | No. It stays a count of sessions. |
| Counts "3 workouts" (`counts.workouts_*`, `profile.totals.workouts`, `history.stats.workouts`, Lifetime totals `workout_count`) | Mostly no: they count Workout Sessions. Lifetime totals' `workout_count` is the count of qualifying sessions (`apps/api/openapi.json:1528`). | No, except where the count is of a Plan's Workouts (`arnold.proposal.savedChanges.workouts*`, `arnold.proposal.savedNewPlanCounts.workouts_*`, `plans.noWorkouts.*`). |
| "Start / Continue / Finish / Discard Workout", "Workout Complete!", `workoutSummary.*`, `finishWorkout.*`, `discardWorkout.*` | No: these act on a Workout Session. | No, unless the copy itself is reworded. |
| "workout plan" (`planner.title` "Create Workout Plan", `plans.create`, `display_workout_plan`) | Means a Plan. | Only as wording. |

## 1. Domain docs

- `GLOSSARY.md:25` defines Workout and lists **"_Avoid_: Routine"**. Commit `6a59fe20` ("docs: Workout Covers in the glossary and ADR 0014 (#394)") added that line on purpose. Its message says it "lists Routine under Workout's terms to avoid".
- Neighbouring entries depend on the word: Plan ("A multi-workout training programme … workout duration may be left unset", `GLOSSARY.md:23`), Next Workout (`:27`), Workout Session (`:29`), Discard (`:31`, "its Workout keeps its place in the Plan"), Plan Update (`:45`, "suggests to its Workout"), Cover (`:61`, "_Avoid_: … workout image"), Plan Proposal (`:79`). The intro line says "builds workout plans … and logs workout sessions" (`GLOSSARY.md:3`).
- ADRs that name the Plan's Workout as an entity:
  - **0013**: one open Workout Session per User. Starting "any Workout of their Plan" (`docs/adr/0013-one-open-workout-session-per-user.md:8`). It also quotes a Postgres object, `20261003000000_one_open_session_per_workout.sql` (`:19`).
  - **0014**: Workout Covers, title and body (`docs/adr/0014-workout-covers-are-library-content-assigned-by-the-server.md:6-21`). It mentions "The Workout cards on the Workout tab", the id stored on the Workout, and `MAX_WORKOUTS_PER_PLAN`.
  - **0016**: whole-Plan save keeping ids. Covers `PUT /v1/plans/{id}/workouts` and the Workout id behaviour (`docs/adr/0016-the-plan-builder-saves-the-whole-plan-keeping-ids.md:10-21`).
  - **0017**: optional Plan details, including `workout_duration` (`docs/adr/0017-plan-details-beyond-name-and-frequency-are-optional.md:8`).
  - **0022**: the slug rewrite touches `workout_exercises` (`docs/adr/0022-the-library-is-replaced-and-stored-slugs-rewritten.md:31-32`).
  - **0027**: Plan Proposals. "A proposal to change a Plan carries only the Workouts it changes" and "a finished Workout moving to the end of the rotation" (`docs/adr/0027-arnold-changes-plans-through-plan-proposals.md:23-27`).
  - **0026**: event and property names are frozen (see [Analytics](#analytics-events-and-properties)).
  - **0011**: the Public API ADR doesn't mention Workout (no matches). It is the source of the `/v1` contract.
- ADRs that mention "workout" only as Workout Session: 0015, 0023, 0024, 0025.
- "Routine" already appears in tracked files outside the glossary:
  - en-US App Store subtitle "Gym Log, Routine & PR Tracker" (`apps/mobile/store.config.json:7`).
  - The Figma frame name `Routines` for the Workout carousel (`apps/mobile/components/workouts/workout-carousel.tsx:27`).
  - Site meta keywords "workout routine" (`apps/site/app/layout.tsx:26`).
  - The launch blog post, "A diverse workout routine is key to success" (`apps/site/blog/2025-03-17-fitme-is-officially-live.mdx:31`). There "routine" means a regimen, not the entity.

## 2. User-facing text

**Catalogs** (`packages/i18n/src/catalogs/*.json`, 15 App languages):

- English has 1,095 strings. 103 of their values contain "workout", by section: `arnold` 16, `planEditor` 13, `history` 9, `planner` 8, `finishWorkout` 6, `discardWorkout` 5, `home` 5, `plans` 5, `workoutSummary` 5, `counts` 4, `measurementSystem` 4, `plannedWorkout` 4, `startWorkout` 4, `planUpdate` 3, `profile` 3, `workoutCard` 2, `workoutSession` 2, plus one each in `auth`, `deleteAccount`, `notes`, `planBuilder`, `tabs`.
- 155 English keys contain "workout" in the key name. Most are session sections (`workoutSession` 28, `finishWorkout` 15, `discardWorkout` 12, `workoutSummary` 12, `startWorkout` 8). There are also `arnold.status.tools.<tool>` keys named after Arnold tools (`add_exercise_to_workout`, `show_workout`, `display_workout_plan`, …).
- Other catalogs have 145 to 175 such keys (more plural forms).

English strings that mean the **Plan's Workout**:

- the editor: `planEditor.workouts`, `addWorkout`, `newWorkoutName` "Workout {{letter}}", `noWorkouts`, `workoutNeedsFixing`, `workout.title` "Edit Workout", `workout.namePlaceholder`, `workout.noExercises`, `workout.errors.nameRequired`
- the Workout screen: `plannedWorkout.*` ("This workout has no exercises yet.", "This workout no longer exists", "Edit Workout", load error)
- headings: `home.workouts`, `plans.noWorkouts.*`
- the Workout card: `workoutCard.toWorkout`, `workoutCard.openHint`; Arnold's card: `arnold.cards.workout.*`
- proposal counts: `arnold.proposal.savedChanges.workouts{Added,Changed,Removed}_*`, `arnold.proposal.savedNewPlanCounts.workouts_*`, `arnold.proposal.unchanged_*`
- other: `planUpdate.description` "Save today's changes to {{workout}} in {{plan}}", `workoutSummary.next` "Next: {{workout}}", `planBuilder.byHandHint`

The rest mean a Workout Session, a count of sessions, or "workout" as a generic word ("workout history", "your workouts").

**How each language translates Workout today.** Keys checked: `tabs.workout`, `planEditor.addWorkout`, `planEditor.newWorkoutName`, `home.workouts`, `startWorkout.start`, `counts.workouts_other`, `counts.workoutSessions_other`.

| Language | Workout (Plan's) | Workout Session count | Notes |
| --- | --- | --- | --- |
| en | Workout | workout sessions |  |
| uk | Тренування | тренування | Workout and Workout Session counts are **the same word** (`counts.workouts_other` = `counts.workoutSessions_other` = "{{count, number}} тренування"). |
| es | entrenamiento (tab "Entreno") | sesiones de entrenamiento | `arnold.emptyState.description` already renders "workouts" as **"rutinas"** ("Sobre tu entrenamiento, planes y rutinas", es.json:40). |
| ca | entrenament (tab "Entrena") | sessions d'entrenament | same: **"rutines"** (ca.json:40) |
| de | Training | Trainingseinheiten |  |
| fr | séance (tab "Entraînement") | séances d'entraînement |  |
| it | allenamento | sessioni di allenamento |  |
| nl | Training | trainingssessies |  |
| pl | trening | sesji treningowej |  |
| pt-BR / pt-PT | treino | sessões de treino |  |
| ja | ワークアウト | 回のワークアウト |  |
| ko | 운동 | 운동 …회 |  |
| zh-Hans / zh-Hant | 训练 / 訓練 | 次训练 / 次訓練 |  |

No other catalog uses a routine-like word (searched for rutin/routine/rotina/ルーティン/루틴/рутин).

**The translation rule.** A PR that changes an English string updates every App language in the same PR (`AGENTS.md`, packages/i18n, "The rule"). `checkCatalogs` fails on a missing key, a plural without the language's forms, or mismatched placeholders (`packages/i18n/src/check.ts`). Renaming placeholders such as `{{workout}}` / `{{workouts}}` therefore has to happen in all 15 catalogs at once.

**App Store listing** (`apps/mobile/store.config.json`, 15 Listing locales). Count of "workout" per locale: en-US 11, de-DE 5, nl-NL 5, most others 1 (the keyword `workout`), ca/ja/ko/zh 0.

- en-US title is "Fitme: AI Workout Planner" and the subtitle "Gym Log, Routine & PR Tracker".
- Locales whose subtitles already use a routine word: es-ES "Diario, rutinas y récords", ca "Diari, rutines i rècords", ko "헬스 기록, 루틴과 개인 기록".
- Listing changes go through PRs and are pushed by release CI. Every locale's release notes are updated per release (`AGENTS.md`, apps/mobile, App Store listing paragraph).

**Site** (`apps/site`): about 77 non-session occurrences across 13 files. Hot spots: the launch blog post (16), `components/home/features.tsx` (9), the privacy policy (6), `hero.tsx` (4), `faq.tsx` (4), terms (4). Almost all use "workout" as a generic word ("workout planner", "your workouts"), not the entity.

**Marketing screenshots**: `marketing/screenshots/` has about 194 hits. Most come from `capture-manifest-2026-11-21.json` (135). The App Store Screenshot sets are images of the app's UI, so they'd show whatever the catalogs say when captured.

Figma (the `Fitme` file) wasn't accessible for this note.

## 3. Public contracts that can't just be renamed

### Public API `/v1`

- The rule: "`/v1` is additive only: a breaking change means `/v2`" (`AGENTS.md:294`). `.github/oasdiff/check-api-breaking.sh` "Fails on a breaking change (removed or renamed route, field or parameter, narrowed type)" (lines 2-4). `severity-levels.txt` raises every removal to a warning, and warnings fail too.
- A deliberate removal happens "only after the minimum version gate has cut off every build that reads the field". Its lines are copied into `.github/oasdiff/allowed-breaking-changes.txt` (currently empty), naming the minimum app version that made it safe (`AGENTS.md:342`; the apps/api section points to that process at `:294`).
- Plan-Workout surface in `apps/api/openapi.json`:
  - Path `PUT /v1/plans/{id}/workouts` (`openapi.json:3504`; route `apps/api/src/routes/plans.ts:418`).
  - Schemas `PlanWorkout` (`:652`), `NewPlanWorkout`, `ReplacePlanWorkouts`, `SavedPlanWorkout`, `WorkoutSummary` (`:524`, the Workout summary inside `PlanSummary`).
  - Property `workouts` on `PlanSummary`, `Plan`, `NewPlan`, `ReplacePlanWorkouts`, `SavedPlan` and `/v1/plans/active` (e.g. `:500`, `:622`, `:812`, `:909`, `:983`).
  - Property `workout_duration` on `PlanSummary`, `Plan`, `NewPlan`, `SavedPlan`, `PlanChanges` (e.g. `:494`, `:613`).
  - Property `workout` (the Plan's Workout a session came from, nullable) on `WorkoutSession` (`:1579`), `PlanUpdate` (`:1760`), `WorkoutSessionSummary` (`:2020`).
  - Property `workout_id` on `StartWorkoutSession`, the body of `POST /v1/workout-sessions` (`:1713`).
  - The file has 203 lines matching "workout" in total.
- Session-side names (`/v1/workout-sessions…`, `/v1/workout-session-exercises…`, `/v1/workout-session-sets…`, `WorkoutSession*` schemas) are the Workout Session concept. `LifetimeTotals.workout_count` (`:1528`) counts Workout Sessions.
- The shared client's types (`packages/api-client/src/schema.ts`, 101 hits) are generated from `openapi.json`. CI fails when they're stale (`AGENTS.md`, packages/api-client). The mobile app and web consume them (`apps/mobile/hooks/queries/plans.ts:28` `PlanWorkout`).

### MCP tools (`apps/mcp/src/tools/`)

- No MCP tool _name_ contains the Plan's Workout. The tool names with "workout" are all Workout Session tools: `get_workout_session`, `list_workout_sessions`, `start_workout_session`, `finish_workout_session`, `delete_workout_session`, `remove_set_from_workout_session`, `set_workout_session_set_note` (`sessions.ts:38-266`, `notes.ts:160`).
- Plan-Workout **inputs**:
  - `workouts` on `create_plan` / `update_plan` (`plans.ts:85`, `:127`; schema `workoutsSchema`, `plan-schemas.ts:50-69`)
  - `workout_duration` (`plan-schemas.ts:97`)
  - `workoutId` on `start_workout_session`, described as "Plan workout id (workouts.id)" (`sessions.ts:133-135`)
- Many descriptions use the word in this sense: `plans.ts:40`, `:53`, `:81`, `:113`; `sessions.ts:34`, `:131`, `:243`.
- Precedent: when Exercises moved to slugs, MCP switched in one step, since "MCP clients fetch tool schemas every session" (`AGENTS.md:418`).
- MCP usage analytics record argument names as `$mcp_input_keys` (`apps/mcp/src/analytics.ts:46`; ADR 0028), so renamed inputs show up under new keys there.

### Arnold

- `@fitme/core`'s `arnoldToolNames` and `arnoldCards` (`packages/core/src/arnold.ts`):
  - Plan-Workout tool names: `add_exercise_to_workout` (`:37`), `remove_exercise_from_workout` (`:47`), `replace_exercise_in_workout` (`:50`), `show_workout` (`:57`). `display_workout_plan` (`:39`) means a Plan.
  - Session ones: `get_open_workout_session`, `get_workouts_history`, `remove_set_from_workout_session`, `set_workout_session_set_note`, `show_workout_session`.
  - Card ids: `{ id: "workout", tool: "show_workout" }` (`:11`) and `workout_session` (`:13`).
- Tool files follow the tool name (`apps/arnold/agent/tools/*.ts`). `test/tool-names.test.ts` holds every file to `arnoldToolNames` (`AGENTS.md`, apps/arnold tools list).
- Tool inputs and outputs:
  - `show_workout` takes `workout_id` and answers `{ plan_id, workout_id }` (`apps/arnold/agent/tools/show_workout.ts:18-43`).
  - `add_exercise_to_workout` takes `workout_id` (`:55`).
  - The Plan edits take `workout_exercise_id` (`remove_exercise_from_workout.ts:12-30`, `replace_exercise_in_workout.ts:15-55`).
  - `propose_plan` takes `workouts` and `removed_workout_ids` (`apps/arnold/agent/lib/plan-proposals.ts:138-143`).
  - `display_workout_plan` takes `workouts` (`display_workout_plan.ts:65`).
- Installed builds and saved Conversations:
  - Each send carries the build's `cards` list. Arnold keeps only ids `isArnoldCardId` knows and drops unknown ones (`apps/arnold/agent/lib/client-context.ts:103`). An installed build that sends `"workout"` would lose the Workout card if the id were renamed without keeping the old one.
  - The app draws a card from the tool name in a saved Conversation's event log (`apps/mobile/components/chat/cards/registry.ts:25` `show_workout`). An old Conversation's `show_workout` results need that registry entry, or they draw nothing.
  - `display_workout_plan` is kept drawable for that same reason (`AGENTS.md:718`).
  - The mobile status line is keyed by tool name (`arnold.status.tools.<tool>`).
- System prompt: `apps/arnold/agent/instructions.md` has 36 lines with "workout". In the Plan sense: "workout IDs", "Never leave a workout of the plan with zero exercises", "a workout day", "preferred workout duration" (`:31`, `:39-49`). In the session sense: "workout history", `get_workouts_history` (`:58-65`).
- The evals' fixtures and assertions use the same names (`apps/arnold/evals/`, counted under apps/arnold tests).

### Analytics events and properties

- ADR 0026: "Event and property names are frozen as Segment sent them, inconsistencies included … Mixpanel's history is imported under those names and the import can't rename, so a rename would split every chart at the cut-over" (`docs/adr/0026-product-analytics-go-straight-to-posthog-in-the-us.md:23`). The tracking plan repeats it: "The names and property names are the ones already in the history, kept exactly as they are (ADR 0026)" (`apps/mobile/lib/analytics.ts:66-71`).
- Plan-Workout names in the tracking plan:
  - property `workout_id` on `Workout Started` / `Workout Completed` (`WorkoutSessionProperties`, `analytics.ts:46-50`, `:104`, `:107`) and on the Plan Update events (`PlanUpdateProperties`, `:31-35`)
  - `workout_count` on the Plan Proposal events (`:61`), which counts the Plan's Workouts
- `Workout Started`, `Workout Completed` and `Workout Discarded` are named after the **session**, not the Plan's Workout.
- Screen events are named by route template (`/plans/[planId]`, …) through `screenNameOf` (`AGENTS.md:161`). Renaming the route path renames the screen events too.

### Mobile routes, deep links, keys

- Plan-Workout routes:
  - `apps/mobile/app/plans/[planId]/workouts/[workoutId]/index.tsx` (the Workout screen)
  - nested session routes under it: `…/workouts/[workoutId]/sessions/[sessionId]/…`
  - the editor's `app/plans/[planId]/edit/workouts/[workoutKey].tsx`
- The app scheme is `fitme` (`apps/mobile/app.json:8`). The web app's `apple-app-site-association` has no `applinks`: "the app has no universal links" (`AGENTS.md:221`). No external deep link into these paths was found. Internal `router.push` paths and screen-event names use them.
- No MMKV key or react-query key names the Plan's Workout. Workout reads go through the Plan's own query `["plan", { id }]`. The workout-named keys are all session ones (`["workout-session"]`, `["open-workout-session"]`, `hooks/queries/workout-sessions.ts:42`, `:166`).

### The mechanism for retiring old contracts

- The minimum version gate (`AGENTS.md:688`): `GET /v1/client-config` serves `MIN_APP_VERSION` / `MIN_APP_VERSION_IOS` / `_ANDROID`, set directly in the `fitme-api` Vercel project (`AGENTS.md:772-773`). Builds below it see the update-required screen.
- ADR 0012 shows the pattern for a rename: "Old names outlive the rename where installed builds depend on them. `GET /v1/coach/models`, `coach.fitmeproject.com` and the `coach_pro_required` / `coach_pro_check_unavailable` codes keep working next to their `arnold` replacements until the minimum version gate has cut off builds that use them" (`docs/adr/0012-the-ai-is-arnold-coach-means-a-human.md`, Consequences). The removal landed later: `cdab28d4` "remove the legacy Coach names (FIT-297)", then `dbf0cbb9` "empty the oasdiff allowlist now that /v1/coach/models is gone (FIT-298)".

## 4. Database

Plan-Workout objects (generated `packages/db/src/schema.ts`; `packages/supabase/src/database.types.ts`):

- `workouts` (`schema.ts:623`): `cover`, `description`, `name`, `order`, `plan_id`. Index `workouts_plan_id_idx`, FK `workouts_plan_id_fkey` (cascade), policy `workouts_all`, check `workouts_order_positive`.
- `workout_exercises` (`schema.ts:342`): column `workout_id`, index `workout_exercises_workout_id_idx`, FK `workout_exercises_workout_id_fkey`, `workout_exercises_request_key_key`, `workout_exercises_order_positive`, policy `workout_exercises_all`.
- `workout_exercise_sets` (`schema.ts:294`): column `workout_exercise_id`, FK, `workout_exercise_sets_request_key_key`, `_order_positive`, `_exercise_id_idx`, policy `workout_exercise_sets_all`.
- `plans.workout_duration` (`schema.ts:194`).
- On the session side, a link to the Plan's Workout: `workout_sessions.workout_id` (`schema.ts:574`) with `workout_sessions_workout_id_idx` and `workout_sessions_workout_id_fkey`.
- pgTAP tests that name them: `table_grants.test.sql:33-39`, `plan_id_indexes.test.sql:8-9`, plus `plan_update_schema`, `user_isolation`, `exercise_slugs`, `one_open_session_per_user`, `retired_user_ids`, `workout_sessions_rls` (all under `packages/supabase/supabase/tests/database/`).
- The only remaining public function is `current_user_id()`. The legacy RPCs that took `p_workout_id` were dropped (FIT-339). So no live function signature carries the name, only historical migrations: 28 of 51 migration files mention the Plan-Workout tables or columns.

Session tables are out of scope by the glossary: `workout_sessions`, `workout_session_exercises`, `workout_session_exercise_sets`, `workout_session_progress`, private `workout_session_exercise_progress`.

**How this repo has renamed things:**

- In place: `20261024140000_arnold_sessions.sql` renamed `coach_sessions` to `arnold_sessions` with `ALTER TABLE … RENAME`, then renamed its constraint, index and policies. "A rename only: rows (tombstones included), RLS, grants and the reject_retired_user_id trigger carry over with the table."
- Expand/contract for a column swap, while installed apps and services sent both shapes:
  - `20261022120000_exercise_slugs_expand.sql` added `exercise_slug` beside `exercise_id`, filled it, and kept both in step with a sync trigger.
  - `20261024130000_exercise_slugs_contract.sql` dropped the trigger, the old columns and the `exercises` table.
- The Data API is closed (ADR 0019), so no client reads Postgres table names directly. Only the backend apps do, through the generated Drizzle schema (ADR 0003). After a migration, `schema.ts`, `relations.ts` and `database.types.ts` are regenerated and CI fails when they're stale (`AGENTS.md`, packages/db and CI/CD).

## 5. Code identifiers

Method: a regex over `git ls-files` counts occurrences of `workout` **not** followed by `session(s)` (with or without `_`, `-` or a space). This overcounts, because it includes the Workout tab, "Start Workout" copy and the word "workout" in prose. Treat it as an upper bound for the Plan-Workout concept. Total: about 11,660 hits in 483 files.

| Workspace | Files | Hits (non-test / test) |
| --- | --- | --- |
| apps/mobile | 193 | 4,103 (1,538 / 2,565) |
| packages/services | 28 | 1,730 (990 / 740) |
| packages/supabase (mostly migrations) | 38 | 1,209 (1,111 / 98) |
| apps/api | 36 | 969 (319 / 650) |
| apps/arnold | 66 | 877 (363 / 514) |
| packages/i18n | 21 | 862 (827 / 35) |
| AGENTS.md | 1 | 472 |
| apps/mcp | 17 | 374 (122 / 252) |
| marketing | 5 | 194 |
| docs | 20 | 168 |
| packages/core | 14 | 156 |
| .agents (skills) | 8 | 129 |
| packages/db | 4 | 115 |
| packages/api-client | 1 | 101 (generated) |
| apps/site | 13 | 77 |
| others (integrations, scripts, GLOSSARY, web, library, library-bundle, library-sdk, README) | — | under 40 each |

Biggest single files:

- `packages/services/src/plans.ts` (319)
- `apps/mobile/test-utils/fake-public-api.ts` (229)
- `apps/mobile/lib/plan-draft.ts` (208)
- `packages/services/src/workout-edits.ts` (200)
- the two exercise-slug migrations (182, 176)
- `packages/services/integration/workout-session-lifecycle.test.ts` (164)
- `apps/mobile/__tests__/plan-workout-editor.test.tsx` (158)
- `apps/arnold/agent/lib/plan-proposals.ts` (153)
- `packages/services/src/plan-update.ts` (147)
- `packages/services/src/plan-proposals.ts` (140)
- `apps/api/src/routes/plans.ts` (102)

Mobile directories and components named after the concept: `components/workouts/` (carousel, cards), `app/plans/[planId]/workouts/`, the Workout editor `components/plans/workout-editor-view.tsx`, `PlanWorkout` / `PlanExercise` types.

## 6. Industry naming (primary sources)

- **Hevy**: "A gym routine on Hevy is a workout you create once and use as many times as you want." Its FAQ adds: "A routine is a workout template you can reuse unlimited times." ([hevyapp.com/features/gym-routines](https://www.hevyapp.com/features/gym-routines/)). Its help center has an article titled "Workouts vs Routines in Hevy" ([help.hevyapp.com](https://help.hevyapp.com/hc/en-us/articles/33703513582871-Workouts-vs-Routines-in-Hevy-What-They-Mean-and-How-to-Use-Them)), but the page refused automated fetches (403), so its text isn't verified here. In Hevy a _workout_ is the logged session.
- **Strong**: the help center's category is "Using Workout Templates": "Use Templates to save time when recording workouts" ([help.strongapp.io](https://help.strongapp.io/), category path `/category/150-workoutsroutines`).
- **Fitbod**: a search result summary of its help center describes "Saved Workouts" and "Create Workout From Scratch" ([help.fitbod.me](https://help.fitbod.me/hc/en-us/articles/360006335593-Editing-Workouts-in-Fitbod)). The help center refused direct fetches (403), so this is **not verified** from a first-party page.
- **Apple HealthKit**: `HKWorkout` is "A workout sample that stores information about a single physical activity". It "records a summary of information about a single physical activity (for example, the duration, total distance, and total energy burned)" ([developer.apple.com/documentation/healthkit/hkworkout](https://developer.apple.com/documentation/healthkit/hkworkout)). That's the performed activity. Planned workouts live in WorkoutKit (`CustomWorkout`, `WorkoutPlan`), but this note didn't verify that from a first-party page.
- **Google Health Connect**: `ExerciseSessionRecord` "Captures any exercise a user does" ([reference](https://developer.android.com/reference/androidx/health/connect/client/records/ExerciseSessionRecord)). `PlannedExerciseSessionRecord` "Captures a planned exercise session, also commonly referred to as a training plan", and links to the session that completed it via `getCompletedExerciseSessionId` ([reference](https://developer.android.com/reference/androidx/health/connect/client/records/PlannedExerciseSessionRecord)).

## 7. Prior discussion

- Git: `git log --all -i --grep=routine` finds one commit, `6a59fe20` (#394, 2026-10-30). It _added_ Routine to Workout's avoid list.
- Linear (team Fitme, searched for "routine", archived included): no project, and no issue proposing the rename. The four matches are incidental:
  - [FIT-467](https://linear.app/provorov/issue/FIT-467/aso-ship-new-en-uk-app-store-metadata-in-storeconfigjson), the ASO listing, probably the "Routine" subtitle
  - [FIT-445](https://linear.app/provorov/issue/FIT-445/workout-tab-fitme-logo-in-the-nav-bar-plan-menu-behind-a-sliders), Workout tab redesign
  - [FIT-330](https://linear.app/provorov/issue/FIT-330/clear-the-transitive-advisories-in-mcp-site-and-mobile-tooling-with-a)
  - [FIT-126](https://linear.app/provorov/issue/FIT-126/pull-requests-that-change-a-protected-path-get-the-riskhigh-label)

  None was read in full.

- Precedent rename project: Coach → Arnold, FIT-287 to FIT-298:
  - `d71704f1` glossary + ADR 0012
  - `325b9041` app move
  - `e4b91343` table rename
  - `9ded21c7` legacy-compatible route and codes
  - `8395b724` env vars with old-name fallbacks
  - `cdab28d4` legacy names removed
  - `dbf0cbb9` oasdiff allowlist emptied

## Constraints and open questions

Hard constraints:

- `/v1` is additive only. Removing or renaming any Plan-Workout path, field or schema needs a `/v2`, or the deliberate-removal process, gated on the minimum version (`AGENTS.md:294`, `:342`; `.github/oasdiff/check-api-breaking.sh`). Adding `routines` / `routine_id` beside the old names is allowed by the check.
- Analytics event and property names are frozen (ADR 0026:23). `workout_id`, `workout_count` and the `Workout *` events stay unless the chart split is accepted.
- Renaming mobile route paths renames screen events (`screenNameOf`, `AGENTS.md:161`).
- Arnold's card id `workout` and tool `show_workout` are sent and held by installed builds and saved Conversations (`client-context.ts:103`, `registry.ts:25`). Unknown card ids are silently dropped.
- Every catalog changes together, and `checkCatalogs` enforces keys, plural forms and placeholders across all 15 languages.
- The glossary records "Routine" as a term to avoid (`GLOSSARY.md:25`, commit `6a59fe20`). The spec has to reverse that decision explicitly.

Open questions:

- Scope: copy only, or also code, API and DB? ADR 0012 chose "one name across copy, code and infra" for Arnold, explicitly rejecting "two names for one concept".
- Does "Workout Session" stay, or does it follow the new name? Its definition says "performing a Workout" (`GLOSSARY.md:29`). If Workout becomes Routine, every Workout Session reads as performing a Routine.
- Many English strings use "workout" for the performed session ("Start Workout", "No workouts yet"). Do those stay "workout"? Then "workout" would mean the session in copy while code says Workout Session.
- In Ukrainian, a Workout and a Workout Session are already the same word ("тренування"). It's unknown whether a distinct Ukrainian word for Routine exists that the catalogs would accept. None is used today.
- es and ca already use "rutinas"/"rutines" in one string, and es-ES, ca and ko use a routine word in the listing subtitle. The other languages give no hint of a natural word.
- What does the Workout tab become (`tabs.workout`)? It shows the Plan's Workouts and the session actions.
- Is `workout_duration` (a Plan detail) part of the rename?
- Could a DB rename be done in place (the `arnold_sessions` precedent), given that every backend app deploys separately from the migration? Or does it need expand/contract (views or dual columns)? Unverified: how deploy order between Supabase migrations and the Vercel apps is handled today.
- Figma uses `Routines` for the carousel frame. Whether Figma names the entity elsewhere wasn't checked: Figma wasn't accessible.
