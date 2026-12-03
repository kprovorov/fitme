/**
 * The Routine names (ADR 0029). Until the services' contract, they answer
 * each Routine-named key (`routines`, `routine`, `routineName`) beside the old
 * Workout one it twins, as a property no spread or `JSON.stringify` sees
 * (`@fitme/services/routine-names`). The tools read the new name by its name
 * and answer it alone, never the old one.
 */

/** A twin the services always answer: missing is a bug, never a value. */
export const routineTwin = <T>(value: T | undefined, name: string): T => {
  if (value === undefined) {
    throw new Error(`The services answered no \`${name}\``);
  }

  return value;
};

interface WithRoutinesTwin {
  routines?: unknown;
  workouts: unknown;
}

/** A Plan (in full or a summary) with its Routines under `routines` only. */
export const routinesOnly = <P extends WithRoutinesTwin>({
  routines,
  workouts: _workouts,
  ...plan
}: P): Omit<P, "routines" | "workouts"> & {
  routines: Exclude<P["routines"], undefined>;
} => ({
  ...plan,
  // SAFETY: routineTwin rules out `undefined`, the only value Exclude removes
  routines: routineTwin(routines, "routines") as Exclude<
    P["routines"],
    undefined
  >,
});

interface WithRoutineTwin {
  routine?: unknown;
  workout: unknown;
}

/**
 * A Workout Session (in full, a summary, or an Exercise history entry) naming
 * the Routine it was started from under `routine` only, `null` once gone.
 */
export const routineOnly = <S extends WithRoutineTwin>({
  routine,
  workout: _workout,
  ...session
}: S): Omit<S, "routine" | "workout"> & {
  routine: Exclude<S["routine"], undefined>;
} => ({
  ...session,
  // SAFETY: routineTwin rules out `undefined`, the only value Exclude removes
  routine: routineTwin(routine, "routine") as Exclude<S["routine"], undefined>,
});
