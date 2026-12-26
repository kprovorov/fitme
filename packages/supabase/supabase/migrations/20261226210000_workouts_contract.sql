-- Workouts, the contract step (ADR 0036, project "Rename Workout Sessions to
-- Workouts").
--
-- The third and last of three migrations (see
-- 20261224150000_workouts_expand.sql and 20261224200000_workouts_swap.sql):
-- the compatibility layer goes. Every deployed backend reads and writes the
-- Workout names by now, so nothing uses the old-name views or
-- personal_records.workout_session_id any more.
--
--   - the views workout_sessions, workout_session_exercises,
--     workout_session_exercise_sets, workout_session_progress and
--     private.workout_session_exercise_progress go;
--   - the trigger keeping personal_records.workout_session_id equal to
--     workout_id, and its function, go;
--   - personal_records.workout_session_id goes, with its foreign key, its
--     unique constraint (and index) and the check that it equals workout_id;
--   - the columns inside five indexes, which the swap's RENAME COLUMN left under
--     their old names, take the new ones.
--
-- personal_records.workout_id already has its final shape from the swap step:
-- required, unique with the Exercise slug, ON DELETE CASCADE, and the column
-- the write policies check.
--
-- After this the swap can no longer be undone by reverting its code: the old
-- names are gone from the database.

-- Its own transaction, so the locks and the drops hold together whatever the
-- migration runner does.
BEGIN;

-- A safety net: the table locks below are taken with NOWAIT, which has its own
-- limit, and nothing after them should wait. Should anything, fail fast rather
-- than stall every request behind it; the migration is simply run again.
SET LOCAL lock_timeout = '5s';

-- ------------------------------------------------------------
-- Every lock at once
-- ------------------------------------------------------------
-- Every statement here only changes the catalog (DROP COLUMN marks the column
-- dropped without rewriting the table), but between them they need ACCESS
-- EXCLUSIVE on personal_records, on workouts (for the foreign key) and on the
-- renamed columns' indexes, which every read of their tables uses, and on the
-- five views. Taken one after another they could deadlock with a request, such
-- as a finish, which holds workouts when it writes its records. So, as in the
-- swap step, they're taken together or not at all: NOWAIT fails on the first
-- one in use, the block's rollback gives back the ones it got, and requests go
-- on until the next try. Locking a view locks its table too. Once held,
-- requests queue behind them until COMMIT.
DO $$
DECLARE
  v_give_up_at timestamptz := clock_timestamp() + interval '30 seconds';
BEGIN
  LOOP
    BEGIN
      LOCK TABLE public.workout_sessions, public.workout_session_exercises,
        public.workout_session_exercise_sets, public.workout_session_progress,
        private.workout_session_exercise_progress, public.personal_records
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
-- personal_records.workout_session_id goes
-- ------------------------------------------------------------
DROP TRIGGER sync_personal_record_workout_id ON public.personal_records;
DROP FUNCTION private.sync_personal_record_workout_id();

-- Dropping the column drops these with it; named here so a reader sees all of
-- what goes.
ALTER TABLE public.personal_records
  DROP CONSTRAINT personal_records_workout_id_matches,
  DROP CONSTRAINT personal_records_session_exercise_key,
  DROP CONSTRAINT personal_records_workout_session_id_fkey;
ALTER TABLE public.personal_records DROP COLUMN workout_session_id;

-- ------------------------------------------------------------
-- The old-name views go
-- ------------------------------------------------------------
DROP VIEW public.workout_sessions;
DROP VIEW public.workout_session_exercises;
DROP VIEW public.workout_session_exercise_sets;
DROP VIEW public.workout_session_progress;
DROP VIEW private.workout_session_exercise_progress;

-- ------------------------------------------------------------
-- The columns inside the indexes
-- ------------------------------------------------------------
-- An index keeps its own copy of its columns' names, which renaming the
-- table's column doesn't touch. Nothing reads them but a catalog query (or
-- psql's \d of the index).
ALTER TABLE public.workout_exercises_workout_id_idx
  RENAME COLUMN workout_session_id TO workout_id;
ALTER TABLE public.workout_exercise_sets_workout_exercise_id_idx
  RENAME COLUMN workout_session_exercise_id TO workout_exercise_id;
ALTER TABLE public.workout_progress_pkey
  RENAME COLUMN workout_session_id TO workout_id;
ALTER TABLE private.workout_exercise_progress_pkey
  RENAME COLUMN workout_session_exercise_id TO workout_exercise_id;
ALTER TABLE private.workout_exercise_progress_workout_id_idx
  RENAME COLUMN workout_session_id TO workout_id;

COMMIT;
