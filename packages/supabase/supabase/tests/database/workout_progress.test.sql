-- The Progress counts (20261101100000_workout_session_progress.sql) under
-- their names since 20261224200000_workouts_swap.sql, whose trigger functions
-- were replaced by hand: a function body doesn't follow a rename.
-- Run with `pnpm db test:db` (supabase test db).
begin;
select plan(21);

select has_index('public', 'workout_progress', 'workout_progress_qualifying_idx',
  array['user_id', 'started_at', 'finished_at'], 'qualification and both time bounds are indexed');
select is(
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'private' and p.proname in ('sync_workout_progress',
     'sync_workout_exercise_progress', 'count_workout_logged_sets', 'count_workout_progress')
   and p.prosecdef and p.proconfig @> array['search_path=""']),
  4::bigint, 'all cache triggers are owner-run with an empty search path');
select ok(not has_function_privilege('authenticated', 'private.count_workout_progress()', 'EXECUTE'),
  'callers cannot invoke the owner-run trigger function');
select ok(not has_table_privilege('authenticated', 'private.workout_exercise_progress', 'SELECT'),
  'private Exercise counters are not readable through the Data API');
select ok(not has_table_privilege('service_role', 'public.workout_progress', 'UPDATE'),
  'only the triggers, including under the backend role, update counters');

insert into public.workouts (id, user_id, started_at, finished_at)
values ('11111111-4640-4000-8000-000000000001', 'user_progressPolicy', now(), now());
insert into public.workout_exercises (id, workout_id, exercise_slug, "order")
values ('11111111-4640-4000-8000-000000000002', '11111111-4640-4000-8000-000000000001', 'progress', 1);
insert into public.workout_exercise_sets (workout_exercise_id, "order", reps_completed)
values ('11111111-4640-4000-8000-000000000002', 1, 8);
select set_config('request.jwt.claims', '{"sub":"user_progressPolicy","role":"authenticated"}', true);
set local role authenticated;
select is((select completed_set_count from public.workout_progress), 1::bigint,
  'caller reads own trigger-maintained Workout count');
select throws_ok($$insert into public.workout_progress (workout_id, user_id, started_at)
  values ('11111111-4640-4000-8000-000000000001', 'user_progressPolicy', now())$$,
  '42501', null, 'caller cannot insert aggregate rows');
select throws_ok($$update public.workout_progress set completed_set_count = 999$$,
  '42501', null, 'caller cannot forge a counter');
select throws_ok($$delete from public.workout_progress$$,
  '42501', null, 'caller cannot remove aggregate rows');
reset role;
select set_config('request.jwt.claims', '{"sub":"user_otherProgressPolicy","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*) from public.workout_progress), 0::bigint, 'another User sees no aggregates');
reset role;
delete from public.workout_exercises where id = '11111111-4640-4000-8000-000000000002';
select is((select completed_set_count from public.workout_progress where user_id = 'user_progressPolicy'), 0::bigint,
  'deleting an Exercise cascades its cached count exactly once');
delete from public.workouts where user_id = 'user_progressPolicy';
select is((select count(*) from public.workout_progress where user_id = 'user_progressPolicy'), 0::bigint,
  'deleting a Workout cascades its aggregate');

-- ------------------------------------------------------------
-- Adding, moving and removing Exercises and sets, across two Workouts
-- ------------------------------------------------------------
insert into public.workouts (id, user_id, started_at, finished_at) values
  ('13530000-0000-4000-8000-000000000001', 'user_progressMoves', now(), now()),
  ('13530000-0000-4000-8000-000000000002', 'user_progressMoves', now(), now());
insert into public.workout_exercises (id, workout_id, exercise_slug, "order") values
  ('13530000-0000-4000-8000-000000000011', '13530000-0000-4000-8000-000000000001', 'squat', 1),
  ('13530000-0000-4000-8000-000000000012', '13530000-0000-4000-8000-000000000001', 'lunge', 2),
  ('13530000-0000-4000-8000-000000000021', '13530000-0000-4000-8000-000000000002', 'row', 1);

-- The counts of the two Workouts, first and second
create function pg_temp.workout_counts() returns bigint[] language sql as
  $$select array_agg(completed_set_count order by workout_id)
    from public.workout_progress where user_id = 'user_progressMoves'$$;
-- And of the three Exercises, in the order above
create function pg_temp.exercise_counts() returns bigint[] language sql as
  $$select array_agg(completed_set_count order by workout_exercise_id)
    from private.workout_exercise_progress
    where workout_id in ('13530000-0000-4000-8000-000000000001', '13530000-0000-4000-8000-000000000002')$$;

select is(pg_temp.workout_counts(), array[0, 0]::bigint[], 'Exercises without sets count nothing');

insert into public.workout_exercise_sets (id, workout_exercise_id, "order", reps_completed) values
  ('13530000-0000-4000-8000-000000000111', '13530000-0000-4000-8000-000000000011', 1, 8),
  ('13530000-0000-4000-8000-000000000112', '13530000-0000-4000-8000-000000000011', 2, 6),
  ('13530000-0000-4000-8000-000000000113', '13530000-0000-4000-8000-000000000011', 3, null),
  ('13530000-0000-4000-8000-000000000121', '13530000-0000-4000-8000-000000000012', 1, 0);
select is(pg_temp.workout_counts(), array[2, 0]::bigint[], 'only sets with positive reps are counted');

update public.workout_exercise_sets set reps_completed = 5
  where id = '13530000-0000-4000-8000-000000000113';
update public.workout_exercise_sets set reps_completed = 0
  where id = '13530000-0000-4000-8000-000000000112';
select is(pg_temp.workout_counts(), array[2, 0]::bigint[], 'logging a set adds it and zeroing one takes it back');

update public.workout_exercise_sets set workout_exercise_id = '13530000-0000-4000-8000-000000000021'
  where id = '13530000-0000-4000-8000-000000000113';
select is(pg_temp.workout_counts(), array[1, 1]::bigint[], 'a set moved to another Workout''s Exercise moves its count');
select is(pg_temp.exercise_counts(), array[1, 0, 1]::bigint[], 'and so do the Exercises'' own counts');

update public.workout_exercises set workout_id = '13530000-0000-4000-8000-000000000002', "order" = 2
  where id = '13530000-0000-4000-8000-000000000011';
select is(pg_temp.workout_counts(), array[0, 2]::bigint[], 'an Exercise moved to another Workout takes its count along');

-- The same through the old names, for code deployed before the swap
update public.workout_session_exercises
  set workout_session_id = '13530000-0000-4000-8000-000000000001', "order" = 1
  where id = '13530000-0000-4000-8000-000000000011';
select is(pg_temp.workout_counts(), array[1, 1]::bigint[], 'and back, moved through workout_session_exercises');
update public.workout_session_exercise_sets
  set workout_session_exercise_id = '13530000-0000-4000-8000-000000000012'
  where id = '13530000-0000-4000-8000-000000000113';
select is(pg_temp.workout_counts(), array[2, 0]::bigint[], 'as is a set moved through workout_session_exercise_sets');

delete from public.workout_exercise_sets where id = '13530000-0000-4000-8000-000000000111';
delete from public.workout_exercises where id = '13530000-0000-4000-8000-000000000012';
select is(pg_temp.workout_counts(), array[0, 0]::bigint[], 'removing a set and an Exercise takes their counts back');

select * from finish();
rollback;
