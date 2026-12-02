import type { RoutineRef } from "@fitme/services/workout-sessions";

/**
 * The Routine a Workout Session was started from, read by the services'
 * Routine name (ADR 0029): `null` once it's gone. The services always answer
 * it beside the old `workout`, as a twin no spread sees; it's typed optional
 * only until their contract, so a copy that lost the twin falls back to the
 * old name, the same Routine.
 */
const routineOf = (session: {
  routine?: RoutineRef | null;
  workout: RoutineRef | null;
}): RoutineRef | null => session.routine ?? session.workout;

/**
 * A Workout Session as Arnold's session reads answer it, with `exercises`
 * (named, with their notes) in place of its own: the Routine it was started
 * from under `routine`, never under the old `workout` (ADR 0029).
 */
export const shownSession = <
  S extends { routine?: RoutineRef | null; workout: RoutineRef | null },
  E,
>(
  session: S,
  exercises: E
) => {
  const { workout: _oldName, ...fields } = session;

  return { ...fields, exercises, routine: routineOf(session) };
};
