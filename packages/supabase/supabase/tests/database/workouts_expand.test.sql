-- Workouts, the expand step (20261224150000_workouts_expand.sql, ADR 0036):
-- the views workouts, workout_exercises, workout_exercise_sets and
-- workout_progress, and private.workout_exercise_progress, over the Workout
-- Session tables. personal_records.workout_id, from the same migration, has
-- personal_records_workout_id.test.sql.
-- Run with `pnpm db test:db` (supabase test db).
begin;

select plan(50);

-- ------------------------------------------------------------
-- The views' shape
-- ------------------------------------------------------------
select has_view('public', 'workouts', 'workouts is a view');
select has_view('public', 'workout_exercises', 'workout_exercises is a view');
select has_view('public', 'workout_exercise_sets', 'workout_exercise_sets is a view');
select has_view('public', 'workout_progress', 'workout_progress is a view');
select has_view('private', 'workout_exercise_progress', 'private.workout_exercise_progress is a view');

select columns_are('public', 'workouts',
  array['id', 'user_id', 'plan_id', 'routine_id', 'started_at', 'finished_at',
    'plan_changes_applied_at', 'created_at', 'updated_at'],
  'workouts has every column of workout_sessions');
select columns_are('public', 'workout_exercises',
  array['id', 'workout_id', 'exercise_slug', 'order', 'created_at', 'updated_at'],
  'workout_exercises has every column of workout_session_exercises, workout_session_id as workout_id');
select columns_are('public', 'workout_exercise_sets',
  array['id', 'workout_exercise_id', 'order', 'reps_recommended', 'weight_recommended',
    'rest_recommended', 'reps_completed', 'weight_completed', 'logged_at', 'note',
    'created_at', 'updated_at'],
  'workout_exercise_sets has every column of workout_session_exercise_sets, workout_session_exercise_id as workout_exercise_id');
select columns_are('public', 'workout_progress',
  array['workout_id', 'user_id', 'started_at', 'finished_at', 'completed_set_count'],
  'workout_progress has every column of workout_session_progress, workout_session_id as workout_id');
select columns_are('private', 'workout_exercise_progress',
  array['workout_exercise_id', 'workout_id', 'completed_set_count'],
  'private.workout_exercise_progress has every column of its table, both ids renamed');

-- Each view beside its table
create temporary table renamed (new_name regclass, old_name regclass) on commit drop;
insert into renamed values
  ('public.workouts', 'public.workout_sessions'),
  ('public.workout_exercises', 'public.workout_session_exercises'),
  ('public.workout_exercise_sets', 'public.workout_session_exercise_sets'),
  ('public.workout_progress', 'public.workout_session_progress'),
  ('private.workout_exercise_progress', 'private.workout_session_exercise_progress');

-- security_invoker, so the caller's grants and the tables' RLS apply
select is_empty(
  $$
    select r.new_name
    from renamed r join pg_class c on c.oid = r.new_name
    where not exists (select from pg_options_to_table(c.reloptions) o
      where o.option_name = 'security_invoker' and o.option_value in ('true', 'on', '1', 'yes'))
  $$,
  'every Workout view is security_invoker'
);

-- Everyone but the owner holds on a view exactly what they hold on its table
select is_empty(
  $$
    select r.new_name
    from renamed r
    where array(
        select format('%s %s', acl.grantee::regrole, acl.privilege_type)
        from pg_class c cross join lateral aclexplode(c.relacl) acl
        where c.oid = r.new_name and acl.grantee <> c.relowner order by 1)
      is distinct from array(
        select format('%s %s', acl.grantee::regrole, acl.privilege_type)
        from pg_class c cross join lateral aclexplode(c.relacl) acl
        where c.oid = r.old_name and acl.grantee <> c.relowner order by 1)
  $$,
  'each Workout view has its table''s grants, no more and no less'
);

-- ------------------------------------------------------------
-- Fixtures (as postgres, bypassing RLS): a Plan and Routine for each User,
-- and a finished Workout of the other User's with a logged set
-- ------------------------------------------------------------
insert into public.plans (id, user_id, goal, place, frequency) values
  ('13480000-0000-4000-8000-000000000001', 'user_workoutOwner', 'strength', 'gym', 3),
  ('13480000-0000-4000-8000-000000000002', 'user_workoutOther', 'strength', 'gym', 3);

