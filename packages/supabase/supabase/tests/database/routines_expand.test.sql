-- Routines, the expand step (20261202120000_routines_expand.sql, ADR 0029):
-- the views routines, routine_exercises and routine_exercise_sets over the
-- Plan tables, and workout_sessions.routine_id kept equal to workout_id.
-- Run with `pnpm db test:db` (supabase test db).
begin;

select plan(54);

-- ------------------------------------------------------------
-- The views' shape
-- ------------------------------------------------------------
select has_view('public', 'routines', 'routines is a view');
select has_view('public', 'routine_exercises', 'routine_exercises is a view');
select has_view('public', 'routine_exercise_sets', 'routine_exercise_sets is a view');

select columns_are('public', 'routines',
  array['id', 'plan_id', 'name', 'description', 'order', 'cover', 'created_at', 'updated_at'],
  'routines has every column of workouts');
select columns_are('public', 'routine_exercises',
  array['id', 'routine_id', 'exercise_slug', 'order', 'request_key', 'created_at', 'updated_at'],
  'routine_exercises has every column of workout_exercises, workout_id as routine_id');
select columns_are('public', 'routine_exercise_sets',
  array['id', 'routine_exercise_id', 'order', 'reps_recommended', 'weight_recommended',
    'rest_recommended', 'request_key', 'created_at', 'updated_at'],
  'routine_exercise_sets has every column of workout_exercise_sets, workout_exercise_id as routine_exercise_id');

-- security_invoker, so the caller's grants and the tables' RLS apply
select is(
  (select array_agg(c.relname::text order by c.relname)
   from pg_class c
   where c.oid in ('public.routines'::regclass, 'public.routine_exercises'::regclass,
       'public.routine_exercise_sets'::regclass)
     and exists (select from pg_options_to_table(c.reloptions) o
         where o.option_name = 'security_invoker' and o.option_value in ('true', 'on', '1', 'yes'))),
  array['routine_exercise_sets', 'routine_exercises', 'routines'],
  'every Routine view is security_invoker'
);

-- Postgres updates a plain one-table view through to its table
select is(
  (select array_agg(table_name::text order by table_name)
   from information_schema.views
   where table_schema = 'public'
     and table_name in ('routines', 'routine_exercises', 'routine_exercise_sets')
     and is_insertable_into = 'YES' and is_updatable = 'YES'),
  array['routine_exercise_sets', 'routine_exercises', 'routines'],
  'every Routine view takes inserts, updates and deletes'
);

-- The same grants as each view's table for authenticated and service_role,
-- and none for anon
select is_empty(
  $$
    select v.view, r.role
    from (values
      ('public.routines'::regclass, 'public.workouts'::regclass),
      ('public.routine_exercises'::regclass, 'public.workout_exercises'::regclass),
      ('public.routine_exercise_sets'::regclass, 'public.workout_exercise_sets'::regclass)
    ) as v(view, tbl)
    cross join unnest(array['authenticated', 'service_role']) as r(role)
    where array(
        select acl.privilege_type from pg_class c cross join lateral aclexplode(c.relacl) acl
        where c.oid = v.view and acl.grantee = r.role::regrole order by 1)
      is distinct from array(
        select acl.privilege_type from pg_class c cross join lateral aclexplode(c.relacl) acl
        where c.oid = v.tbl and acl.grantee = r.role::regrole order by 1)
  $$,
  'each Routine view grants authenticated and service_role what its table does'
);

select is_empty(
  $$
    select c.relname
    from pg_class c cross join lateral aclexplode(c.relacl) acl
    where c.oid in ('public.routines'::regclass, 'public.routine_exercises'::regclass,
        'public.routine_exercise_sets'::regclass)
      and acl.grantee in (0, 'anon'::regrole)
  $$,
  'anon and PUBLIC hold nothing on the Routine views'
);

-- ------------------------------------------------------------
-- workout_sessions.routine_id's shape
-- ------------------------------------------------------------
select col_type_is('public', 'workout_sessions', 'routine_id', 'uuid', 'routine_id is a uuid');
select col_is_null('public', 'workout_sessions', 'routine_id', 'routine_id is nullable, as workout_id is');
select col_hasnt_default('public', 'workout_sessions', 'routine_id', 'routine_id has no default');
select has_index('public', 'workout_sessions', 'workout_sessions_routine_id_idx', array['routine_id'],
  'routine_id is indexed, as workout_id is');
