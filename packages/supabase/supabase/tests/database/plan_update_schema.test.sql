-- What the Plan Update service (packages/services/src/plan-update.ts) reads
-- and writes, from 20261021120000_workout_session_plan_changes.sql: the
-- applied stamp and the indexes its lookups go through.
-- Run with `pnpm db test:db` (supabase test db).
begin;

select plan(4);

select has_column('public', 'workouts', 'plan_changes_applied_at',
  'workouts has plan_changes_applied_at');
select has_index('public', 'routine_exercises', 'routine_exercises_routine_id_idx', array['routine_id'],
  'routine_exercises is indexed by routine_id');
select has_index('public', 'routine_exercise_sets', 'routine_exercise_sets_routine_exercise_id_idx', array['routine_exercise_id'],
  'routine_exercise_sets is indexed by routine_exercise_id');
select has_index('public', 'workout_exercise_sets', 'workout_exercise_sets_workout_exercise_id_idx', array['workout_exercise_id'],
  'workout_exercise_sets is indexed by workout_exercise_id');

select * from finish();

rollback;
