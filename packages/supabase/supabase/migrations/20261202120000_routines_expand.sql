-- Routines, the expand step (ADR 0029, project "Rename Workouts to Routines").
--
-- A Plan's training day is renamed from Workout to Routine. Renaming the
-- tables together with the code that reads them would break every Plan and
-- Workout Session request for the minutes between the migration and the
-- deploys (both run on the same merge to main, in no fixed order), so the
-- rename goes in three migrations:
--
--   1. Expand (this one): the database answers under both names. The tables
--      keep their old names, views under the new names sit over them, and
--      workout_sessions gets routine_id beside workout_id, kept equal by a
--      trigger.
--   2. Swap: the tables, columns, indexes, constraints and policies take the
--      new names, these views are dropped and views under the old names are
--      created over the renamed tables.
--   3. Contract: the old-name views, workout_sessions.workout_id and the
--      trigger are dropped.
--
-- Nothing reads the views or routine_id yet.

-- Fail fast rather than queue behind a long transaction while holding the
-- ACCESS EXCLUSIVE lock ADD COLUMN asks for, which would stall every Workout
-- Session read and write behind it; a timed-out migration is simply run again.
SET LOCAL lock_timeout = '5s';

-- ------------------------------------------------------------
-- The Routine views
-- ------------------------------------------------------------
-- security_invoker, so the caller's grants and the tables' RLS policies apply
-- exactly as on the tables (a view runs as its owner otherwise, which would
-- bypass RLS). Each lists its columns explicitly, so a column added to a
-- table later doesn't appear in a view by itself, and each is a plain
-- one-table select, so Postgres makes it automatically updatable: inserts
-- (a column left out takes the table's default), updates, deletes, LOCK TABLE
-- and FOR NO KEY UPDATE all go through to the table.
CREATE VIEW public.routines WITH (security_invoker = true) AS
  SELECT id, plan_id, name, description, "order", cover, created_at, updated_at
  FROM public.workouts;

CREATE VIEW public.routine_exercises WITH (security_invoker = true) AS
  SELECT id, workout_id AS routine_id, exercise_slug, "order", request_key,
    created_at, updated_at
  FROM public.workout_exercises;

CREATE VIEW public.routine_exercise_sets WITH (security_invoker = true) AS
  SELECT id, workout_exercise_id AS routine_exercise_id, "order",
    reps_recommended, weight_recommended, rest_recommended, request_key,
    created_at, updated_at
  FROM public.workout_exercise_sets;

-- The same grants as the tables: everything for authenticated and
-- service_role, nothing for anon (the Data API is closed, ADR 0019). The
-- REVOKE takes back what Supabase's default privileges grant a new relation
-- on the hosted project (roles.sql drops them on local stacks and CI).
REVOKE ALL ON TABLE public.routines, public.routine_exercises,
  public.routine_exercise_sets FROM PUBLIC, anon;
GRANT ALL ON TABLE public.routines, public.routine_exercises,
  public.routine_exercise_sets TO authenticated, service_role;

-- ------------------------------------------------------------
-- workout_sessions.routine_id
-- ------------------------------------------------------------
-- The same type and foreign key rule as workout_id: deleting the Routine
-- keeps its Workout Sessions and clears the link. Added while every row
-- holds NULL, so the foreign key's check finds nothing to look up.
ALTER TABLE public.workout_sessions
  ADD COLUMN routine_id uuid
  CONSTRAINT workout_sessions_routine_id_fkey
  REFERENCES public.workouts(id) ON DELETE SET NULL;

-- Neither trigger on workout_sessions (reject_retired_user_id on user_id,
-- sync_workout_session_progress on user_id, started_at and finished_at)
-- fires on this column, so the backfill touches nothing else.
UPDATE public.workout_sessions
SET routine_id = workout_id
WHERE workout_id IS NOT NULL;

CREATE INDEX workout_sessions_routine_id_idx
  ON public.workout_sessions(routine_id);

-- Keeps routine_id and workout_id equal whichever one a write sets. A
-- trigger can't see which columns an UPDATE names, so a column counts as set
-- when an insert gives it a value or an update changes it: a write that sets
-- only one of them gets the other set to the same value (an update naming
-- both but leaving one at its old value counts as setting the other). A
-- write that sets both to different values is refused rather than guessed
-- at, so the two can never differ: the RLS policy on workout_sessions checks
-- the Routine through workout_id alone, and a routine_id that could differ
-- from it would let a User point a session at another User's Routine. BEFORE, so RLS's WITH
-- CHECK sees the filled-in row. Deleting the Routine fires both foreign
-- keys' SET NULL, and whichever runs first clears the other through this
-- trigger. Goes away in the contract step.
CREATE FUNCTION private.sync_workout_session_routine_id()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_workout_set boolean;
  v_routine_set boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_workout_set := NEW.workout_id IS NOT NULL;
    v_routine_set := NEW.routine_id IS NOT NULL;
  ELSE
    v_workout_set := NEW.workout_id IS DISTINCT FROM OLD.workout_id;
    v_routine_set := NEW.routine_id IS DISTINCT FROM OLD.routine_id;
  END IF;

  IF v_workout_set AND NOT v_routine_set THEN
    NEW.routine_id := NEW.workout_id;
  ELSIF v_routine_set AND NOT v_workout_set THEN
    NEW.workout_id := NEW.routine_id;
  ELSIF NEW.workout_id IS DISTINCT FROM NEW.routine_id THEN
    RAISE EXCEPTION 'workout_id and routine_id must be equal'
      USING ERRCODE = '23514',
        DETAIL = 'A Workout Session''s routine_id and workout_id name the same Routine.';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.sync_workout_session_routine_id()
  FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER sync_workout_session_routine_id
  BEFORE INSERT OR UPDATE OF workout_id, routine_id
  ON public.workout_sessions
  FOR EACH ROW EXECUTE FUNCTION private.sync_workout_session_routine_id();
