import type { RoutineRef } from "@fitme/services/workout-sessions";

/**
 * The services' answers as they stand until the contract of ADR 0029: the
 * Routine-named key is a twin of the old one, readable by its name but not
 * enumerable, as `@fitme/services`' `routine-names.ts` puts it. A test builds
 * its fixture under the new name and hands a tool the services' shape, so a
 * tool answering the model has to pick the new name and drop the old one.
 */
const withTwin = <T extends object, K extends string, V>(
  target: T,
  name: K,
  value: V
): T & Record<K, V> => {
  Object.defineProperty(target, name, {
    configurable: true,
    enumerable: false,
    value,
    writable: true,
  });

  // SAFETY: `name` was just put on `target`
  return target as T & Record<K, V>;
};

/** A Plan as the services answer it: `workouts`, with its `routines` twin. */
export const planAnswer = <P extends { routines: unknown[] }>(plan: P) => {
  const { routines: _newName, ...fields } = plan;

  return withTwin<
    Omit<P, "routines"> & { workouts: P["routines"] },
    "routines",
    P["routines"]
  >({ ...fields, workouts: plan.routines }, "routines", plan.routines);
};

/** A Workout Session as the services answer it: `workout`, with its `routine` twin. */
export const sessionAnswer = <S extends { routine: RoutineRef | null }>(
  session: S
) => {
  const { routine: _newName, ...fields } = session;

  return withTwin<
    Omit<S, "routine"> & { workout: S["routine"] },
    "routine",
    S["routine"]
  >({ ...fields, workout: session.routine }, "routine", session.routine);
};

/**
 * A Plan fixture written under the old name, as the services answer it: its
 * `workouts`, with their `routines` twin.
 */
export const withRoutinesTwin = <P extends { workouts: unknown[] }>(plan: P) =>
  withTwin<P, "routines", P["workouts"]>(
    { ...plan },
    "routines",
    plan.workouts
  );

/** A saved Plan Proposal's counts by the Routine names. */
interface RoutineCounts {
  exercisesAdded: number;
  exercisesRemoved: number;
  routinesAdded: number;
  routinesChanged: number;
  routinesRemoved: number;
  setsAdded: number;
  setsChanged: number;
  setsRemoved: number;
}

/**
 * A saved Plan Proposal's counts as the services answer them: the Routine
 * counts under the old `workouts*` names, each with its `routines*` twin.
 */
export const changesAnswer = ({
  routinesAdded,
  routinesChanged,
  routinesRemoved,
  ...counts
}: RoutineCounts) =>
  withTwin(
    withTwin(
      withTwin(
        {
          ...counts,
          workoutsAdded: routinesAdded,
          workoutsChanged: routinesChanged,
          workoutsRemoved: routinesRemoved,
        },
        "routinesAdded",
        routinesAdded
      ),
      "routinesChanged",
      routinesChanged
    ),
    "routinesRemoved",
    routinesRemoved
  );
