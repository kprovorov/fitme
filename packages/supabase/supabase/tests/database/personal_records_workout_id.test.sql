-- personal_records.workout_id (20261224150000_workouts_expand.sql, ADR 0036):
-- the Workout a Personal record belongs to, beside its old name
-- workout_session_id until the contract step, the two always equal whichever
-- one a write sets. Since 20261224200000_workouts_swap.sql workout_id is the
-- required one, and the one the write policies check.
-- Who may write a record is personal_records.test.sql's. Writes here run as
-- postgres, since the write policies ask for the fitme login.
-- Run with `pnpm db test:db` (supabase test db).
begin;

select plan(28);

-- ------------------------------------------------------------
-- The column's shape
-- ------------------------------------------------------------
select col_type_is('public', 'personal_records', 'workout_id', 'uuid', 'workout_id is a uuid');
select col_not_null('public', 'personal_records', 'workout_id', 'workout_id is NOT NULL');
select col_is_null('public', 'personal_records', 'workout_session_id',
  'workout_session_id is not required any more: the trigger fills it in');
select col_hasnt_default('public', 'personal_records', 'workout_id', 'workout_id has no default');
select col_is_unique('public', 'personal_records', array['workout_id', 'exercise_slug'],
  'a Workout has one record per Exercise under the new name too');
select is(
  (select array_agg(format('%s %s %s %s', conname, confrelid::regclass, confdeltype, confupdtype)
     order by conname)
   from pg_constraint
   where conrelid = 'public.personal_records'::regclass and contype = 'f'),
  array['personal_records_workout_id_fkey workouts c a',
    'personal_records_workout_session_id_fkey workouts c a'],
  'workout_id references the Workout with workout_session_id''s rule: ON DELETE CASCADE'
);
-- Validated, so the migration checked every record that already existed
select ok(
  (select convalidated from pg_constraint
   where conrelid = 'public.personal_records'::regclass
     and conname = 'personal_records_workout_id_matches'),
  'every existing record has both columns, equal'
);

-- ------------------------------------------------------------
-- Fixtures: two finished Workouts of one User
-- ------------------------------------------------------------
insert into public.workouts (id, user_id, started_at, finished_at) values
  ('13481000-0000-4000-8000-000000000001', 'user_recordTwin', now(), now()),
  ('13481000-0000-4000-8000-000000000002', 'user_recordTwin', now(), now());

create function pg_temp.ids_of(slug text) returns uuid[] language sql as
  $$select array[workout_session_id, workout_id] from public.personal_records
    where user_id = 'user_recordTwin' and exercise_slug = slug$$;

-- ------------------------------------------------------------
-- Inserts
-- ------------------------------------------------------------
insert into public.personal_records (user_id, workout_session_id, exercise_slug, kind, weight, reps)
values ('user_recordTwin', '13481000-0000-4000-8000-000000000001', 'old-name', 'weight', 80, 5);
select is(pg_temp.ids_of('old-name'),
  array['13481000-0000-4000-8000-000000000001', '13481000-0000-4000-8000-000000000001']::uuid[],
  'an insert setting workout_session_id fills workout_id');

insert into public.personal_records (user_id, workout_id, exercise_slug, kind, weight, reps)
values ('user_recordTwin', '13481000-0000-4000-8000-000000000001', 'new-name', 'weight', 80, 5);
select is(pg_temp.ids_of('new-name'),
  array['13481000-0000-4000-8000-000000000001', '13481000-0000-4000-8000-000000000001']::uuid[],
  'an insert setting workout_id fills workout_session_id');

select lives_ok(
  $$insert into public.personal_records
      (user_id, workout_session_id, workout_id, exercise_slug, kind, weight, reps)
    values ('user_recordTwin', '13481000-0000-4000-8000-000000000001',
      '13481000-0000-4000-8000-000000000001', 'both-names', 'reps', 0, 12)$$,
  'an insert setting both to the same Workout is taken'
);
select throws_ok(
  $$insert into public.personal_records
      (user_id, workout_session_id, workout_id, exercise_slug, kind, weight, reps)
    values ('user_recordTwin', '13481000-0000-4000-8000-000000000001',
      '13481000-0000-4000-8000-000000000002', 'mismatch', 'reps', 0, 12)$$,
  '23514', 'workout_session_id and workout_id must be equal',
  'an insert setting them to different Workouts is refused'
);
select throws_ok(
  $$insert into public.personal_records (user_id, exercise_slug, kind, weight, reps)
    values ('user_recordTwin', 'neither', 'reps', 0, 12)$$,
  '23502', null,
  'an insert setting neither is refused'
);

-- ------------------------------------------------------------
-- A repeated award writes nothing, under either name
-- ------------------------------------------------------------
with repeated as (
  insert into public.personal_records (user_id, workout_id, exercise_slug, kind, weight, reps)
  values ('user_recordTwin', '13481000-0000-4000-8000-000000000001', 'old-name', 'weight', 85, 5)
  on conflict do nothing returning id
)
select is((select count(*) from repeated), 0::bigint,
  'a record written under the old name isn''t repeated under the new one');