select is(
  (select array_agg(format('%s %s %s', confrelid::regclass, confdeltype, confupdtype)
     order by conname)
   from pg_constraint
   where conrelid = 'public.workout_sessions'::regclass
     and contype = 'f'
     and conname in ('workout_sessions_routine_id_fkey', 'workout_sessions_workout_id_fkey')),
  array['workouts n a', 'workouts n a'],
  'routine_id references workouts with the same rule as workout_id: ON DELETE SET NULL'
);

-- ------------------------------------------------------------
-- Fixtures (as postgres, bypassing RLS): a Plan for each User
-- ------------------------------------------------------------
insert into public.plans (id, user_id, goal, place, frequency) values
  ('82900000-0000-4000-8000-000000000001', 'user_routineOwner', 'strength', 'gym', 3),
  ('82900000-0000-4000-8000-000000000002', 'user_routineOther', 'strength', 'gym', 3);

insert into public.workouts (id, plan_id, "order", name, description) values
  ('82900000-0000-4000-8000-000000000011', '82900000-0000-4000-8000-000000000001', 1, 'Day A', 'Legs'),
  ('82900000-0000-4000-8000-000000000012', '82900000-0000-4000-8000-000000000001', 2, 'Day B', 'Push'),
  ('82900000-0000-4000-8000-000000000013', '82900000-0000-4000-8000-000000000002', 1, 'Their day', 'Pull');

-- ------------------------------------------------------------
-- The trigger keeps routine_id and workout_id equal
-- ------------------------------------------------------------
insert into public.workout_sessions (id, user_id, workout_id, plan_id, started_at) values
  ('82900000-0000-4000-8000-000000000031', 'user_routineOwner',
   '82900000-0000-4000-8000-000000000011', '82900000-0000-4000-8000-000000000001', now());
select is(
  (select routine_id from public.workout_sessions where id = '82900000-0000-4000-8000-000000000031'),
  '82900000-0000-4000-8000-000000000011'::uuid,
  'an insert setting workout_id sets routine_id to it'
);

insert into public.workout_sessions (id, user_id, routine_id, plan_id, started_at, finished_at) values
  ('82900000-0000-4000-8000-000000000032', 'user_routineOwner',
   '82900000-0000-4000-8000-000000000012', '82900000-0000-4000-8000-000000000001',
   now() - interval '1 day', now() - interval '1 day');
select is(
  (select workout_id from public.workout_sessions where id = '82900000-0000-4000-8000-000000000032'),
  '82900000-0000-4000-8000-000000000012'::uuid,
  'an insert setting routine_id sets workout_id to it'
);

select lives_ok(
  $$insert into public.workout_sessions (id, user_id, workout_id, routine_id, started_at, finished_at) values
    ('82900000-0000-4000-8000-000000000033', 'user_routineOwner',
     '82900000-0000-4000-8000-000000000011', '82900000-0000-4000-8000-000000000011',
     now() - interval '2 days', now() - interval '2 days')$$,
  'an insert setting both to the same Routine is taken'
);
select throws_ok(
  $$insert into public.workout_sessions (user_id, workout_id, routine_id, started_at) values
    ('user_routineOwner', '82900000-0000-4000-8000-000000000011',
     '82900000-0000-4000-8000-000000000012', now() - interval '3 days')$$,
  '23514', 'workout_id and routine_id must be equal',
  'an insert setting them to different Routines is refused'
);

update public.workout_sessions set workout_id = '82900000-0000-4000-8000-000000000012'
where id = '82900000-0000-4000-8000-000000000031';
select is(
  (select routine_id from public.workout_sessions where id = '82900000-0000-4000-8000-000000000031'),
  '82900000-0000-4000-8000-000000000012'::uuid,
  'an update of workout_id carries routine_id with it'
);

update public.workout_sessions set routine_id = '82900000-0000-4000-8000-000000000011'
where id = '82900000-0000-4000-8000-000000000031';
select is(
  (select workout_id from public.workout_sessions where id = '82900000-0000-4000-8000-000000000031'),
  '82900000-0000-4000-8000-000000000011'::uuid,
  'an update of routine_id carries workout_id with it'
);

update public.workout_sessions set routine_id = null
where id = '82900000-0000-4000-8000-000000000033';
select is(
  (select workout_id from public.workout_sessions where id = '82900000-0000-4000-8000-000000000033'),
  null::uuid,
  'clearing routine_id clears workout_id'
);

