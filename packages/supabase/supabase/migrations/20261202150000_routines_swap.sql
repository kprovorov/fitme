-- Routines, the swap step (ADR 0029, project "Rename Workouts to Routines").
--
-- The second of three migrations (see 20261202120000_routines_expand.sql):
-- the Plan tables take the Routine names, shipped with the code that uses
-- them. The tables, their columns, indexes, constraints and policies are
-- renamed; the expand's new-name views are dropped and views under the old
-- names take their place over the renamed tables. Code deployed before this
-- migration and code deployed after it both keep working, whichever of
-- Supabase and Vercel finishes first.
--
--   workouts              -> routines
--   workout_exercises     -> routine_exercises      (workout_id -> routine_id)
--   workout_exercise_sets -> routine_exercise_sets  (workout_exercise_id -> routine_exercise_id)
--
-- Nothing else in the schema names these tables by name: no function and no
-- trigger. The policies (these tables' and workout_sessions') and the foreign
-- keys from workout_sessions refer to them by oid and follow the rename on
-- their own. workout_sessions.workout_id, its routine_id twin and the trigger
-- keeping them equal stay until the contract step.
--
-- Until the contract step this can be reverted: both names work on both
-- sides.

-- The renames take ACCESS EXCLUSIVE on each table for an instant. Fail fast
-- rather than queue behind a long transaction while holding them, which
-- would stall every Plan and Workout Session request behind it; a timed-out
-- migration is simply run again.
SET LOCAL lock_timeout = '5s';

-- ------------------------------------------------------------
-- The expand's new-name views go
-- ------------------------------------------------------------
DROP VIEW public.routine_exercise_sets;
DROP VIEW public.routine_exercises;
DROP VIEW public.routines;

-- ------------------------------------------------------------
-- The tables and columns take the new names
-- ------------------------------------------------------------
ALTER TABLE public.workouts RENAME TO routines;
ALTER TABLE public.workout_exercises RENAME TO routine_exercises;
ALTER TABLE public.routine_exercises RENAME COLUMN workout_id TO routine_id;
ALTER TABLE public.workout_exercise_sets RENAME TO routine_exercise_sets;
ALTER TABLE public.routine_exercise_sets
  RENAME COLUMN workout_exercise_id TO routine_exercise_id;

-- Constraints (renaming a primary key renames its index too)
ALTER TABLE public.routines
  RENAME CONSTRAINT workouts_pkey TO routines_pkey;
ALTER TABLE public.routines
  RENAME CONSTRAINT workouts_order_positive TO routines_order_positive;
ALTER TABLE public.routines
  RENAME CONSTRAINT workouts_plan_id_fkey TO routines_plan_id_fkey;

ALTER TABLE public.routine_exercises
  RENAME CONSTRAINT workout_exercises_pkey TO routine_exercises_pkey;
ALTER TABLE public.routine_exercises
  RENAME CONSTRAINT workout_exercises_order_positive
  TO routine_exercises_order_positive;
ALTER TABLE public.routine_exercises
  RENAME CONSTRAINT workout_exercises_workout_id_fkey
  TO routine_exercises_routine_id_fkey;

ALTER TABLE public.routine_exercise_sets
  RENAME CONSTRAINT workout_exercise_sets_pkey TO routine_exercise_sets_pkey;
ALTER TABLE public.routine_exercise_sets
  RENAME CONSTRAINT workout_exercise_sets_order_positive
  TO routine_exercise_sets_order_positive;
ALTER TABLE public.routine_exercise_sets
  RENAME CONSTRAINT workout_exercise_sets_workout_exercise_id_fkey
  TO routine_exercise_sets_routine_exercise_id_fkey;

-- Indexes
ALTER INDEX public.workouts_plan_id_idx RENAME TO routines_plan_id_idx;
ALTER INDEX public.workout_exercises_workout_id_idx
  RENAME TO routine_exercises_routine_id_idx;
ALTER INDEX public.workout_exercises_request_key_key
  RENAME TO routine_exercises_request_key_key;
ALTER INDEX public.workout_exercise_sets_exercise_id_idx
  RENAME TO routine_exercise_sets_routine_exercise_id_idx;
ALTER INDEX public.workout_exercise_sets_request_key_key
  RENAME TO routine_exercise_sets_request_key_key;

-- Policies
ALTER POLICY workouts_all ON public.routines RENAME TO routines_all;
ALTER POLICY workout_exercises_all ON public.routine_exercises
  RENAME TO routine_exercises_all;
ALTER POLICY workout_exercise_sets_all ON public.routine_exercise_sets
  RENAME TO routine_exercise_sets_all;

-- ------------------------------------------------------------
-- The old-name views
-- ------------------------------------------------------------
-- For code deployed before this migration, until the contract step.
-- security_invoker, so the caller's grants and the tables' RLS policies apply
-- exactly as on the tables (a view runs as its owner otherwise, which would
-- bypass RLS). Each lists its columns explicitly, so a column added to a
-- table later doesn't appear in a view by itself, and each is a plain
-- one-table select, so Postgres makes it automatically updatable: inserts
-- (a column left out takes the table's default), updates, deletes, LOCK TABLE
-- and FOR NO KEY UPDATE all go through to the table.
CREATE VIEW public.workouts WITH (security_invoker = true) AS
  SELECT id, plan_id, name, description, "order", cover, created_at, updated_at
  FROM public.routines;

CREATE VIEW public.workout_exercises WITH (security_invoker = true) AS
  SELECT id, routine_id AS workout_id, exercise_slug, "order", request_key,
    created_at, updated_at
  FROM public.routine_exercises;

CREATE VIEW public.workout_exercise_sets WITH (security_invoker = true) AS
  SELECT id, routine_exercise_id AS workout_exercise_id, "order",
    reps_recommended, weight_recommended, rest_recommended, request_key,
    created_at, updated_at
  FROM public.routine_exercise_sets;

-- The same grants as the tables: everything for authenticated and
-- service_role, nothing for anon (the Data API is closed, ADR 0019). The
-- REVOKE takes back what Supabase's default privileges grant a new relation
-- on the hosted project (roles.sql drops them on local stacks and CI).
REVOKE ALL ON TABLE public.workouts, public.workout_exercises,
  public.workout_exercise_sets FROM PUBLIC, anon;
GRANT ALL ON TABLE public.workouts, public.workout_exercises,
  public.workout_exercise_sets TO authenticated, service_role;
