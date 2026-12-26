-- Workouts (ADR 0036): the tables workouts, workout_exercises,
-- workout_exercise_sets and workout_progress, and
-- private.workout_exercise_progress, with their columns, indexes, constraints,
-- policies, triggers and functions, from the swap step
-- (20261224200000_workouts_swap.sql); and, from the contract step
-- (20261226210000_workouts_contract.sql), nothing left under the old names.
-- RLS on them has workouts_rls.test.sql, the Progress counts
-- workout_progress.test.sql.
-- Run with `pnpm db test:db` (supabase test db).
begin;

select plan(17);

-- ------------------------------------------------------------
-- The tables
-- ------------------------------------------------------------
select has_table('public', 'workouts', 'workouts is a table');
select has_table('public', 'workout_exercises', 'workout_exercises is a table');
select has_table('public', 'workout_exercise_sets', 'workout_exercise_sets is a table');
select has_table('public', 'workout_progress', 'workout_progress is a table');
select has_table('private', 'workout_exercise_progress', 'private.workout_exercise_progress is a table');

select columns_are('public', 'workouts',
  array['id', 'user_id', 'plan_id', 'routine_id', 'started_at', 'finished_at',
    'plan_changes_applied_at', 'created_at', 'updated_at'],
  'workouts has its columns');
select columns_are('public', 'workout_exercises',
  array['id', 'workout_id', 'exercise_slug', 'order', 'created_at', 'updated_at'],
  'workout_exercises has its columns, workout_id among them');
select columns_are('public', 'workout_exercise_sets',
  array['id', 'workout_exercise_id', 'order', 'reps_recommended', 'weight_recommended',
    'rest_recommended', 'reps_completed', 'weight_completed', 'logged_at', 'note',
    'created_at', 'updated_at'],
  'workout_exercise_sets has its columns, workout_exercise_id among them');
select columns_are('public', 'workout_progress',
  array['workout_id', 'user_id', 'started_at', 'finished_at', 'completed_set_count'],
  'workout_progress has its columns, workout_id among them');
select columns_are('private', 'workout_exercise_progress',
  array['workout_exercise_id', 'workout_id', 'completed_set_count'],
  'private.workout_exercise_progress has its columns, both ids among them');

create temporary table workout_tables (oid regclass) on commit drop;
insert into workout_tables values
  ('public.workouts'),
  ('public.workout_exercises'),
  ('public.workout_exercise_sets'),
  ('public.workout_progress'),
  ('private.workout_exercise_progress');

select is(
  (select array_agg(conname::text order by conname)
   from pg_constraint where conrelid in (select oid from workout_tables)),
  array[
    'workout_exercise_progress_completed_set_count_check',
    'workout_exercise_progress_pkey',
    'workout_exercise_progress_workout_exercise_id_fkey',
    'workout_exercise_progress_workout_id_fkey',
    'workout_exercise_sets_note_check',
    'workout_exercise_sets_order_positive',
    'workout_exercise_sets_pkey',
    'workout_exercise_sets_workout_exercise_id_fkey',
    'workout_exercises_order_positive',
    'workout_exercises_pkey',
    'workout_exercises_workout_id_fkey',
    'workout_progress_completed_set_count_check',
    'workout_progress_pkey',
    'workout_progress_workout_id_fkey',
    'workouts_pkey',
    'workouts_plan_id_fkey',
    'workouts_routine_id_fkey'
  ],
  'every constraint has its table''s name'
);
select is(
  (select array_agg(i.indexrelid::regclass::text order by i.indexrelid::regclass::text)
   from pg_index i where i.indrelid in (select oid from workout_tables)),
  array[
    'private.workout_exercise_progress_pkey',
    'private.workout_exercise_progress_workout_id_idx',
    'workout_exercise_sets_pkey',
    'workout_exercise_sets_workout_exercise_id_idx',
    'workout_exercises_pkey',
    'workout_exercises_workout_id_idx',
    'workout_progress_pkey',
    'workout_progress_qualifying_idx',
    'workouts_one_open_per_user_idx',
    'workouts_pkey',
    'workouts_plan_id_idx',
    'workouts_routine_id_idx',
    'workouts_user_id_idx',
    'workouts_user_id_started_at_idx'
  ],
  'every index has its table''s name'
);
select is(
  (select array_agg(polname::text order by polname)
   from pg_policy where polrelid in (select oid from workout_tables)),
  array['workout_exercise_sets_all', 'workout_exercises_all', 'workout_progress_select', 'workouts_all'],
  'every policy has its table''s name'
);
select is(
  (select array_agg(format('%s %s', tgname, tgfoid::regproc) order by tgname)
   from pg_trigger where tgrelid in (select oid from workout_tables) and not tgisinternal),
  array[
    'count_workout_logged_sets private.count_workout_logged_sets',
    'count_workout_progress private.count_workout_progress',
    'reject_retired_user_id private.reject_retired_user_id',
    'sync_workout_exercise_progress private.sync_workout_exercise_progress',
    'sync_workout_progress private.sync_workout_progress'
  ],
  'every trigger has its table''s name, as has its function'
);
select is(
  (select array_agg(c.relname::text order by c.relname)
   from pg_class c join workout_tables w on w.oid = c.oid where c.relrowsecurity),
  array['workout_exercise_sets', 'workout_exercises', 'workout_progress', 'workouts'],
  'RLS stays enabled on every Workout table in public'
);

