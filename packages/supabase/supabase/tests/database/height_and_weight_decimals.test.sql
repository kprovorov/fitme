-- Heights and weights keep 6 decimals
-- (20261230120000_six_decimal_heights_and_weights.sql, FIT-1442), so switching
-- the measurement system and back gives the User the values they had.
-- Run with `pnpm db test:db` (supabase test db).
begin;

select plan(6);

select col_type_is('public', 'profiles', 'height', 'numeric(12,6)', 'a Profile''s height keeps 6 decimals');
select col_type_is('public', 'profiles', 'weight', 'numeric(12,6)', 'a Profile''s weight keeps 6 decimals');
select col_type_is('public', 'routine_exercise_sets', 'weight_recommended', 'numeric(12,6)', 'a Plan set''s target weight keeps 6 decimals');
select col_type_is('public', 'workout_exercise_sets', 'weight_recommended', 'numeric(14,6)', 'a Workout set''s target weight keeps 6 decimals');
select col_type_is('public', 'workout_exercise_sets', 'weight_completed', 'numeric(12,6)', 'a Workout set''s logged weight keeps 6 decimals');
select col_type_is('public', 'personal_records', 'weight', 'numeric(12,6)', 'a Personal record''s weight keeps 6 decimals');

select * from finish();
rollback;
