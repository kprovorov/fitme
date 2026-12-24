-- Table grants on public (FIT-95, 20261016120000_explicit_table_grants.sql):
-- the migrations grant them explicitly instead of relying on Supabase's
-- default privileges, which roles.sql drops on local stacks and CI. Without
-- grants, asUser and withService fail with "permission denied" before RLS runs.
-- Since the Data API is closed (FIT-551, ADR 0019,
-- 20261109120000_revoke_anon_table_grants.sql) anon holds nothing here, and
-- authenticated and service_role are the only roles with table access, because
-- asUser and withService run as those (ADR 0003). Widening any of this is a
-- production change, made in a migration and here together.
-- Run with `pnpm db test:db` (supabase test db).
begin;

select plan(13);

-- A new table grants what it needs in its own migration, then gets a line
-- here (and in the checks below if it doesn't take the app tables' grants).
select is(
  array(
    select c.relname::text
    from pg_catalog.pg_class c
    where c.relnamespace = 'public'::regnamespace
      and c.relkind in ('r', 'p', 'v', 'm')
    order by 1
  ),
  array[
    'arnold_sessions',
    'exercise_notes',
    'personal_record_initializations',
    'personal_records',
    'plans',
    'profiles',
    'routine_exercise_sets',
    'routine_exercises',
    'routines',
    'weekly_goal_changes',
    'workout_exercise_sets',
    'workout_exercises',
    'workout_progress',
    'workout_session_exercise_sets',
    'workout_session_exercises',
    'workout_session_progress',
    'workout_sessions',
    'workouts'
  ],
  'every table and view in public is covered by this test'
);

select is_empty(
  $$
    select r.role
    from unnest(array['anon', 'authenticated', 'service_role']) as r(role)
    where not has_schema_privilege(r.role, 'public', 'usage')
  $$,
  'anon, authenticated and service_role can use the public schema'
);

-- The Data API is closed, so anon reaches no table at all. It keeps USAGE
-- above and EXECUTE on current_user_id() (function_grants.test.sql), which the
-- policies call; neither lets it read a row without a table grant.
select is_empty(
  $$
    select c.relname, acl.privilege_type
    from pg_catalog.pg_class c
    cross join lateral aclexplode(c.relacl) acl
    where c.relnamespace = 'public'::regnamespace
      and c.relkind in ('r', 'p', 'v', 'm')
      and acl.grantee = 'anon'::regrole
  $$,
  'anon holds no grant on any table or view in public'
);

-- Tables with narrower grants are checked separately below. A view (a
-- rename's compatibility view, ADR 0029 and ADR 0036) carries its table's grants, so it's
-- checked here too.
select is_empty(
  $$
    select c.relname, r.role, p.privilege
    from pg_catalog.pg_class c
    cross join unnest(array['authenticated', 'service_role']) as r(role)
    cross join unnest(array[
      'select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger'
    ]) as p(privilege)
    where c.relnamespace = 'public'::regnamespace
      and c.relkind in ('r', 'p', 'v')
      and c.relname not in ('arnold_sessions', 'exercise_notes', 'personal_record_initializations', 'personal_records', 'weekly_goal_changes', 'workout_progress', 'workout_session_progress')
      and not has_table_privilege(r.role, c.oid, p.privilege)
  $$,
  'authenticated and service_role hold every privilege on the app tables and views'
);

-- arnold_sessions (20261014160000_coach_sessions.sql, renamed by
-- 20261024140000_arnold_sessions.sql): a User reads and records their own
-- sessions.
select is(
  array(
    select acl.privilege_type::text
    from pg_catalog.pg_class c
    cross join lateral aclexplode(c.relacl) acl
    where c.oid = 'public.arnold_sessions'::regclass
      and acl.grantee = 'authenticated'::regrole
    order by 1
  ),
  array['INSERT', 'SELECT'],
  'authenticated can only read and insert arnold_sessions'
);

select is_empty(
  $$
    select p.privilege
    from unnest(array[
      'select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger'
    ]) as p(privilege)
    where not has_table_privilege('service_role', 'public.arnold_sessions', p.privilege)
  $$,
  'service_role holds every privilege on arnold_sessions'
);

-- weekly_goal_changes (20261031120000_weekly_goal_changes.sql): an
-- append-only log a User reads and records their own goals in.
select is(
  array(
    select acl.privilege_type::text
    from pg_catalog.pg_class c
    cross join lateral aclexplode(c.relacl) acl
    where c.oid = 'public.weekly_goal_changes'::regclass
      and acl.grantee = 'authenticated'::regrole
    order by 1
  ),
  array['INSERT', 'SELECT'],
  'authenticated can only read and insert weekly_goal_changes'
);

select is_empty(
  $$
    select p.privilege
    from unnest(array[
      'select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger'
    ]) as p(privilege)
    where not has_table_privilege('service_role', 'public.weekly_goal_changes', p.privilege)
  $$,
  'service_role holds every privilege on weekly_goal_changes'
);

select is(
  array(select acl.privilege_type::text from pg_catalog.pg_class c
    cross join lateral aclexplode(c.relacl) acl
    where c.oid = 'public.personal_records'::regclass
      and acl.grantee = 'authenticated'::regrole order by 1),
  array['DELETE', 'INSERT', 'SELECT', 'UPDATE'],
  'authenticated has only row-level CRUD grants on personal_records'
);

select is(
  array(select acl.privilege_type::text from pg_catalog.pg_class c
    cross join lateral aclexplode(c.relacl) acl
    where c.oid = 'public.personal_record_initializations'::regclass
      and acl.grantee = 'authenticated'::regrole order by 1),
  array['INSERT', 'SELECT'],
  'authenticated can only read and insert initialization completion'
);

-- exercise_notes (20261126120000_notes.sql): a User reads, writes and clears
-- their own notes; service_role keeps every privilege (account deletion)
select is(
  array(select acl.privilege_type::text from pg_catalog.pg_class c
    cross join lateral aclexplode(c.relacl) acl
    where c.oid = 'public.exercise_notes'::regclass
      and acl.grantee = 'authenticated'::regrole order by 1),
  array['DELETE', 'INSERT', 'SELECT', 'UPDATE'],
  'authenticated has only row-level CRUD grants on exercise_notes'
);

select is_empty(
  $$
    select p.privilege
    from unnest(array[
      'select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger'
    ]) as p(privilege)
    where not has_table_privilege('service_role', 'public.exercise_notes', p.privilege)
  $$,
  'service_role holds every privilege on exercise_notes'
);

-- workout_progress (20261101100000_workout_session_progress.sql) and
-- workout_session_progress, the view under its old name (ADR 0036): the
-- triggers alone write the counts, so both roles only read them
select is_empty(
  $$
    select c.relname, r.role
    from pg_catalog.pg_class c
    cross join unnest(array['authenticated', 'service_role']) as r(role)
    where c.oid in ('public.workout_progress'::regclass, 'public.workout_session_progress'::regclass)
      and array(select acl.privilege_type::text from aclexplode(c.relacl) acl
        where acl.grantee = r.role::regrole order by 1) is distinct from array['SELECT']
  $$,
  'authenticated and service_role can only read the Progress counts'
);

select * from finish();
rollback;
