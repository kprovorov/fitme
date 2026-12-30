-- Heights and weights keep 6 decimals (FIT-1442).
--
-- Switching the measurement system converts every stored height and weight of
-- a User. With 2 decimals the round trip lost a hundredth: 130 lbs was stored
-- as 58.97 kg, and 58.97 kg is 130.01 lbs. With 6 it's 58.967078 kg, which
-- comes back as 130.
--
-- Every column a switch converts gets 4 more decimals and keeps its whole
-- digits, so the largest value it takes is the same. The services round to 2
-- decimals whatever they answer. Values already stored stay what they are: one
-- that has drifted can't be repaired, since the original isn't recorded.
--
-- Safe in either order with the deploy of the code that comes with it: the
-- code before it writes and converts to 2 decimals, and the code after it runs
-- on the old columns as before, Postgres rounding to 2 on write. Only an app
-- still on the old code once another one's new code has switched a User's units
-- answers that User's extra decimals, until its own deploy lands.

-- Its own transaction, so the locks and the changes hold together whatever the
-- migration runner does.
BEGIN;

-- A safety net: the table locks below are taken with NOWAIT, which has its own
-- limit, and nothing after them should wait.
SET LOCAL lock_timeout = '5s';

-- ------------------------------------------------------------
-- Every lock at once
-- ------------------------------------------------------------
-- A new scale rewrites the table, under ACCESS EXCLUSIVE. Taken one table
-- after another the locks could deadlock with a request, such as a finish,
-- which holds the sets when it writes its records. So, as in
-- 20261226210000_workouts_contract.sql, they're taken together or not at all:
-- NOWAIT fails on the first one in use, the block's rollback gives back the
-- ones it got, and requests go on until the next try. Once held, requests
-- queue behind them until COMMIT.
DO $$
DECLARE
  v_give_up_at timestamptz := clock_timestamp() + interval '30 seconds';
BEGIN
  LOOP
    BEGIN
      LOCK TABLE public.profiles, public.routine_exercise_sets,
        public.workout_exercise_sets, public.personal_records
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
-- 2 decimals become 6
-- ------------------------------------------------------------
ALTER TABLE public.profiles
  ALTER COLUMN height TYPE numeric(12, 6),
  ALTER COLUMN weight TYPE numeric(12, 6);

ALTER TABLE public.routine_exercise_sets
  ALTER COLUMN weight_recommended TYPE numeric(12, 6);

-- weight_recommended was numeric(10, 2) here, two whole digits wider
ALTER TABLE public.workout_exercise_sets
  ALTER COLUMN weight_recommended TYPE numeric(14, 6),
  ALTER COLUMN weight_completed TYPE numeric(12, 6);

ALTER TABLE public.personal_records
  ALTER COLUMN weight TYPE numeric(12, 6);

COMMIT;