insert into public.routines (id, plan_id, "order", name, description) values
  ('13480000-0000-4000-8000-000000000011', '13480000-0000-4000-8000-000000000001', 1, 'Day A', 'Legs'),
  ('13480000-0000-4000-8000-000000000012', '13480000-0000-4000-8000-000000000002', 1, 'Their day', 'Pull');

insert into public.workout_sessions (id, user_id, routine_id, plan_id, started_at, finished_at) values
  ('13480000-0000-4000-8000-000000000039', 'user_workoutOther',
   '13480000-0000-4000-8000-000000000012', '13480000-0000-4000-8000-000000000002',
   '2026-12-20 10:00+00', '2026-12-20 11:00+00');
insert into public.workout_session_exercises (id, workout_session_id, exercise_slug, "order") values
  ('13480000-0000-4000-8000-000000000049', '13480000-0000-4000-8000-000000000039', 'barbell-row', 1);
insert into public.workout_session_exercise_sets
  (id, workout_session_exercise_id, "order", reps_completed, weight_completed, logged_at) values
  ('13480000-0000-4000-8000-000000000059', '13480000-0000-4000-8000-000000000049', 1, 5, 70, now());

-- ------------------------------------------------------------
-- Through the views, as the owner
-- ------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"user_workoutOwner","role":"authenticated"}', true);
set local role authenticated;

-- Inserts, with the tables' defaults
select lives_ok(
  $$insert into public.workouts (user_id, routine_id, plan_id, started_at) values
    ('user_workoutOwner', '13480000-0000-4000-8000-000000000011',
     '13480000-0000-4000-8000-000000000001', '2026-12-24 10:00+00')$$,
  'a User starts a Workout through workouts'
);
select ok(
  (select id is not null and created_at is not null and updated_at is not null
     and finished_at is null
   from public.workout_sessions),
  'the columns the insert leaves out take the table''s defaults'
);
delete from public.workouts;
insert into public.workouts (id, user_id, routine_id, plan_id, started_at) values
  ('13480000-0000-4000-8000-000000000031', 'user_workoutOwner', '13480000-0000-4000-8000-000000000011',
   '13480000-0000-4000-8000-000000000001', '2026-12-24 10:00+00');
update public.workouts set started_at = '2026-12-24 11:00+00';
select results_eq(
  $$select id, started_at from public.workout_sessions$$,
  $$values ('13480000-0000-4000-8000-000000000031'::uuid, '2026-12-24 11:00+00'::timestamptz)$$,
  'an update of workouts reaches workout_sessions'
);
select lives_ok(
  $$insert into public.workout_exercises (id, workout_id, exercise_slug, "order") values
    ('13480000-0000-4000-8000-000000000041', '13480000-0000-4000-8000-000000000031', 'bench-press', 1)$$,
  'a User adds an Exercise through workout_exercises'
);
select results_eq(
  $$select workout_session_id, created_at is not null from public.workout_session_exercises$$,
  $$values ('13480000-0000-4000-8000-000000000031'::uuid, true)$$,
  'workout_id is written to workout_session_id, with the table''s defaults beside it'
);
select lives_ok(
  $$insert into public.workout_exercise_sets
      (id, workout_exercise_id, "order", reps_recommended, weight_recommended)
    values ('13480000-0000-4000-8000-000000000051', '13480000-0000-4000-8000-000000000041', 1, 8, 60)$$,
  'a User adds a set through workout_exercise_sets'
);
select results_eq(
  $$select workout_session_exercise_id, created_at is not null
    from public.workout_session_exercise_sets$$,
  $$values ('13480000-0000-4000-8000-000000000041'::uuid, true)$$,
  'workout_exercise_id is written to workout_session_exercise_id, with the table''s defaults beside it'
);

-- Updates, and the Progress count the tables' triggers keep
select results_eq(
  $$select workout_id, completed_set_count from public.workout_progress$$,
  $$values ('13480000-0000-4000-8000-000000000031'::uuid, 0::bigint)$$,
  'workout_progress counts no set before one is logged'
);
update public.workout_exercise_sets
  set reps_completed = 8, weight_completed = 62.5, logged_at = now(), note = 'Easy'
  where id = '13480000-0000-4000-8000-000000000051';
update public.workout_exercises set exercise_slug = 'incline-bench-press'
  where id = '13480000-0000-4000-8000-000000000041';
