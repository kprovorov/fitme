---
status: accepted
date: 2026-12-24
---

# A Workout Session is a Workout, with no old name left behind

ADR 0029 gave the Plan's day the name Routine and left "Workout Session" as the domain term for the training itself, although Users already read it as "workout". It expected this rename once `workouts` no longer meant Routines, which has been true since 2026-12-09. Workout Session becomes Workout everywhere: the glossary, copy, code, mobile routes, the Public API, MCP, Arnold, analytics, the scheduled job and the database. The goal is that nothing current still says "workout session", so names that ADR 0026 and ADR 0029 froze are renamed too, and old names are served only until the minimum version gate has cut off the builds that use them.

"Session" then means a sign-in session or one of Arnold's eve sessions, never training.

What it touches, with the evidence: `docs/research/rename-workout-sessions-to-workouts.md`.

## Considered options

- **Everywhere, nothing frozen (chosen).** One name per concept, the rule of ADR 0012 and ADR 0029. It costs a period of serving two names, and a cut in some analytics and job history.
- **Everywhere but a frozen list.** Analytics, Arnold's tools and the job would keep nine old names for good, in the contracts with the longest memory.
- **The tables only.** It takes on the riskiest step, swapping live tables, and leaves the code translating between two names.
- **Leave it.** Nothing is broken, but the domain keeps a term Users never read.

## Consequences

- **A Workout's parts are named like a Routine's.** The tables are `workouts`, `workout_exercises` and `workout_exercise_sets`, beside `routine_exercises` and `routine_exercise_sets`. The Public API serves `/v1/workouts`, `/v1/workout-exercises` and `/v1/workout-sets`. The three table names belonged to a Plan's tables until December 2026, so a migration or note from before then uses them for Routines.
- **Bare "session" names go too.** `session_finished` and `session_in_progress` become `workout_finished` and `workout_in_progress`, `sessionId` becomes `workoutId`, and an Exercise history entry's `session` becomes `workout`.
- **The database moves in three migrations**, as in ADR 0029: views under the new names, the swap shipped with the code, then the views dropped. Two things are new. The swap replaces the four trigger functions that name the tables, and `personal_records.workout_session_id` gets a `workout_id` beside it, kept equal by a trigger until the old column is dropped, because its table keeps its name.
- **The Public API serves both sets of paths until the gate.** The old paths keep the old error codes and the `session` field. They are removed through the deliberate-removal process once the minimum version is a build that uses the new ones. That minimum is raised within days of the release, not once most installs have updated.
- **MCP serves both sets of tools until ChatGPT has approved the new ones.** Both listings are live, and ChatGPT hides a new tool name until it's approved, so the one-step switch of ADR 0029 would take the tools away from Users. The old tools keep `sessionId` and the new ones take `workoutId`. Until the old ones are deleted, a client lists seven tools twice.
- **Arnold picks names by build.** A build that announces the card `workout` gets `show_workout`, `get_open_workout`, `remove_set_from_workout` and `set_workout_set_note`; any other build keeps the old names until the gate. The Exercise history card's result follows the same rule: its entries carry `workout` for a build that announces the card `workout` and `session` for any other, since installed builds can't draw the card without `session`. The card id is free to reuse: it meant a Routine only in builds before 2.11.0, the current minimum.
- **A saved `show_workout` result may still name a Routine.** Before ADR 0029 that tool answered `{ plan_id, workout_id }`, where `workout_id` was a Routine's id. The new one answers `{ workout_id }`, so a result carrying `plan_id` must never be read as a Workout.
- **Old cards in saved Conversations go.** ADR 0029 kept drawing them with no end date. The code that reads old names (`show_workout_session`, the Routine's `show_workout`, a Plan Proposal's `workouts` and `removed_workout_ids`, an Exercise history entry's `session`) is deleted with the other old names. The messages stay and those cards disappear.
- **Analytics: a second exception to ADR 0026.** `workout_session_id` and `session_id` become `workout_id`, and the screen events follow the new routes. Past events can't be renamed, so charts over them split at the release. `workout_id` already exists in the history, where it holds a Routine's id: 59 events from 2026-11-30 to 2026-12-09, on `Workout Started`, `Workout Completed`, `Plan Update Suggested` and `Plan Update Declined`. A query on `workout_id` has to start after 2026-12-09. Mixpanel's history was never imported (FIT-883 was cancelled), so there is no older data to clash with.
- **The scheduled job is renamed once**, to `forgotten-workouts`: its schedule, function and Sentry monitor. Renaming a schedule resets its state and history, which is why `AGENTS.md` forbids it, and this is a deliberate exception. Runs are idempotent, so a missed or doubled one at the switch is harmless. The old Sentry monitor has to be deleted, or it reports missed check-ins.
- **Copy says "workout" in English**, and every other language uses the word it already has for it. That covers the app, the App Store listing, the site's pages, and the privacy and terms pages, whose updated dates change.
- **Names that already mean the training stay**: `workout_duration`, `workout_count` in the Lifetime totals, `counts.workouts_*`, `get_workouts_history` and the `Workout …` event names.
- **Records keep their wording**: applied migrations, ADRs, research notes and published blog posts. A search of the repo for "workout session" never reaches zero. In the earlier ADRs a "Workout Session" is a Workout, and each has a note saying so.
- **The gate fails open.** A build whose version check fails is let through, so an old build can still call a removed path and get an error.
- **Once the views are dropped, the swap can't be undone by reverting code.**
