-- A Routine has no Cover (ADR 0030, FIT-1085): routines.cover goes. It held
-- the id of a Legacy Library photo (ADR 0014, 20261030120000_workout_covers.sql)
-- that no screen has shown since 2.11.0, and no code reads or writes it any
-- more: the Public API, MCP and Arnold stopped picking Covers, and the services
-- stopped reading the column (FIT-1084).
--
-- The column has no index, constraint, default or column grant of its own, so
-- nothing else changes: RLS, grants and indexes stay as they are.

-- DROP COLUMN only marks the column dropped in the catalog, without rewriting
-- the table, but it takes ACCESS EXCLUSIVE on routines for an instant. Fail
-- fast rather than queue behind a long transaction while holding it, which
-- would stall every Plan request behind it; a timed-out migration is simply
-- run again.
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.routines DROP COLUMN cover;