select results_eq(
  $$select e.exercise_slug, s.reps_completed, s.weight_completed, s.note
    from public.workout_session_exercises e
    join public.workout_session_exercise_sets s on s.workout_session_exercise_id = e.id$$,
  $$values ('incline-bench-press', 8, 62.5::numeric, 'Easy')$$,
  'updates of an Exercise and a set reach their tables'
);
select results_eq(
  $$select workout_id, completed_set_count from public.workout_progress$$,
  $$values ('13480000-0000-4000-8000-000000000031'::uuid, 1::bigint)$$,
  'a set logged through the view is counted in workout_progress'
);

-- ON CONFLICT against the one-open index (ADR 0013), as startWorkoutSession
-- writes it
with started as (
  insert into public.workouts (user_id, started_at)
  values ('user_workoutOwner', '2026-12-24 12:00+00')
  on conflict (user_id) where finished_at is null do nothing
  returning id
)
select is((select count(*) from started), 0::bigint,
  'a second start writes nothing against the one-open index');
select throws_ok(
  $$insert into public.workouts (user_id, started_at)
    values ('user_workoutOwner', '2026-12-24 12:00+00')$$,
  '23505', null,
  'without ON CONFLICT a second open Workout is refused'
);

-- Row locks, as the services take them
select results_eq(
  $$select id from public.workouts
    where id = '13480000-0000-4000-8000-000000000031' for no key update$$,
  $$values ('13480000-0000-4000-8000-000000000031'::uuid)$$,
  'a User row-locks their Workout through workouts (FOR NO KEY UPDATE)'
);
select results_eq(
  $$select id from public.workouts for update$$,
  $$values ('13480000-0000-4000-8000-000000000031'::uuid)$$,
  'and FOR UPDATE'
);
select results_eq(
  $$select id from public.workout_exercises
    where workout_id = '13480000-0000-4000-8000-000000000031' for no key update$$,
  $$values ('13480000-0000-4000-8000-000000000041'::uuid)$$,
  'a User row-locks their Exercise through workout_exercises'
);

-- Table locks, as every write takes them
select lives_ok(
  $$lock table public.workouts, public.workout_exercises, public.workout_exercise_sets
    in share row exclusive mode$$,
  'a User locks the three views'
);
select is(
  (select array_agg(relation::regclass::text order by relation::regclass::text)
   from pg_locks
   where pid = pg_backend_pid() and locktype = 'relation' and mode = 'ShareRowExclusiveLock'
     and relation in ('public.workout_sessions'::regclass,
       'public.workout_session_exercises'::regclass,
       'public.workout_session_exercise_sets'::regclass)),
  array['workout_session_exercise_sets', 'workout_session_exercises', 'workout_sessions'],
  'LOCK TABLE on the views locks their tables'
);

-- The Progress count stays the triggers' alone
select throws_ok(
  $$update public.workout_progress set completed_set_count = 999$$,
  '42501', null,
  'a User can''t change a count through workout_progress'
);
select throws_ok(
  $$insert into public.workout_progress (workout_id, user_id, started_at)
    values ('13480000-0000-4000-8000-000000000031', 'user_workoutOwner', now())$$,
  '42501', null,
  'a User can''t insert a count through workout_progress'
);
select throws_ok(
  $$delete from public.workout_progress$$,
  '42501', null,
  'a User can''t delete a count through workout_progress'
);
select throws_ok(
  $$select * from private.workout_exercise_progress$$,
  '42501', null,
  'a User can''t read the private counts'
);

-- RLS: what the owner sees and may write is theirs
select results_eq(
  $$select w.id, e.id, s.id, p.workout_id
    from public.workouts w
    full join public.workout_exercises e on e.workout_id = w.id
    full join public.workout_exercise_sets s on s.workout_exercise_id = e.id
    full join public.workout_progress p on p.workout_id = w.id$$,
  $$values ('13480000-0000-4000-8000-000000000031'::uuid, '13480000-0000-4000-8000-000000000041'::uuid,
    '13480000-0000-4000-8000-000000000051'::uuid, '13480000-0000-4000-8000-000000000031'::uuid)$$,
  'every view shows the owner their own rows only'
);
select throws_ok(
  $$insert into public.workouts (user_id, routine_id, started_at, finished_at) values
    ('user_workoutOwner', '13480000-0000-4000-8000-000000000012', now(), now())$$,
  '42501', null,
  'a User can''t start a Workout of another User''s Routine'
);

