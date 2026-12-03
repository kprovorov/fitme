-- Routines, the contract step (ADR 0029, project "Rename Workouts to Routines").
--
-- The third and last of three migrations (see
-- 20261202120000_routines_expand.sql and 20261202150000_routines_swap.sql):
-- the compatibility layer goes. Every backend reads and writes the Routine
-- names by now, so nothing reads the old-name views or
-- workout_sessions.workout_id any more.
--
--   - workout_sessions_all checks a Workout Session's Routine through
--     routine_id instead of workout_id;
--   - the trigger keeping workout_id equal to routine_id, and its function,
--     go;
--   - workout_sessions.workout_id goes, with its index and foreign key;
--   - the views workouts, workout_exercises and workout_exercise_sets go.
--
-- After this the swap can no longer be undone by reverting its code: the old
-- names are gone from the database.

-- Every statement here only changes the catalog (DROP COLUMN marks the column
-- dropped without rewriting the table), but each takes ACCESS EXCLUSIVE on
-- workout_sessions, the three views and, for the foreign key, routines for an
-- instant. Fail fast rather than queue behind a long transaction while holding
-- them, which would stall every Plan and Workout Session request behind it; a
-- timed-out migration is simply run again.
SET LOCAL lock_timeout = '5s';

-- ------------------------------------------------------------
-- workout_sessions_all checks the Routine through routine_id
-- ------------------------------------------------------------
-- The same rule as before, on the column that stays: a User's Workout Session
-- may only point at one of their own Routines and Plans. Until now the trigger
-- below kept routine_id equal to workout_id, so this checks exactly what the
-- old policy did. USING is unchanged.
ALTER POLICY workout_sessions_all ON public.workout_sessions
  WITH CHECK (
    user_id = (SELECT public.current_user_id())
    AND (
      routine_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.routines r
        JOIN public.plans p ON p.id = r.plan_id
        WHERE r.id = workout_sessions.routine_id
          AND p.user_id = (SELECT public.current_user_id())
      )
    )
    AND (
      plan_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.plans p
        WHERE p.id = workout_sessions.plan_id
          AND p.user_id = (SELECT public.current_user_id())
      )
    )
  );

-- ------------------------------------------------------------
-- workout_sessions.workout_id goes
-- ------------------------------------------------------------
DROP TRIGGER sync_workout_session_routine_id ON public.workout_sessions;
DROP FUNCTION private.sync_workout_session_routine_id();

-- Dropping the column drops its index and foreign key with it; named here so
-- a reader sees all of what goes.
DROP INDEX public.workout_sessions_workout_id_idx;
ALTER TABLE public.workout_sessions
  DROP CONSTRAINT workout_sessions_workout_id_fkey;
ALTER TABLE public.workout_sessions DROP COLUMN workout_id;

-- ------------------------------------------------------------
-- The old-name views go
-- ------------------------------------------------------------
DROP VIEW public.workout_exercise_sets;
DROP VIEW public.workout_exercises;
DROP VIEW public.workouts;
