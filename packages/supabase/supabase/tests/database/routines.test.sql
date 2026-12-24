-- Routines (ADR 0029): the Plan tables under their Routine names (routines,
-- routine_exercises with routine_id, routine_exercise_sets with
-- routine_exercise_id) with their indexes, constraints and policies, from the
-- swap step (20261202150000_routines_swap.sql); and, from the contract step
-- (20261203120000_routines_contract.sql), nothing of a Plan's left under the
-- old names: no workout_sessions.workout_id and no trigger keeping it equal to
-- routine_id, with workout_sessions_all checking a Workout Session's Routine
-- through routine_id. The names workouts, workout_exercises and
-- workout_exercise_sets have since gone to the Workout Session tables' views
-- (ADR 0036, workouts_expand.test.sql).
-- Run with `pnpm db test:db` (supabase test db).
begin;

select plan(35);

-- ------------------------------------------------------------
-- The tables under their new names
-- ------------------------------------------------------------
select has_table('public', 'routines', 'routines is a table');
select has_table('public', 'routine_exercises', 'routine_exercises is a table');
select has_table('public', 'routine_exercise_sets', 'routine_exercise_sets is a table');

select columns_are('public', 'routines',
  array['id', 'plan_id', 'name', 'description', 'order', 'created_at', 'updated_at'],
  'routines has its columns');
select hasnt_column('public', 'routines', 'cover',
  'routines has no cover: a Routine has no Cover (ADR 0030)');
select columns_are('public', 'routine_exercises',
  array['id', 'routine_id', 'exercise_slug', 'order', 'request_key', 'created_at', 'updated_at'],
  'routine_exercises has its columns, routine_id among them');
select columns_are('public', 'routine_exercise_sets',
  array['id', 'routine_exercise_id', 'order', 'reps_recommended', 'weight_recommended',
    'rest_recommended', 'request_key', 'created_at', 'updated_at'],
  'routine_exercise_sets has its columns, routine_exercise_id among them');

select is(
  (select array_agg(format('%s %s', conrelid::regclass, conname) order by conrelid::regclass::text, conname)
   from pg_constraint
   where conrelid in ('public.routines'::regclass, 'public.routine_exercises'::regclass,
       'public.routine_exercise_sets'::regclass)),
  array[
    'routine_exercise_sets routine_exercise_sets_order_positive',
    'routine_exercise_sets routine_exercise_sets_pkey',
    'routine_exercise_sets routine_exercise_sets_routine_exercise_id_fkey',
    'routine_exercises routine_exercises_order_positive',
    'routine_exercises routine_exercises_pkey',
    'routine_exercises routine_exercises_routine_id_fkey',
    'routines routines_order_positive',
    'routines routines_pkey',
    'routines routines_plan_id_fkey'
  ],
  'every constraint has its table''s name'
);

select is(
  (select array_agg(format('%s %s', tablename, indexname) order by tablename, indexname)
   from pg_indexes
   where schemaname = 'public'
     and tablename in ('routines', 'routine_exercises', 'routine_exercise_sets')),
  array[
    'routine_exercise_sets routine_exercise_sets_pkey',
    'routine_exercise_sets routine_exercise_sets_request_key_key',
    'routine_exercise_sets routine_exercise_sets_routine_exercise_id_idx',
    'routine_exercises routine_exercises_pkey',
    'routine_exercises routine_exercises_request_key_key',
    'routine_exercises routine_exercises_routine_id_idx',
    'routines routines_pkey',
    'routines routines_plan_id_idx'
  ],
  'every index has its table''s name'
);

select is(
  (select array_agg(format('%s %s', tablename, policyname) order by tablename, policyname)
   from pg_policies
   where schemaname = 'public'
     and tablename in ('routines', 'routine_exercises', 'routine_exercise_sets')),
  array[
    'routine_exercise_sets routine_exercise_sets_all',
    'routine_exercises routine_exercises_all',
    'routines routines_all'
  ],
  'every policy has its table''s name'
);

select is(
  (select array_agg(c.relname::text order by c.relname)
   from pg_class c
   where c.oid in ('public.routines'::regclass, 'public.routine_exercises'::regclass,
       'public.routine_exercise_sets'::regclass)
     and c.relrowsecurity),
  array['routine_exercise_sets', 'routine_exercises', 'routines'],
  'RLS is enabled on every Routine table'
);

-- ------------------------------------------------------------
-- Nothing left under the old names
-- ------------------------------------------------------------
select is(
  (select array_agg(format('%s %s', view_name, table_name) order by view_name)
   from information_schema.view_table_usage
   where view_schema = 'public'
     and view_name in ('workouts', 'workout_exercises', 'workout_exercise_sets')),
  array[
    'workout_exercise_sets workout_session_exercise_sets',
    'workout_exercises workout_session_exercises',
    'workouts workout_sessions'
  ],
  'the old names are views over the Workout Session tables, none over a Routine table'
);
select hasnt_table('public', 'workouts', 'no table is named workouts');
select hasnt_table('public', 'workout_exercises', 'no table is named workout_exercises');
select hasnt_table('public', 'workout_exercise_sets', 'no table is named workout_exercise_sets');

select hasnt_column('public', 'workout_sessions', 'workout_id',
  'workout_sessions.workout_id is gone');
select hasnt_index('public', 'workout_sessions', 'workout_sessions_workout_id_idx',
  'workout_id''s index is gone');
select hasnt_trigger('public', 'workout_sessions', 'sync_workout_session_routine_id',
  'the trigger keeping workout_id equal to routine_id is gone');