-- ------------------------------------------------------------
-- Through the views, as the other User
-- ------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"user_workoutOther","role":"authenticated"}', true);

select results_eq(
  $$select w.id, e.id, s.id, p.workout_id
    from public.workouts w
    full join public.workout_exercises e on e.workout_id = w.id
    full join public.workout_exercise_sets s on s.workout_exercise_id = e.id
    full join public.workout_progress p on p.workout_id = w.id$$,
  $$values ('13480000-0000-4000-8000-000000000039'::uuid, '13480000-0000-4000-8000-000000000049'::uuid,
    '13480000-0000-4000-8000-000000000059'::uuid, '13480000-0000-4000-8000-000000000039'::uuid)$$,
  'every view shows another User theirs only'
);
select throws_ok(
  $$insert into public.workouts (user_id, started_at, finished_at) values
    ('user_workoutOwner', now(), now())$$,
  '42501', null,
  'another User can''t write a Workout as the owner'
);
select throws_ok(
  $$insert into public.workout_exercises (workout_id, exercise_slug, "order") values
    ('13480000-0000-4000-8000-000000000031', 'squat', 2)$$,
  '42501', null,
  'another User can''t add an Exercise to the owner''s Workout'
);
select throws_ok(
  $$insert into public.workout_exercise_sets (workout_exercise_id, "order") values
    ('13480000-0000-4000-8000-000000000041', 2)$$,
  '42501', null,
  'another User can''t add a set to the owner''s Exercise'
);
select is_empty(
  $$update public.workouts set finished_at = now()
    where id = '13480000-0000-4000-8000-000000000031' returning id$$,
  'another User updates none of the owner''s Workouts'
);
select is_empty(
  $$update public.workout_exercises set exercise_slug = 'squat'
    where id = '13480000-0000-4000-8000-000000000041' returning id$$,
  'another User updates none of the owner''s Exercises'
);
select is_empty(
  $$update public.workout_exercise_sets set reps_completed = 99
    where id = '13480000-0000-4000-8000-000000000051' returning id$$,
  'another User updates none of the owner''s sets'
);
select is_empty(
  $$delete from public.workout_exercise_sets
    where id = '13480000-0000-4000-8000-000000000051' returning id$$,
  'another User deletes none of the owner''s sets'
);
select is_empty(
  $$delete from public.workout_exercises
    where id = '13480000-0000-4000-8000-000000000041' returning id$$,
  'another User deletes none of the owner''s Exercises'
);
select is_empty(
  $$delete from public.workouts
    where id = '13480000-0000-4000-8000-000000000031' returning id$$,
  'another User deletes none of the owner''s Workouts'
);

-- ------------------------------------------------------------
-- Deleting through the views, as the owner
-- ------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"user_workoutOwner","role":"authenticated"}', true);

with deleted as (
  delete from public.workout_exercise_sets
  where id = '13480000-0000-4000-8000-000000000051' returning reps_completed
)
select is((select array_agg(reps_completed) from deleted), array[8],
  'the owner deletes their set through workout_exercise_sets');
select is((select completed_set_count from public.workout_progress), 0::bigint,
  'and workout_progress no longer counts it');
with deleted as (delete from public.workouts returning id)
select is((select count(*) from deleted), 1::bigint,
  'the owner deletes their Workout through workouts');

reset role;
select results_eq(
  $$select workout_id from public.workout_progress
    where user_id in ('user_workoutOwner', 'user_workoutOther')$$,
  $$values ('13480000-0000-4000-8000-000000000039'::uuid)$$,
  'the delete reached the tables, its Progress count included, and left the other User''s'
);
select results_eq(
  $$select workout_exercise_id, workout_id, completed_set_count
    from private.workout_exercise_progress
    where workout_id in ('13480000-0000-4000-8000-000000000031', '13480000-0000-4000-8000-000000000039')$$,
  $$values ('13480000-0000-4000-8000-000000000049'::uuid,
    '13480000-0000-4000-8000-000000000039'::uuid, 1::bigint)$$,
  'private.workout_exercise_progress shows the per-Exercise counts to their owner'
);

select * from finish();
rollback;