with repeated as (
  insert into public.personal_records (user_id, workout_session_id, exercise_slug, kind, weight, reps)
  values ('user_recordTwin', '13481000-0000-4000-8000-000000000001', 'new-name', 'weight', 85, 5)
  on conflict do nothing returning id
)
select is((select count(*) from repeated), 0::bigint,
  'nor the other way round');
with repeated as (
  insert into public.personal_records (user_id, workout_id, exercise_slug, kind, weight, reps)
  values ('user_recordTwin', '13481000-0000-4000-8000-000000000001', 'old-name', 'weight', 85, 5)
  on conflict (workout_id, exercise_slug) do nothing returning id
)
select is((select count(*) from repeated), 0::bigint,
  'ON CONFLICT can name the new constraint');

-- ------------------------------------------------------------
-- Updates
-- ------------------------------------------------------------
update public.personal_records set workout_session_id = '13481000-0000-4000-8000-000000000002'
where user_id = 'user_recordTwin' and exercise_slug = 'old-name';
select is(pg_temp.ids_of('old-name'),
  array['13481000-0000-4000-8000-000000000002', '13481000-0000-4000-8000-000000000002']::uuid[],
  'an update of workout_session_id carries workout_id with it');

update public.personal_records set workout_id = '13481000-0000-4000-8000-000000000002'
where user_id = 'user_recordTwin' and exercise_slug = 'new-name';
select is(pg_temp.ids_of('new-name'),
  array['13481000-0000-4000-8000-000000000002', '13481000-0000-4000-8000-000000000002']::uuid[],
  'an update of workout_id carries workout_session_id with it');

update public.personal_records set weight = 90
where user_id = 'user_recordTwin' and exercise_slug = 'new-name';
select is(pg_temp.ids_of('new-name'),
  array['13481000-0000-4000-8000-000000000002', '13481000-0000-4000-8000-000000000002']::uuid[],
  'an update of another column leaves both as they were');

select throws_ok(
  $$update public.personal_records
    set workout_session_id = '13481000-0000-4000-8000-000000000001',
        workout_id = gen_random_uuid()
    where user_id = 'user_recordTwin' and exercise_slug = 'new-name'$$,
  '23514', 'workout_session_id and workout_id must be equal',
  'an update setting them to different Workouts is refused'
);
select throws_ok(
  $$update public.personal_records set workout_id = null
    where user_id = 'user_recordTwin' and exercise_slug = 'new-name'$$,
  '23502', null,
  'a record can''t lose its Workout through workout_id'
);

-- The constraint holds even with the trigger out of the way
alter table public.personal_records disable trigger sync_personal_record_workout_id;
select throws_ok(
  $$update public.personal_records set workout_id = '13481000-0000-4000-8000-000000000001'
    where user_id = 'user_recordTwin' and exercise_slug = 'new-name'$$,
  '23514', null,
  'a mismatch can''t be stored without the trigger'
);
select throws_ok(
  $$insert into public.personal_records (user_id, workout_id, exercise_slug, kind, weight, reps)
    values ('user_recordTwin', '13481000-0000-4000-8000-000000000001', 'half', 'reps', 0, 12)$$,
  '23514', null,
  'nor a record with only one of them'
);
alter table public.personal_records enable trigger sync_personal_record_workout_id;

-- ------------------------------------------------------------
-- Deleting the Workout, and the trigger's function
-- ------------------------------------------------------------
delete from public.workouts where id = '13481000-0000-4000-8000-000000000002';
select results_eq(
  $$select exercise_slug from public.personal_records where user_id = 'user_recordTwin'$$,
  $$values ('both-names')$$,
  'deleting a Workout deletes its records and no other'
);
select is(
  (select array_agg(a.attname::text order by a.attname)
   from pg_trigger t
   join pg_attribute a on a.attrelid = t.tgrelid and a.attnum = any(t.tgattr)
   where t.tgname = 'sync_personal_record_workout_id'
     and t.tgrelid = 'public.personal_records'::regclass),
  array['workout_id', 'workout_session_id'],
  'the trigger fires on writes to either column'
);
select ok(
  (select not prosecdef and proconfig @> array['search_path=""'] from pg_proc
   where oid = 'private.sync_personal_record_workout_id()'::regprocedure),
  'its function runs as the caller, with an empty search path'
);
select is_empty(
  $$
    select r.role
    from unnest(array['public', 'anon', 'authenticated', 'service_role']) as r(role)
    where has_function_privilege(r.role, 'private.sync_personal_record_workout_id()', 'EXECUTE')
  $$,
  'no role may call it'
);
select policies_are('public', 'personal_records',
  array['personal_records_select', 'personal_records_backend_insert',
    'personal_records_backend_update', 'personal_records_backend_delete'],
  'the policies are the ones the table had'
);
select is(
  (select array_agg(policyname::text order by policyname) from pg_policies
   where schemaname = 'public' and tablename = 'personal_records'
     and with_check ~ 'w\.id = personal_records\.workout_id\M'),
  array['personal_records_backend_insert', 'personal_records_backend_update'],
  'the write policies check the Workout through workout_id'
);

select * from finish();
rollback;