select throws_ok(
  $$update public.workout_sessions
    set workout_id = '82900000-0000-4000-8000-000000000011',
        routine_id = '82900000-0000-4000-8000-000000000012'
    where id = '82900000-0000-4000-8000-000000000033'$$,
  '23514', 'workout_id and routine_id must be equal',
  'an update setting them to different Routines is refused'
);

update public.workout_sessions set finished_at = now() - interval '12 hours'
where id = '82900000-0000-4000-8000-000000000032';
select is(
  (select routine_id from public.workout_sessions where id = '82900000-0000-4000-8000-000000000032'),
  '82900000-0000-4000-8000-000000000012'::uuid,
  'an update of another column leaves both as they were'
);

delete from public.workouts where id = '82900000-0000-4000-8000-000000000012';
select results_eq(
  $$select workout_id, routine_id from public.workout_sessions
    where id = '82900000-0000-4000-8000-000000000032'$$,
  $$values (null::uuid, null::uuid)$$,
  'deleting the Routine clears both and keeps the Workout Session'
);

-- ------------------------------------------------------------
-- Through the views, as the owner
-- ------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"user_routineOwner","role":"authenticated"}', true);
set local role authenticated;

select lives_ok(
  $$insert into public.routines (id, plan_id, "order", name, description) values
    ('82900000-0000-4000-8000-000000000014', '82900000-0000-4000-8000-000000000001', 2, 'Day B', 'Push')$$,
  'a User inserts a Routine into their own Plan through routines'
);
select isnt(
  (select created_at from public.workouts where id = '82900000-0000-4000-8000-000000000014'),
  null::timestamptz,
  'a column the insert leaves out takes the table''s default'
);
select lives_ok(
  $$insert into public.routine_exercises (id, routine_id, exercise_slug, "order") values
    ('82900000-0000-4000-8000-000000000021', '82900000-0000-4000-8000-000000000014', 'bench-press', 1)$$,
  'a User inserts a Routine Exercise through routine_exercises'
);
select is(
  (select workout_id from public.workout_exercises where id = '82900000-0000-4000-8000-000000000021'),
  '82900000-0000-4000-8000-000000000014'::uuid,
  'routine_id is written to workout_id'
);
select lives_ok(
  $$insert into public.routine_exercise_sets
      (routine_exercise_id, "order", reps_recommended, weight_recommended, rest_recommended)
    values ('82900000-0000-4000-8000-000000000021', 1, 8, 60, 90)$$,
  'a User inserts a set through routine_exercise_sets'
);
select is(
  (select count(*)::int from public.workout_exercise_sets
   where workout_exercise_id = '82900000-0000-4000-8000-000000000021'),
  1,
  'routine_exercise_id is written to workout_exercise_id'
);

select results_eq(
  $$select id from public.routines order by "order", id$$,
  $$values ('82900000-0000-4000-8000-000000000011'::uuid), ('82900000-0000-4000-8000-000000000014'::uuid)$$,
  'routines shows the owner their own Routines only'
);
select results_eq(
  $$select routine_id, exercise_slug from public.routine_exercises$$,
  $$values ('82900000-0000-4000-8000-000000000014'::uuid, 'bench-press')$$,
  'routine_exercises shows the owner their own Routine Exercises'
);
select results_eq(
  $$select routine_exercise_id, reps_recommended from public.routine_exercise_sets$$,
  $$values ('82900000-0000-4000-8000-000000000021'::uuid, 8)$$,
  'routine_exercise_sets shows the owner their own sets'
);

update public.routines set name = 'Push day' where id = '82900000-0000-4000-8000-000000000014';
update public.routine_exercises set exercise_slug = 'incline-bench-press'
  where id = '82900000-0000-4000-8000-000000000021';
update public.routine_exercise_sets set reps_recommended = 10
  where routine_exercise_id = '82900000-0000-4000-8000-000000000021';
select results_eq(
  $$select w.name, we.exercise_slug, ws.reps_recommended
    from public.workouts w
    join public.workout_exercises we on we.workout_id = w.id
    join public.workout_exercise_sets ws on ws.workout_exercise_id = we.id
    where w.id = '82900000-0000-4000-8000-000000000014'$$,
  $$values ('Push day', 'incline-bench-press', 10)$$,
  'updates through the views reach the tables'
);

-- A Workout Session can't point at another User's Routine through either
-- column: the trigger fills workout_id, which RLS checks
select throws_ok(
  $$insert into public.workout_sessions (user_id, routine_id, started_at, finished_at) values
    ('user_routineOwner', '82900000-0000-4000-8000-000000000013',
     now() - interval '4 days', now() - interval '4 days')$$,
  '42501', null,
  'a User can''t start a session of another User''s Routine through routine_id'
);

