import type { RoutineRef } from "@fitme/services/workout-sessions";

/**
 * The Routine a Workout Session was started from, read by the services'
 * Routine name (ADR 0029): `null` once it's gone. The services always answer
 * it beside the old `workout`, as a twin no spread sees; it's typed optional
 * only until their contract.
 */
const routineOf = (session: {
  routine?: RoutineRef | null;
}): RoutineRef | null => {
  if (session.routine === undefined) {
    throw new Error(
      "The services answered a Workout Session without its routine"
    );
  }

  return session.routine;
};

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
