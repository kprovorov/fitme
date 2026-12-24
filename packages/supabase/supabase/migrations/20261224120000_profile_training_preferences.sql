-- Training preferences (ADR 0034, project "New onboarding"): how the User wants
-- to train, saved on their Profile as onboarding asks for them. The five
-- columns have a Plan's names and types: goal, place and experience_level are
-- text, frequency and workout_duration integers. All are nullable with no
-- default, so every existing Profile has none of them and nothing is filled in
-- (never from a Plan: a Plan keeps its own copies). Nothing reads or writes
-- them yet: @fitme/services comes next.

-- Fail fast rather than queue behind a long transaction while holding the
-- ACCESS EXCLUSIVE lock ADD COLUMN asks for; a timed-out migration is simply
-- run again.
SET LOCAL lock_timeout = '5s';

-- Nullable columns with no default are a catalog change only: no table
-- rewrite. The existing own-rows policy (profiles_all), the table's grants
-- and the reject_retired_user_id trigger cover the new columns.
ALTER TABLE public.profiles
  ADD COLUMN goal text,
  ADD COLUMN place text,
  ADD COLUMN experience_level text,
  ADD COLUMN frequency integer,
  ADD COLUMN workout_duration integer;

-- The values a Plan write takes, from @fitme/core: its goals, places and
-- experienceLevels, MIN_FREQUENCY..MAX_FREQUENCY workouts a week and 1..
-- MAX_WORKOUT_DURATION_MINUTES minutes. A value core adds to one of those
-- lists needs a migration loosening its check here, or the database would be
-- tighter than core. NULL (not set) always passes. Added NOT VALID so adding
-- them doesn't scan the table under that lock; every row holds NULL at this
-- point, so they hold for all of them, and every new insert and update is
-- checked.
ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_goal_check
  CHECK (goal IN (
    'muscle-gain',
    'fat-loss',
    'recomposition',
    'strength-performance',
    'general-health-fitness'
  )) NOT VALID,
  ADD CONSTRAINT profiles_place_check
  CHECK (place IN ('gym', 'home')) NOT VALID,
  ADD CONSTRAINT profiles_experience_level_check
  CHECK (experience_level IN ('beginner', 'intermediate', 'advanced')) NOT VALID,
  ADD CONSTRAINT profiles_frequency_check
  CHECK (frequency BETWEEN 1 AND 7) NOT VALID,
  ADD CONSTRAINT profiles_workout_duration_check
  CHECK (workout_duration BETWEEN 1 AND 600) NOT VALID;