-- ------------------------------------------------------------
-- Through the views, as the other User
-- ------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"user_routineOther","role":"authenticated"}', true);

select results_eq(
  $$select id from public.routines$$,
  $$values ('82900000-0000-4000-8000-000000000013'::uuid)$$,
  'routines shows another User their own Routines only'
);
select is_empty($$select id from public.routine_exercises$$,
  'another User sees none of the owner''s Routine Exercises');
select is_empty($$select id from public.routine_exercise_sets$$,
  'another User sees none of the owner''s sets');

select throws_ok(
  $$insert into public.routines (plan_id, "order", name, description) values
    ('82900000-0000-4000-8000-000000000001', 3, 'Sneaky', '')$$,
  '42501', null,
  'another User can''t insert a Routine into the owner''s Plan'
);
select throws_ok(
  $$insert into public.routine_exercises (routine_id, exercise_slug, "order") values
    ('82900000-0000-4000-8000-000000000014', 'squat', 2)$$,
  '42501', null,
  'another User can''t insert a Routine Exercise into the owner''s Routine'
);
select throws_ok(
  $$insert into public.routine_exercise_sets
      (routine_exercise_id, "order", reps_recommended, weight_recommended, rest_recommended)
    values ('82900000-0000-4000-8000-000000000021', 2, 8, 60, 90)$$,
  '42501', null,
  'another User can''t insert a set into the owner''s Routine Exercise'
);
select is_empty(
  $$update public.routines set name = 'Mine now'
    where id = '82900000-0000-4000-8000-000000000014' returning id$$,
  'another User updates none of the owner''s Routines'
);
select is_empty(
  $$delete from public.routine_exercise_sets
    where routine_exercise_id = '82900000-0000-4000-8000-000000000021' returning id$$,
  'another User deletes none of the owner''s sets'
);
select is_empty(
  $$delete from public.routine_exercises
    where id = '82900000-0000-4000-8000-000000000021' returning id$$,
  'another User deletes none of the owner''s Routine Exercises'
);
select is_empty(
  $$delete from public.routines
    where id = '82900000-0000-4000-8000-000000000014' returning id$$,
  'another User deletes none of the owner''s Routines'
);

-- ------------------------------------------------------------
-- Deleting through the views, as the owner
-- ------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"user_routineOwner","role":"authenticated"}', true);

with deleted as (
  delete from public.routine_exercise_sets
  where routine_exercise_id = '82900000-0000-4000-8000-000000000021' returning reps_recommended
)
select is((select array_agg(reps_recommended) from deleted), array[10],
  'the owner deletes their set through routine_exercise_sets');
with deleted as (
  delete from public.routine_exercises
  where id = '82900000-0000-4000-8000-000000000021' returning exercise_slug
)
select is((select array_agg(exercise_slug) from deleted), array['incline-bench-press'],
  'the owner deletes their Routine Exercise through routine_exercises');
with deleted as (
  delete from public.routines
  where id = '82900000-0000-4000-8000-000000000014' returning name
)
select is((select array_agg(name) from deleted), array['Push day'],
  'the owner deletes their Routine through routines');

reset role;
select is_empty(
  $$select id from public.workouts where id = '82900000-0000-4000-8000-000000000014'$$,
  'the delete reached workouts'
);
select is(
  (select name from public.workouts where id = '82900000-0000-4000-8000-000000000013'),
  'Their day',
  'the other User''s Routine is untouched'
);

-- ------------------------------------------------------------
-- The trigger's function is private and nobody calls it
-- ------------------------------------------------------------
select is(
  (select array_agg(a.attname::text order by a.attname)
   from pg_trigger t
   join pg_attribute a on a.attrelid = t.tgrelid and a.attnum = any(t.tgattr)
   where t.tgname = 'sync_workout_session_routine_id'
     and t.tgrelid = 'public.workout_sessions'::regclass),
  array['routine_id', 'workout_id'],
  'the trigger fires on writes to either column'
);
select ok(
  not (select prosecdef from pg_proc
       where oid = 'private.sync_workout_session_routine_id()'::regprocedure),
  'the trigger''s function runs as the caller'
);
select is_empty(
  $$
    select r.role
    from unnest(array['anon', 'authenticated', 'service_role']) as r(role)
    where has_function_privilege(r.role, 'private.sync_workout_session_routine_id()', 'EXECUTE')
  $$,
  'no role may call the trigger''s function'
);

select * from finish();
rollback;
