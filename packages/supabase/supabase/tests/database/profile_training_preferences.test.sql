-- Training preferences (20261224120000_profile_training_preferences.sql, ADR
-- 0034): five optional columns on the Profile with a Plan's names and types,
-- bounded to what a Plan write takes, and covered by the Profile's own-rows
-- policy, grants and retired-id trigger.
-- Run with `pnpm db test:db` (supabase test db).
begin;

select plan(53);

-- ------------------------------------------------------------
-- Shape: nullable, no default, a Plan's types
-- ------------------------------------------------------------
select has_column('public', 'profiles', 'goal', 'a Profile has a goal');
select has_column('public', 'profiles', 'place', 'a Profile has a place');
select has_column('public', 'profiles', 'experience_level', 'a Profile has an experience level');
select has_column('public', 'profiles', 'frequency', 'a Profile has a frequency');
select has_column('public', 'profiles', 'workout_duration', 'a Profile has a workout duration');

select col_is_null('public', 'profiles', 'goal', 'goal is optional');
select col_is_null('public', 'profiles', 'place', 'place is optional');
select col_is_null('public', 'profiles', 'experience_level', 'experience_level is optional');
select col_is_null('public', 'profiles', 'frequency', 'frequency is optional');
select col_is_null('public', 'profiles', 'workout_duration', 'workout_duration is optional');

select col_hasnt_default('public', 'profiles', 'goal', 'goal has no default');
select col_hasnt_default('public', 'profiles', 'place', 'place has no default');
select col_hasnt_default('public', 'profiles', 'experience_level', 'experience_level has no default');
select col_hasnt_default('public', 'profiles', 'frequency', 'frequency has no default');
select col_hasnt_default('public', 'profiles', 'workout_duration', 'workout_duration has no default');

select results_eq(
  $$select column_name::text, data_type::text
    from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles'
      and column_name in ('goal', 'place', 'experience_level', 'frequency', 'workout_duration')
    order by column_name$$,
  $$select column_name::text, data_type::text
    from information_schema.columns
    where table_schema = 'public' and table_name = 'plans'
      and column_name in ('goal', 'place', 'experience_level', 'frequency', 'workout_duration')
    order by column_name$$,
  'each Training preference has the type of the Plan''s column of the same name'
);

-- The rest of the Profile is unchanged
select col_not_null('public', 'profiles', 'gender', 'gender stays required');
select col_not_null('public', 'profiles', 'age', 'age stays required');
select col_not_null('public', 'profiles', 'height', 'height stays required');
select col_not_null('public', 'profiles', 'weight', 'weight stays required');
select col_not_null('public', 'profiles', 'measurement_system', 'the measurement system stays required');
select col_default_is('public', 'profiles', 'measurement_system', 'metric',
  'the measurement system still defaults to metric');

-- The one own-rows policy covers the new columns, and so does the trigger
select policies_are('public', 'profiles', array['profiles_all'],
  'profiles keeps its one own-rows policy');
select has_trigger('public', 'profiles', 'reject_retired_user_id',
  'profiles keeps its retired-id trigger');

-- ------------------------------------------------------------
-- Fixtures (as postgres): an existing Profile has none of them
-- ------------------------------------------------------------
insert into public.profiles (id, user_id, gender, age, weight, height) values
  ('f2f00000-0000-0000-0000-000000000001', 'user_2PrefsA0000000000000000', 'male', 30, 80, 180);

select is(
  (select row(goal, place, experience_level, frequency, workout_duration)::text
   from public.profiles where id = 'f2f00000-0000-0000-0000-000000000001'),
  '(,,,,)',
  'a Profile saved without them has none of the five'
);

-- ------------------------------------------------------------
-- A User writes and reads their own
-- ------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"user_2PrefsA0000000000000000","role":"authenticated"}';

