-- Workouts, the swap step (ADR 0036, project "Rename Workout Sessions to
-- Workouts").
--
-- The second of three migrations (see 20261224150000_workouts_expand.sql):
-- the tables take the Workout names, shipped with the code that uses them.
-- The tables, their columns, indexes, constraints, policies, triggers and
-- functions are renamed; the expand's new-name views are dropped and views
-- under the old names take their place over the renamed tables. Code deployed
-- before this migration and code deployed after it both keep working,
-- whichever of Supabase and Vercel finishes first.
--
--   workout_sessions              -> workouts
--   workout_session_exercises     -> workout_exercises
--     (workout_session_id -> workout_id)
--   workout_session_exercise_sets -> workout_exercise_sets
--     (workout_session_exercise_id -> workout_exercise_id)
--   workout_session_progress      -> workout_progress
--     (workout_session_id -> workout_id)
--   private.workout_session_exercise_progress -> private.workout_exercise_progress
--     (both columns)
--
-- Policies, foreign keys and trigger definitions refer to tables and columns
-- by oid and number, so they follow a rename on their own. A function's body
-- is text and doesn't: the four trigger functions that keep the Progress
-- counts and the cleanup of extra open Workouts are replaced here.
--
-- personal_records keeps workout_session_id, beside workout_id, and the
-- trigger keeping the two equal until the contract step.
--
-- Until the contract step this can be reverted: both names work on both
-- sides. No service may GROUP BY a primary key and select other columns on
-- these tables until then, which works on a table and fails on a view.

-- Its own transaction, so no request ever sees half of the swap, whatever the
-- migration runner does.
BEGIN;

-- A safety net: the table locks below are taken with NOWAIT, which has its own
-- limit, and nothing after them should wait. Should anything, fail fast rather
-- than stall every request behind it; the migration is simply run again.
SET LOCAL lock_timeout = '5s';

-- ------------------------------------------------------------
-- Every lock at once
-- ------------------------------------------------------------
-- The five renamed tables and personal_records, whose columns and policies
-- change, each need ACCESS EXCLUSIVE. Taken one after another
-- they could deadlock with a request holding a later table and asking for an
-- earlier one (a read locks its tables in the order its query names them), and
-- Postgres might cancel the request. So they're taken together or not at all:
-- NOWAIT fails on the first table in use, the block's rollback gives back the
-- ones it got, and requests go on until the next try. Locking a view locks its
-- table too, so this also covers code that already uses the new names. Once
-- held, requests queue behind them until COMMIT.
DO $$
DECLARE
  v_give_up_at timestamptz := clock_timestamp() + interval '30 seconds';
BEGIN
  LOOP
    BEGIN
      LOCK TABLE public.workouts, public.workout_exercises,
        public.workout_exercise_sets, public.workout_progress,
        private.workout_exercise_progress, public.personal_records
        IN ACCESS EXCLUSIVE MODE NOWAIT;
      EXIT;
    EXCEPTION WHEN lock_not_available THEN
      IF clock_timestamp() > v_give_up_at THEN
        RAISE;
      END IF;
    END;
    PERFORM pg_sleep(0.02);
  END LOOP;
END;
$$;

-- ------------------------------------------------------------
-- The expand's new-name views go
-- ------------------------------------------------------------
DROP VIEW public.workouts;
DROP VIEW public.workout_exercises;
DROP VIEW public.workout_exercise_sets;
DROP VIEW public.workout_progress;
DROP VIEW private.workout_exercise_progress;

-- ------------------------------------------------------------
-- The tables and columns take the new names
-- ------------------------------------------------------------
ALTER TABLE public.workout_sessions RENAME TO workouts;

ALTER TABLE public.workout_session_exercises RENAME TO workout_exercises;
ALTER TABLE public.workout_exercises
  RENAME COLUMN workout_session_id TO workout_id;

ALTER TABLE public.workout_session_exercise_sets RENAME TO workout_exercise_sets;
ALTER TABLE public.workout_exercise_sets
  RENAME COLUMN workout_session_exercise_id TO workout_exercise_id;

ALTER TABLE public.workout_session_progress RENAME TO workout_progress;
ALTER TABLE public.workout_progress
  RENAME COLUMN workout_session_id TO workout_id;

ALTER TABLE private.workout_session_exercise_progress
  RENAME TO workout_exercise_progress;
ALTER TABLE private.workout_exercise_progress
  RENAME COLUMN workout_session_exercise_id TO workout_exercise_id;
ALTER TABLE private.workout_exercise_progress
  RENAME COLUMN workout_session_id TO workout_id;

-- Constraints (renaming a primary key renames its index too)
ALTER TABLE public.workouts
  RENAME CONSTRAINT workout_sessions_pkey TO workouts_pkey;
ALTER TABLE public.workouts
  RENAME CONSTRAINT workout_sessions_plan_id_fkey TO workouts_plan_id_fkey;
ALTER TABLE public.workouts
  RENAME CONSTRAINT workout_sessions_routine_id_fkey
  TO workouts_routine_id_fkey;

ALTER TABLE public.workout_exercises
  RENAME CONSTRAINT workout_session_exercises_pkey TO workout_exercises_pkey;
ALTER TABLE public.workout_exercises
  RENAME CONSTRAINT workout_session_exercises_order_positive
  TO workout_exercises_order_positive;
ALTER TABLE public.workout_exercises
  RENAME CONSTRAINT workout_session_exercises_workout_session_id_fkey
  TO workout_exercises_workout_id_fkey;

ALTER TABLE public.workout_exercise_sets
  RENAME CONSTRAINT workout_session_exercise_sets_pkey
  TO workout_exercise_sets_pkey;
ALTER TABLE public.workout_exercise_sets
  RENAME CONSTRAINT workout_session_exercise_sets_order_positive
  TO workout_exercise_sets_order_positive;
ALTER TABLE public.workout_exercise_sets
  RENAME CONSTRAINT workout_session_exercise_sets_note_check
  TO workout_exercise_sets_note_check;
ALTER TABLE public.workout_exercise_sets
  RENAME CONSTRAINT workout_session_exercise_sets_workout_session_exercise_id_fkey
  TO workout_exercise_sets_workout_exercise_id_fkey;

ALTER TABLE public.workout_progress
  RENAME CONSTRAINT workout_session_progress_pkey TO workout_progress_pkey;
ALTER TABLE public.workout_progress
  RENAME CONSTRAINT workout_session_progress_completed_set_count_check
  TO workout_progress_completed_set_count_check;
ALTER TABLE public.workout_progress
  RENAME CONSTRAINT workout_session_progress_workout_session_id_fkey
  TO workout_progress_workout_id_fkey;

ALTER TABLE private.workout_exercise_progress
  RENAME CONSTRAINT workout_session_exercise_progress_pkey
  TO workout_exercise_progress_pkey;
ALTER TABLE private.workout_exercise_progress
  RENAME CONSTRAINT workout_session_exercise_progress_completed_set_count_check
  TO workout_exercise_progress_completed_set_count_check;
-- Postgres had cut this one's generated name to 63 characters
ALTER TABLE private.workout_exercise_progress
  RENAME CONSTRAINT workout_session_exercise_progr_workout_session_exercise_id_fkey
  TO workout_exercise_progress_workout_exercise_id_fkey;
ALTER TABLE private.workout_exercise_progress
  RENAME CONSTRAINT workout_session_exercise_progress_workout_session_id_fkey
  TO workout_exercise_progress_workout_id_fkey;

-- Indexes
ALTER INDEX public.workout_sessions_one_open_per_user_idx
  RENAME TO workouts_one_open_per_user_idx;
ALTER INDEX public.workout_sessions_plan_id_idx
  RENAME TO workouts_plan_id_idx;
ALTER INDEX public.workout_sessions_routine_id_idx
  RENAME TO workouts_routine_id_idx;
ALTER INDEX public.workout_sessions_user_id_idx
  RENAME TO workouts_user_id_idx;
ALTER INDEX public.workout_sessions_user_id_started_at_idx
  RENAME TO workouts_user_id_started_at_idx;
ALTER INDEX public.workout_session_exercises_session_id_idx
  RENAME TO workout_exercises_workout_id_idx;
ALTER INDEX public.workout_session_exercise_sets_exercise_id_idx
  RENAME TO workout_exercise_sets_workout_exercise_id_idx;
ALTER INDEX public.workout_session_progress_qualifying_idx
  RENAME TO workout_progress_qualifying_idx;
ALTER INDEX private.workout_session_exercise_progress_session_idx
  RENAME TO workout_exercise_progress_workout_id_idx;

-- Policies
ALTER POLICY workout_sessions_all ON public.workouts RENAME TO workouts_all;
ALTER POLICY workout_session_exercises_all ON public.workout_exercises
  RENAME TO workout_exercises_all;
ALTER POLICY workout_session_exercise_sets_all ON public.workout_exercise_sets
  RENAME TO workout_exercise_sets_all;
ALTER POLICY workout_session_progress_select ON public.workout_progress
  RENAME TO workout_progress_select;

-- Triggers
ALTER TRIGGER sync_workout_session_progress ON public.workouts
  RENAME TO sync_workout_progress;
ALTER TRIGGER sync_workout_session_exercise_progress ON public.workout_exercises
  RENAME TO sync_workout_exercise_progress;
ALTER TRIGGER count_workout_session_logged_sets ON public.workout_exercise_sets
  RENAME TO count_workout_logged_sets;
ALTER TRIGGER count_workout_session_progress ON private.workout_exercise_progress
  RENAME TO count_workout_progress;

-- ------------------------------------------------------------
-- The functions take the new names and bodies
-- ------------------------------------------------------------
-- Renamed first, then replaced, so each keeps its triggers and its grants (no
-- role may call one). What a replace doesn't keep is stated again: SECURITY
-- DEFINER and the empty search path. The logic is
-- 20261101100000_workout_session_progress.sql's and
-- 20261029120000_one_open_session_per_user.sql's, unchanged.
ALTER FUNCTION private.sync_workout_session_progress()
  RENAME TO sync_workout_progress;
ALTER FUNCTION private.sync_workout_session_exercise_progress()
  RENAME TO sync_workout_exercise_progress;
ALTER FUNCTION private.count_workout_session_logged_sets()
  RENAME TO count_workout_logged_sets;
ALTER FUNCTION private.count_workout_session_progress()
  RENAME TO count_workout_progress;
ALTER FUNCTION private.close_extra_open_workout_sessions()
  RENAME TO close_extra_open_workouts;

-- A Workout's metadata follows its source row, including a User rekey. Counts
-- are changed only by the Exercise-cache trigger below.
CREATE OR REPLACE FUNCTION private.sync_workout_progress() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  INSERT INTO public.workout_progress
    (workout_id, user_id, started_at, finished_at)
  VALUES (NEW.id, NEW.user_id, NEW.started_at, NEW.finished_at)
  ON CONFLICT (workout_id) DO UPDATE SET
    user_id = EXCLUDED.user_id,
    started_at = EXCLUDED.started_at,
    finished_at = EXCLUDED.finished_at;
  RETURN NEW;
END;
$$;

-- Moving an Exercise moves its cached count, without reading its sets.
-- Deleting source Exercises or Workouts deletes their cache rows by FK cascade.
CREATE OR REPLACE FUNCTION private.sync_workout_exercise_progress() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  INSERT INTO private.workout_exercise_progress
    (workout_exercise_id, workout_id)
  VALUES (NEW.id, NEW.workout_id)
  ON CONFLICT (workout_exercise_id) DO UPDATE SET
    workout_id = EXCLUDED.workout_id;
  RETURN NEW;
END;
$$;

-- Atomically update cached Exercise counts. The cache row serializes a set
-- write with Exercise moves/deletes; UPDATE uses the row's current Workout.
-- On cascade deletion the Exercise cache may already be gone, which is a
-- no-op: deleting that cache already propagated its entire remaining count.
CREATE OR REPLACE FUNCTION private.count_workout_logged_sets() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  old_exercise uuid;
  new_exercise uuid;
  old_count bigint := 0;
  new_count bigint := 0;
  change record;
BEGIN
  IF TG_OP <> 'INSERT' AND OLD.reps_completed > 0 THEN
    old_exercise := OLD.workout_exercise_id;
    old_count := 1;
  END IF;
  IF TG_OP <> 'DELETE' AND NEW.reps_completed > 0 THEN
    new_exercise := NEW.workout_exercise_id;
    new_count := 1;
  END IF;
  FOR change IN
    SELECT exercise_id, sum(delta) AS delta
    FROM (VALUES (old_exercise, -old_count), (new_exercise, new_count)) AS deltas(exercise_id, delta)
    WHERE exercise_id IS NOT NULL
    GROUP BY exercise_id HAVING sum(delta) <> 0 ORDER BY exercise_id
  LOOP
    UPDATE private.workout_exercise_progress
      SET completed_set_count = completed_set_count + change.delta
      WHERE workout_exercise_id = change.exercise_id;
  END LOOP;
  RETURN NULL;
END;
$$;

-- Propagate only the delta, locking destination Workouts in UUID order for
-- moves. Atomic increments avoid lost counts under concurrent set writes.
CREATE OR REPLACE FUNCTION private.count_workout_progress() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  old_workout uuid;
  new_workout uuid;
  old_count bigint := 0;
  new_count bigint := 0;
  change record;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    old_workout := OLD.workout_id;
    old_count := OLD.completed_set_count;
  END IF;
  IF TG_OP <> 'DELETE' THEN
    new_workout := NEW.workout_id;
    new_count := NEW.completed_set_count;
  END IF;
  FOR change IN
    SELECT workout_id, sum(delta) AS delta
    FROM (VALUES (old_workout, -old_count), (new_workout, new_count)) AS deltas(workout_id, delta)
    WHERE workout_id IS NOT NULL
    GROUP BY workout_id HAVING sum(delta) <> 0 ORDER BY workout_id
  LOOP
    UPDATE public.workout_progress
      SET completed_set_count = completed_set_count + change.delta
      WHERE workout_id = change.workout_id;
  END LOOP;
  RETURN NULL;
END;
$$;

-- For every User with more than one open Workout, keep the most recently
-- started one (tiebreak: created_at, then id). Of the others, those without a
-- single logged set are deleted (their Exercises and sets cascade); the rest
-- are closed with a plain finished_at, which keeps their logged sets in
-- History, with no rotation and no Plan Update. Kept for the pgTAP suite,
-- which runs it over seeded duplicates; nobody but its owner may call it.
CREATE OR REPLACE FUNCTION private.close_extra_open_workouts()
RETURNS void
LANGUAGE sql
SET search_path = ''
AS $$
  WITH ranked AS (
    SELECT
      id,
      row_number() OVER (
        PARTITION BY user_id
        ORDER BY started_at DESC, created_at DESC NULLS LAST, id DESC
      ) AS rn
    FROM public.workouts
    WHERE finished_at IS NULL
  )
  DELETE FROM public.workouts w
  USING ranked
  WHERE w.id = ranked.id
    AND ranked.rn > 1
    AND NOT EXISTS (
      SELECT 1
      FROM public.workout_exercises we
      JOIN public.workout_exercise_sets wes
        ON wes.workout_exercise_id = we.id
      WHERE we.workout_id = w.id
        AND (
          wes.logged_at IS NOT NULL
          OR wes.reps_completed IS NOT NULL
          OR wes.weight_completed IS NOT NULL
        )
    );

  WITH ranked AS (
    SELECT
      id,
      row_number() OVER (
        PARTITION BY user_id
        ORDER BY started_at DESC, created_at DESC NULLS LAST, id DESC
      ) AS rn
    FROM public.workouts
    WHERE finished_at IS NULL
  )
  UPDATE public.workouts w
  SET finished_at = now()
  FROM ranked
  WHERE w.id = ranked.id
    AND ranked.rn > 1;
$$;

-- ------------------------------------------------------------
-- personal_records: workout_id leads
-- ------------------------------------------------------------
-- The code shipped with this writes workout_id alone and the code before it
-- workout_session_id alone; the trigger fills in the other before either is
-- checked. So the required column becomes the one that stays, which the
-- generated Drizzle schema then asks for, and the old one becomes optional
-- (personal_records_workout_id_matches still keeps it equal in every row).
ALTER TABLE public.personal_records ALTER COLUMN workout_id SET NOT NULL;
ALTER TABLE public.personal_records
  ALTER COLUMN workout_session_id DROP NOT NULL;

-- The write policies check the Workout through workout_id, so the contract
-- step can drop the old column. Their clauses are otherwise
-- 20261124120000_personal_records_write_policies.sql's.
ALTER POLICY personal_records_backend_insert ON public.personal_records
  WITH CHECK (
    session_user = 'fitme'
    AND user_id = (SELECT public.current_user_id())
    AND EXISTS (
      SELECT 1 FROM public.workouts w
      WHERE w.id = personal_records.workout_id
        AND w.user_id = (SELECT public.current_user_id())
        AND w.finished_at IS NOT NULL
    )
  );
ALTER POLICY personal_records_backend_update ON public.personal_records
  WITH CHECK (
    session_user = 'fitme'
    AND user_id = (SELECT public.current_user_id())
    AND EXISTS (
      SELECT 1 FROM public.workouts w
      WHERE w.id = personal_records.workout_id
        AND w.user_id = (SELECT public.current_user_id())
        AND w.finished_at IS NOT NULL
    )
  );

-- ------------------------------------------------------------
-- The old-name views
-- ------------------------------------------------------------
-- For code deployed before this migration, until the contract step. As the
-- expand's: security_invoker, so the caller's grants and the tables' RLS
-- policies apply exactly as on the tables (a view runs as its owner otherwise,
-- which would bypass RLS), with explicit columns, and each a plain one-table
-- select, so inserts, ON CONFLICT, updates, deletes, LOCK TABLE and row locks
-- all go through to the table.
CREATE VIEW public.workout_sessions WITH (security_invoker = true) AS
  SELECT id, user_id, plan_id, routine_id, started_at, finished_at,
    plan_changes_applied_at, created_at, updated_at
  FROM public.workouts;

CREATE VIEW public.workout_session_exercises WITH (security_invoker = true) AS
  SELECT id, workout_id AS workout_session_id, exercise_slug, "order",
    created_at, updated_at
  FROM public.workout_exercises;

CREATE VIEW public.workout_session_exercise_sets WITH (security_invoker = true) AS
  SELECT id, workout_exercise_id AS workout_session_exercise_id, "order",
    reps_recommended, weight_recommended, rest_recommended, reps_completed,
    weight_completed, logged_at, note, created_at, updated_at
  FROM public.workout_exercise_sets;

CREATE VIEW public.workout_session_progress WITH (security_invoker = true) AS
  SELECT workout_id AS workout_session_id, user_id, started_at, finished_at,
    completed_set_count
  FROM public.workout_progress;

CREATE VIEW private.workout_session_exercise_progress WITH (security_invoker = true) AS
  SELECT workout_exercise_id AS workout_session_exercise_id,
    workout_id AS workout_session_id, completed_set_count
  FROM private.workout_exercise_progress;

-- Each view has its table's grants: everything on a Workout and its parts for
-- authenticated and service_role, only SELECT on the Progress counts, which
-- the triggers alone write, nothing on the private counts, and nothing at all
-- for anon (the Data API is closed, ADR 0019). The REVOKE takes back what
-- Supabase's default privileges grant a new relation on the hosted project
-- (roles.sql drops them on local stacks and CI).
REVOKE ALL ON TABLE public.workout_sessions, public.workout_session_exercises,
  public.workout_session_exercise_sets, public.workout_session_progress,
  private.workout_session_exercise_progress
  FROM PUBLIC, anon, authenticated, service_role;
GRANT ALL ON TABLE public.workout_sessions, public.workout_session_exercises,
  public.workout_session_exercise_sets TO authenticated, service_role;
GRANT SELECT ON TABLE public.workout_session_progress
  TO authenticated, service_role;

COMMIT;
