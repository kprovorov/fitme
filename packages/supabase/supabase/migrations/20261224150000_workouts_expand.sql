-- Workouts, the expand step (ADR 0036, project "Rename Workout Sessions to
-- Workouts").
--
-- A Workout Session is renamed to a Workout. As for Routines (ADR 0029,
-- 20261202120000_routines_expand.sql), renaming the tables together with the
-- code that reads them would break every request for the minutes between the
-- migration and the deploys (both run on the same merge to main, in no fixed
-- order), so the rename goes in three migrations:
--
--   1. Expand (this one): the database answers under both names. The tables
--      keep their old names, views under the new names sit over them, and
--      personal_records, whose own name stays, gets workout_id beside
--      workout_session_id, kept equal by a trigger.
--   2. Swap: the tables, columns, indexes, constraints, policies, triggers
--      and functions take the new names, these views are dropped and views
--      under the old names are created over the renamed tables.
--   3. Contract: the old-name views, personal_records.workout_session_id and
--      the trigger are dropped.
--
-- Nothing reads the views or personal_records.workout_id yet.
--
-- Until December 2026 workouts, workout_exercises and workout_exercise_sets
-- were a Plan's tables (now routines, routine_exercises and
-- routine_exercise_sets): a migration from before then means those.

-- Its own transaction, so the lock timeout, the locks and the backfill hold
-- together whatever the migration runner does.
BEGIN;

-- Fail fast rather than queue behind a long transaction, which would stall
-- every write behind it; a timed-out migration is simply run again.
SET LOCAL lock_timeout = '5s';

-- Taken up front, parent first, as finishing a Workout Session takes them:
-- ADD COLUMN with its foreign key would lock personal_records before
-- workout_sessions and could deadlock with a finish.
LOCK TABLE public.workout_sessions IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE public.personal_records IN ACCESS EXCLUSIVE MODE;

-- ------------------------------------------------------------
-- The Workout views
-- ------------------------------------------------------------
-- security_invoker, so the caller's grants and the tables' RLS policies apply
-- exactly as on the tables (a view runs as its owner otherwise, which would
-- bypass RLS). Each lists its columns explicitly, so a column added to a
-- table later doesn't appear in a view by itself, and each is a plain
-- one-table select, so Postgres makes it automatically updatable: inserts
-- (a column left out takes the table's default), ON CONFLICT, updates,
-- deletes, LOCK TABLE and row locks all go through to the table. What doesn't:
-- a GROUP BY on the primary key that selects other columns works on a table
-- and fails on a view.
CREATE VIEW public.workouts WITH (security_invoker = true) AS
  SELECT id, user_id, plan_id, routine_id, started_at, finished_at,
    plan_changes_applied_at, created_at, updated_at
  FROM public.workout_sessions;

CREATE VIEW public.workout_exercises WITH (security_invoker = true) AS
  SELECT id, workout_session_id AS workout_id, exercise_slug, "order",
    created_at, updated_at
  FROM public.workout_session_exercises;

CREATE VIEW public.workout_exercise_sets WITH (security_invoker = true) AS
  SELECT id, workout_session_exercise_id AS workout_exercise_id, "order",
    reps_recommended, weight_recommended, rest_recommended, reps_completed,
    weight_completed, logged_at, note, created_at, updated_at
  FROM public.workout_session_exercise_sets;

CREATE VIEW public.workout_progress WITH (security_invoker = true) AS
  SELECT workout_session_id AS workout_id, user_id, started_at, finished_at,
    completed_set_count
  FROM public.workout_session_progress;

CREATE VIEW private.workout_exercise_progress WITH (security_invoker = true) AS
  SELECT workout_session_exercise_id AS workout_exercise_id,
    workout_session_id AS workout_id, completed_set_count
  FROM private.workout_session_exercise_progress;

-- Each view has its table's grants: everything on a Workout and its parts for
-- authenticated and service_role, only SELECT on the Progress counts, which
-- the triggers alone write, nothing on the private counts, and nothing at all
-- for anon (the Data API is closed, ADR 0019). The REVOKE takes back what
-- Supabase's default privileges grant a new relation on the hosted project
-- (roles.sql drops them on local stacks and CI).
REVOKE ALL ON TABLE public.workouts, public.workout_exercises,
  public.workout_exercise_sets, public.workout_progress,
  private.workout_exercise_progress
  FROM PUBLIC, anon, authenticated, service_role;
GRANT ALL ON TABLE public.workouts, public.workout_exercises,
  public.workout_exercise_sets TO authenticated, service_role;
GRANT SELECT ON TABLE public.workout_progress TO authenticated, service_role;

-- ------------------------------------------------------------
-- personal_records.workout_id
-- ------------------------------------------------------------
-- The same type and foreign key rule as workout_session_id: a record goes
-- with its Workout.
ALTER TABLE public.personal_records
  ADD COLUMN workout_id uuid
  CONSTRAINT personal_records_workout_id_fkey
  REFERENCES public.workout_sessions(id) ON DELETE CASCADE;

-- reject_retired_user_id fires on user_id alone, so the backfill touches
-- nothing else.
UPDATE public.personal_records SET workout_id = workout_session_id;

-- One record per Exercise per Workout, as personal_records_session_exercise_key
-- says under the old name. Its index also serves the foreign key.
ALTER TABLE public.personal_records
  ADD CONSTRAINT personal_records_workout_exercise_key
  UNIQUE (workout_id, exercise_slug);

-- The two are equal in every row. workout_session_id is NOT NULL, so this
-- makes workout_id NOT NULL too; the column itself doesn't say so because the
-- generated Drizzle schema would then ask today's code, which writes
-- workout_session_id alone, for a value the trigger below fills in.
ALTER TABLE public.personal_records
  ADD CONSTRAINT personal_records_workout_id_matches
  CHECK (workout_id IS NOT DISTINCT FROM workout_session_id);

-- Keeps workout_id and workout_session_id equal whichever one a write sets. A
-- trigger can't see which columns an UPDATE names, so a column counts as set
-- when an insert gives it a value or an update changes it: a write that sets
-- only one of them gets the other set to the same value (an update naming
-- both but leaving one at its old value counts as setting the other). A
-- write that sets both to different values is refused rather than guessed at.
-- BEFORE, so the write policies, which check the Workout through
-- workout_session_id, see the filled-in row. Goes away in the contract step.
CREATE FUNCTION private.sync_personal_record_workout_id()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_session_set boolean;
  v_workout_set boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_session_set := NEW.workout_session_id IS NOT NULL;
    v_workout_set := NEW.workout_id IS NOT NULL;
  ELSE
    v_session_set := NEW.workout_session_id IS DISTINCT FROM OLD.workout_session_id;
    v_workout_set := NEW.workout_id IS DISTINCT FROM OLD.workout_id;
  END IF;

  IF v_session_set AND NOT v_workout_set THEN
    NEW.workout_id := NEW.workout_session_id;
  ELSIF v_workout_set AND NOT v_session_set THEN
    NEW.workout_session_id := NEW.workout_id;
  ELSIF NEW.workout_session_id IS DISTINCT FROM NEW.workout_id THEN
    RAISE EXCEPTION 'workout_session_id and workout_id must be equal'
      USING ERRCODE = '23514',
        DETAIL = 'A Personal record''s workout_session_id and workout_id name the same Workout.';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.sync_personal_record_workout_id()
  FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER sync_personal_record_workout_id
  BEFORE INSERT OR UPDATE OF workout_session_id, workout_id
  ON public.personal_records
  FOR EACH ROW EXECUTE FUNCTION private.sync_personal_record_workout_id();

COMMIT;