select lives_ok(
  $$update public.profiles
    set goal = 'recomposition', place = 'home', experience_level = 'beginner',
        frequency = 4, workout_duration = 45$$,
  'a User sets their own Training preferences'
);
select is(
  (select row(goal, place, experience_level, frequency, workout_duration)::text from public.profiles),
  '(recomposition,home,beginner,4,45)',
  'a User reads their own Training preferences back'
);
select lives_ok(
  $$update public.profiles
    set goal = null, place = null, experience_level = null, frequency = null, workout_duration = null$$,
  'a User clears their own Training preferences'
);
select is(
  (select row(goal, place, experience_level, frequency, workout_duration)::text from public.profiles),
  '(,,,,)',
  'a cleared Training preference reads as not set'
);

-- Every value a Plan write takes is taken (@fitme/core's lists and bounds)
select lives_ok($$update public.profiles set goal = 'muscle-gain'$$, 'goal muscle-gain');
select lives_ok($$update public.profiles set goal = 'fat-loss'$$, 'goal fat-loss');
select lives_ok($$update public.profiles set goal = 'recomposition'$$, 'goal recomposition');
select lives_ok($$update public.profiles set goal = 'strength-performance'$$, 'goal strength-performance');
select lives_ok($$update public.profiles set goal = 'general-health-fitness'$$, 'goal general-health-fitness');
select lives_ok($$update public.profiles set place = 'gym'$$, 'place gym');
select lives_ok($$update public.profiles set place = 'home'$$, 'place home');
select lives_ok($$update public.profiles set experience_level = 'beginner'$$, 'experience beginner');
select lives_ok($$update public.profiles set experience_level = 'intermediate'$$, 'experience intermediate');
select lives_ok($$update public.profiles set experience_level = 'advanced'$$, 'experience advanced');
select lives_ok($$update public.profiles set frequency = 1, workout_duration = 1$$,
  'the lowest frequency and workout duration');
select lives_ok($$update public.profiles set frequency = 7, workout_duration = 600$$,
  'the highest frequency and workout duration');

-- Anything outside them is refused
select throws_ok($$update public.profiles set goal = 'strength'$$, '23514', null,
  'a goal outside the list is refused');
select throws_ok($$update public.profiles set place = 'park'$$, '23514', null,
  'a place outside the list is refused');
select throws_ok($$update public.profiles set experience_level = 'expert'$$, '23514', null,
  'an experience level outside the list is refused');
select throws_ok($$update public.profiles set frequency = 0$$, '23514', null,
  'a frequency under 1 is refused');
select throws_ok($$update public.profiles set frequency = 8$$, '23514', null,
  'a frequency over 7 is refused');
select throws_ok($$update public.profiles set workout_duration = 0$$, '23514', null,
  'a workout duration under 1 minute is refused');
select throws_ok($$update public.profiles set workout_duration = 601$$, '23514', null,
  'a workout duration over 600 minutes is refused');

-- ------------------------------------------------------------
-- Another User can't read or write them
-- ------------------------------------------------------------
set local request.jwt.claims = '{"sub":"user_2PrefsB0000000000000000","role":"authenticated"}';

select is_empty($$select goal from public.profiles$$,
  'another User can''t read the Training preferences');
select is_empty($$update public.profiles set goal = 'fat-loss' returning id$$,
  'another User can''t change the Training preferences');
select throws_ok(
  $$insert into public.profiles (user_id, gender, age, weight, height, goal)
    values ('user_2PrefsA0000000000000000', 'male', 30, 80, 180, 'fat-loss')$$,
  '42501', null,
  'another User can''t create a Profile with Training preferences for them'
);

-- ------------------------------------------------------------
-- A retired User can't write them back
-- ------------------------------------------------------------
reset role;
insert into private.retired_user_ids (user_id) values ('user_2PrefsA0000000000000000');

set local role authenticated;
set local request.jwt.claims = '{"sub":"user_2PrefsA0000000000000000","role":"authenticated"}';

select is_empty($$update public.profiles set goal = 'fat-loss' returning id$$,
  'a retired User can''t change their Training preferences with an old token');

reset role;
select is(
  (select goal from public.profiles where id = 'f2f00000-0000-0000-0000-000000000001'),
  'general-health-fitness',
  'the retired User''s Profile is left as it was'
);

select * from finish();
rollback;