-- ------------------------------------------------------------
-- Nothing left under the old names
-- ------------------------------------------------------------
-- The names of everything in public and private, their columns (an index's own
-- copies too, which a table's RENAME COLUMN leaves alone), and what
-- constraints, indexes, policies, triggers, views and function bodies refer
-- to. arnold_sessions keeps its name, since it records eve's session ids, and
-- session_user is Postgres's own.
select is_empty(
  $$
    select kind, name from (
      select 'relation' as kind, c.relname::text as name, null as definition
      from pg_class c
      where c.relnamespace in ('public'::regnamespace, 'private'::regnamespace)
      union all
      select 'view', c.relname::text, pg_get_viewdef(c.oid)
      from pg_class c
      where c.relnamespace in ('public'::regnamespace, 'private'::regnamespace)
        and c.relkind in ('v', 'm')
      union all
      select 'index', c.relname::text, pg_get_indexdef(c.oid)
      from pg_class c
      where c.relnamespace in ('public'::regnamespace, 'private'::regnamespace)
        and c.relkind = 'i'
      union all
      select 'column', c.relname || '.' || a.attname, pg_get_expr(d.adbin, d.adrelid)
      from pg_attribute a join pg_class c on c.oid = a.attrelid
      left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
      where c.relnamespace in ('public'::regnamespace, 'private'::regnamespace)
        and not a.attisdropped
      union all
      select 'constraint', conname::text, pg_get_constraintdef(oid)
      from pg_constraint
      where connamespace in ('public'::regnamespace, 'private'::regnamespace)
      union all
      select 'policy', tablename || '.' || policyname, concat(qual, ' ', with_check)
      from pg_policies
      where schemaname in ('public', 'private')
      union all
      select 'trigger', t.tgname::text, pg_get_triggerdef(t.oid)
      from pg_trigger t join pg_class c on c.oid = t.tgrelid
      where c.relnamespace in ('public'::regnamespace, 'private'::regnamespace)
        and not t.tgisinternal
      union all
      select 'function', p.proname::text, concat(pg_get_function_arguments(p.oid), ' ', p.prosrc)
      from pg_proc p
      where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace)
      union all
      select 'type', t.typname::text, null
      from pg_type t
      where t.typnamespace in ('public'::regnamespace, 'private'::regnamespace)
    ) as named
    where name !~ '^_?arnold_sessions'
      and regexp_replace(concat(name, ' ', definition), '\marnold_sessions\M|\msession_user\M', '', 'gi')
        ~* 'session'
  $$,
  'nothing in public or private carries the old name'
);

-- workout_progress.test.sql checks how the trigger functions run
select is_empty(
  $$
    select p.proname, r.role
    from pg_proc p cross join unnest(array['public', 'anon', 'authenticated', 'service_role']) as r(role)
    where p.oid in ('private.sync_workout_progress()'::regprocedure,
        'private.sync_workout_exercise_progress()'::regprocedure,
        'private.count_workout_logged_sets()'::regprocedure,
        'private.count_workout_progress()'::regprocedure,
        'private.close_extra_open_workouts()'::regprocedure)
      and has_function_privilege(r.role, p.oid, 'EXECUTE')
  $$,
  'no role may call a Workout function'
);

select * from finish();
rollback;
