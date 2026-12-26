-- Personal records (ADR 0015): the Workout a record belongs to, workout_id
-- alone since 20261226210000_workouts_contract.sql (ADR 0036), and who may read
-- and write one. A non-backend login (like Data API authenticator) can read own
-- awards, but only the fitme login through asUser can write retained evidence.
-- Run with `pnpm db test:db` (supabase test db).
begin;
select plan(17);

-- ------------------------------------------------------------
-- The table's shape
-- ------------------------------------------------------------
select columns_are('public', 'personal_records',
  array['id', 'user_id', 'workout_id', 'exercise_slug', 'kind', 'weight', 'reps', 'created_at'],
  'personal_records has its columns, workout_id the only one naming a Workout');
select col_type_is('public', 'personal_records', 'workout_id', 'uuid', 'workout_id is a uuid');
select col_not_null('public', 'personal_records', 'workout_id', 'workout_id is required');
select col_hasnt_default('public', 'personal_records', 'workout_id', 'workout_id has no default');
select is(
  (select array_agg(conname::text order by conname) from pg_constraint
   where conrelid = 'public.personal_records'::regclass),
  array['personal_records_kind_check', 'personal_records_pkey', 'personal_records_reps_check',
    'personal_records_weight_check', 'personal_records_workout_exercise_key',
    'personal_records_workout_id_fkey'],
  'personal_records has its constraints and no other'
);
select col_is_unique('public', 'personal_records', array['workout_id', 'exercise_slug'],
  'a Workout has one record per Exercise');
select is(
  (select array_agg(format('%s %s %s', confrelid::regclass, confdeltype, confupdtype))
   from pg_constraint
   where conrelid = 'public.personal_records'::regclass and contype = 'f'),
  array['workouts c a'],
  'workout_id references the Workout, ON DELETE CASCADE'
);
select is(
  (select array_agg(tgname::text order by tgname) from pg_trigger
   where tgrelid = 'public.personal_records'::regclass and not tgisinternal),
  array['reject_retired_user_id'],
  'the one trigger refuses a retired User id'
);
select is(
  (select array_agg(policyname::text order by policyname) from pg_policies
   where schemaname = 'public' and tablename = 'personal_records'
     and with_check ~ 'w\.id = personal_records\.workout_id\M'),
  array['personal_records_backend_insert', 'personal_records_backend_update'],
  'the write policies check the Workout through workout_id'
);

-- Postgres evaluates every permissive policy of a command, so one each
-- (Supabase's multiple_permissive_policies advisor, FIT-778)
select results_eq(
  $$select c.command::text, count(p.policyname)
    from unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE']) as c(command)
    left join pg_policies p
      on p.schemaname = 'public' and p.tablename = 'personal_records'
      and p.permissive = 'PERMISSIVE' and p.cmd in (c.command, 'ALL')
    group by c.command
    order by c.command$$,
  $$values ('DELETE', 1::bigint), ('INSERT', 1::bigint), ('SELECT', 1::bigint), ('UPDATE', 1::bigint)$$,
  'each command runs one permissive policy'
);

insert into public.workouts (id, user_id, started_at, finished_at)
values ('11111111-4650-4000-8000-000000000001', 'user_prPolicy', now(), now());
insert into public.personal_records (user_id, workout_id, exercise_slug, kind, weight, reps)
values ('user_prPolicy', '11111111-4650-4000-8000-000000000001', 'pull-up', 'reps', 0, 12);

select set_config('request.jwt.claims', '{"sub":"user_prPolicy","role":"authenticated"}', true);
set local role authenticated;

select is((select count(*) from public.personal_records), 1::bigint, 'Data API User reads own awards');
select throws_ok(
  $$insert into public.personal_records (user_id, workout_id, exercise_slug, kind, weight, reps)
    values ('user_prPolicy', '11111111-4650-4000-8000-000000000001', 'squat', 'weight', 999, 1)$$,
  '42501', null, 'Data API User cannot forge an award'
);
with changed as (update public.personal_records set reps = 999 returning id)
select is((select count(*) from changed), 0::bigint, 'Data API User cannot edit an award');
with removed as (delete from public.personal_records returning id)
select is((select count(*) from removed), 0::bigint, 'Data API User cannot remove an award');

reset role;
select set_config('request.jwt.claims', '{"sub":"user_otherPrPolicy","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*) from public.personal_records), 0::bigint, 'other Users cannot read awards');
reset role;

-- ------------------------------------------------------------
-- A record goes with its Workout
-- ------------------------------------------------------------
insert into public.workouts (id, user_id, started_at, finished_at)
values ('11111111-4650-4000-8000-000000000002', 'user_prPolicy', now(), now());
insert into public.personal_records (user_id, workout_id, exercise_slug, kind, weight, reps)
values ('user_prPolicy', '11111111-4650-4000-8000-000000000002', 'pull-up', 'reps', 0, 14);
with repeated as (
  insert into public.personal_records (user_id, workout_id, exercise_slug, kind, weight, reps)
  values ('user_prPolicy', '11111111-4650-4000-8000-000000000002', 'pull-up', 'reps', 0, 15)
  on conflict do nothing returning id
)
select is((select count(*) from repeated), 0::bigint, 'a repeated award writes nothing');
delete from public.workouts where id = '11111111-4650-4000-8000-000000000001';
select results_eq(
  $$select workout_id, reps from public.personal_records where user_id = 'user_prPolicy'$$,
  $$values ('11111111-4650-4000-8000-000000000002'::uuid, 14)$$,
  'deleting a Workout deletes its records and no other'
);

select * from finish();
rollback;
