---
status: accepted
date: 2026-12-02
---

# A Plan's day is a Routine; workout means the session

Partly amended by ADR 0036: a Workout Session is now a Workout, and saved Conversations no longer keep their old cards for good.

"Workout" meant two things. In the domain it was a training day inside a Plan. In what Users read it was also the session they train: Start Workout, "Workout Complete!", "2 of 3 workouts" this week, the Workouts count in the Lifetime totals. Home listed a Plan's days under the same word. The Plan's day is renamed Routine everywhere: the glossary, copy in every App language, code, mobile routes, the Public API, MCP, Arnold and the database. "Workout Session" stays the domain term, and a plain "workout" in copy means a Workout Session. This reverses the glossary's earlier "_Avoid_: Routine".

The split is the one Users meet elsewhere. Hevy calls the reusable template a routine, and Apple's HealthKit (`HKWorkout`) and Android's Health Connect (`ExerciseSessionRecord`) both give the word to the activity performed, not the one planned (`docs/research/rename-workouts-to-routines.md`).

## Considered options

- **Routine everywhere (chosen).** One name for one concept across copy, code, contracts and the database, the rule ADR 0012 set.
- **Copy only.** Users read "Routine" while the code, the API and the tables keep "Workout". There is no transition to run, but it leaves two names for one concept.
- **Rename Workout Session to Workout at the same time.** That is where the language is heading. It has to wait: the new meaning would collide with the `workouts` table and the API's `workouts` fields while they still hold Routines.
- **Take "workout" out of the copy altogether.** It is the word Users have for training.

## Consequences

- **The copy rule: the thing in the Plan is a Routine, the thing a User does is a workout.** Home's heading, a Plan's counts, Add and Edit, Arnold's card and a Plan Proposal's counts say Routine. Start, Continue, Finish and Discard Workout, "Workout Complete!", the Workout tab, the Weekly goal, the Lifetime totals and History keep "workout". The Ukrainian word is "комплекс", and every other App language uses its own gym word.
- **"Workout duration" stays**, in copy and as `workout_duration`. It says how long the training takes, which is the session's sense of the word.
- **Names Users gave aren't rewritten.** A new Routine is named "Routine A" by default. A User's "Workout A" stays as it is: it's their text.
- **Old names outlive the rename where installed builds depend on them**, as in ADR 0012. Public API responses carry both names (`workouts` and `routines`, `workout` and `routine`), and a request takes either but never both. Once the minimum version gate has cut off every build released before the new names, the old ones are removed through the deliberate-removal process.
- **No old name stays as an alias.** Renaming Workout Session to plain Workout is expected as later, separate work, and by then `workouts` must not still mean Routines.
- **`PUT /v1/plans/{id}/workouts` gets no `routines` twin.** Nothing calls it: not `main`, and none of the supported builds checked (2.6.1, 2.7.2, 2.9.0, 2.10.0). It is removed with the old names, and the whole-Plan save covers what it did.
- **Arnold serves both for a while.** A build that announces the `routine` card gets `show_routine`, and one that announces `workout` keeps `show_workout`. `propose_plan` keeps `workouts`, `removed_workout_ids` and its `workouts_*` counts until the gate, since v2.10.0 parses them, and the new build reads both. The tools only builds before v2.10.0 are offered (`add_exercise_to_workout`, `remove_exercise_from_workout`, `replace_exercise_in_workout`, `display_workout_plan`) keep their names and are deleted once the gate has passed those builds. `get_workouts_history` keeps its name: it reads sessions.
- **Arnold says "routine" to every build at once.** The prompt and what only the model reads (the Plan reads' output) switch in one step, so a build whose screens still say "Workouts" hears "routine" from Arnold until it updates.
- **Arnold's prompt lists the Routine word for each App language**, and a test keeps that list equal to the catalogs. Left alone, the model picks its own translation, which wouldn't match the screens.
- **Saved Conversations keep their old cards.** The app goes on drawing `show_workout` results and the old `propose_plan` names from a Conversation saved on the phone, with no end date, as it does with `display_workout_plan`. This is the one place old names outlive the cut-off: read-only code on the phone, nothing served. The later work on "Workout" decides whether it needs the name `show_workout` back.
- **MCP switches in one step** (`routines`, `routineId`), as it did for Exercise slugs, since clients fetch the tool schemas every session.
- **The tables are renamed behind compatibility views.** Supabase applies migrations and Vercel deploys on the same merge to `main`, in no fixed order, so a rename shipped with its code would fail every Plan and Workout Session request for the minutes between the two. There are three migrations instead. The first adds views under the new names over the old tables. The second is the swap, shipped with the code: the tables take the new names (`routines`, `routine_exercises`, `routine_exercise_sets`) and the views the old ones. The third drops the views. The views are `security_invoker`, so RLS still applies. Writes, `LOCK TABLE`, row locks and RLS were checked through such views on Postgres 17 before this was decided.
- **`workout_sessions` keeps its name, so its `workout_id` can't hide behind a view.** It gets a `routine_id` beside it, kept equal by a trigger until the old column is dropped, as the Exercise slug migration did.
- **Analytics: an exception to ADR 0026.** The new build sends `routine_id` where it sent `workout_id` (`Workout Started`, `Workout Completed`, the Plan Update events) and `routine_count` where it sent `workout_count` (the Plan Proposal events). Charts over them split at the cut-over, and a query has to read both names. The event names stay: `Workout Started`, `Workout Completed` and `Workout Discarded` are about the session.
- **Screen names change with the routes.** The Routine screens move to `/plans/[planId]/routines/[routineId]` with no redirects, since nothing outside the app links into them.
- A bare "Workout" in the ADRs before this one is a Routine. They keep their wording, each with a note. "Workout Session" there is unchanged.
