import type { RoutineRef } from "@fitme/services/workout-sessions";

import { routineName, withoutOldName } from "./routine-names";

/**
 * A Workout Session as Arnold's session reads answer it, with `exercises`
 * (named, with their notes) in place of its own: the Routine it was started
 * from under `routine`, read by the services' Routine name and `null` once
 * gone, never under the old `workout` (ADR 0029).
 */
export const shownSession = <S extends { routine?: RoutineRef | null }, E>(
  session: S,
  exercises: E
) => ({
  ...withoutOldName(session, "workout"),
  exercises,
  routine: routineName(session.routine, "routine"),
});