select hasnt_function('private', 'sync_workout_session_routine_id',
  'the trigger''s function is gone');

-- ------------------------------------------------------------
-- workout_sessions.routine_id
-- ------------------------------------------------------------
select col_type_is('public', 'workout_sessions', 'routine_id', 'uuid', 'routine_id is a uuid');
select col_is_null('public', 'workout_sessions', 'routine_id', 'routine_id is nullable');
select col_hasnt_default('public', 'workout_sessions', 'routine_id', 'routine_id has no default');
select has_index('public', 'workout_sessions', 'workout_sessions_routine_id_idx', array['routine_id'],
  'routine_id is indexed');
select is(
  (select array_agg(format('%s %s %s %s', conname, confrelid::regclass, confdeltype, confupdtype)
     order by conname)
   from pg_constraint
   where conrelid = 'public.workout_sessions'::regclass
     and contype = 'f'
     and confrelid = 'public.routines'::regclass),
  array['workout_sessions_routine_id_fkey routines n a'],
  'routine_id is the one reference to routines, ON DELETE SET NULL'
);

-- workout_sessions_all checks the Routine through routine_id, and nothing in
-- any policy names the old column or tables
select ok(
  (select with_check ~ 'workout_sessions\.routine_id' from pg_policies
   where schemaname = 'public' and tablename = 'workout_sessions'
     and policyname = 'workout_sessions_all'),
  'workout_sessions_all checks the Routine through routine_id'
);
select is_empty(
  $$
    select tablename, policyname from pg_policies
    where schemaname = 'public'
      and (coalesce(qual, '') ~ '\m(workout_id|workouts|workout_exercises|workout_exercise_sets)\M'
        or coalesce(with_check, '') ~ '\m(workout_id|workouts|workout_exercises|workout_exercise_sets)\M')
  $$,
  'no policy names workout_id or an old table'
);

-- ------------------------------------------------------------
-- Fixtures (as postgres, bypassing RLS): a Plan and Routine for each User
-- ------------------------------------------------------------
insert into public.plans (id, user_id, goal, place, frequency) values
  ('82900000-0000-4000-8000-000000000001', 'user_routineOwner', 'strength', 'gym', 3),
  ('82900000-0000-4000-8000-000000000002', 'user_routineOther', 'strength', 'gym', 3);

insert into public.routines (id, plan_id, "order", name, description) values
  ('82900000-0000-4000-8000-000000000011', '82900000-0000-4000-8000-000000000001', 1, 'Day A', 'Legs'),
  ('82900000-0000-4000-8000-000000000012', '82900000-0000-4000-8000-000000000001', 2, 'Day B', 'Push'),
  ('82900000-0000-4000-8000-000000000013', '82900000-0000-4000-8000-000000000002', 1, 'Their day', 'Pull');

-- ------------------------------------------------------------
-- RLS through routine_id, as the owner
-- ------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"user_routineOwner","role":"authenticated"}', true);
set local role authenticated;

select lives_ok(
  $$insert into public.workout_sessions (id, user_id, routine_id, plan_id, started_at) values
    ('82900000-0000-4000-8000-000000000031', 'user_routineOwner',
     '82900000-0000-4000-8000-000000000011', '82900000-0000-4000-8000-000000000001', now())$$,
  'a User starts a session of their own Routine'
);
select throws_ok(
  $$insert into public.workout_sessions (user_id, routine_id, started_at, finished_at) values
    ('user_routineOwner', '82900000-0000-4000-8000-000000000013',
     now() - interval '1 day', now() - interval '1 day')$$,
  '42501', null,
  'a User can''t start a session of another User''s Routine'
);
select lives_ok(
  $$update public.workout_sessions set routine_id = '82900000-0000-4000-8000-000000000012'
    where id = '82900000-0000-4000-8000-000000000031'$$,
  'a User repoints their session at another of their own Routines'
);
select throws_ok(
  $$update public.workout_sessions set routine_id = '82900000-0000-4000-8000-000000000013'
    where id = '82900000-0000-4000-8000-000000000031'$$,
  '42501', null,
  'a User can''t repoint their session at another User''s Routine'
);
select results_eq(
  $$select routine_id from public.workout_sessions$$,
  $$values ('82900000-0000-4000-8000-000000000012'::uuid)$$,
  'the owner sees their own session, on their own Routine'
);

-- ------------------------------------------------------------
-- As the other User
-- ------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"user_routineOther","role":"authenticated"}', true);

select is_empty($$select id from public.workout_sessions$$,
  'another User sees none of the owner''s sessions');
select is_empty(
  $$update public.workout_sessions set routine_id = '82900000-0000-4000-8000-000000000013'
    where id = '82900000-0000-4000-8000-000000000031' returning id$$,
  'another User updates none of the owner''s sessions'
);
select results_eq(
  $$select id from public.routines$$,
  $$values ('82900000-0000-4000-8000-000000000013'::uuid)$$,
  'another User sees their own Routines only'
);

-- ------------------------------------------------------------
-- Deleting the Routine clears routine_id and keeps the session
-- ------------------------------------------------------------
reset role;

delete from public.routines where id = '82900000-0000-4000-8000-000000000012';
select results_eq(
  $$select routine_id, user_id from public.workout_sessions
    where id = '82900000-0000-4000-8000-000000000031'$$,
  $$values (null::uuid, 'user_routineOwner'::text)$$,
  'deleting the Routine clears routine_id and keeps the Workout Session'
);

select * from finish();
rollback;
