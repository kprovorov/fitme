/**
 * The Routine names (ADR 0029). The services answer each Routine-named key
 * (`routines`, `routine`, `routineName`): until their contract as a twin of the
 * old Workout key, a property no spread or `JSON.stringify` sees
 * (`@fitme/services/routine-names`), and after it as an ordinary property, the
 * old key gone. The tools read the new name by its name and answer it alone,
 * whichever the services answer.
 */

/** A Routine name the services always answer: missing is a bug, never a value. */
export const routineTwin = <T>(value: T | undefined, name: string): T => {
  if (value === undefined) {
    throw new Error(`The services answered no \`${name}\``);
  }

  return value;
};

/**
 * The old key each Routine name supersedes, which the services answer beside
 * its hidden twin until their contract (ADR 0029), never shown. Once the
 * contract makes the Routine name an ordinary property, nothing is left out
 * and this map can go.
 */
const SUPERSEDED = { routine: "workout", routines: "workouts" } as const;

type RoutineName = keyof typeof SUPERSEDED;

/**
 * A copy of `answer` without the key its Routine name `name` supersedes, left
 * out only while the services answer `name` as a hidden twin: an answer whose
 * Routine name is an ordinary property is copied whole.
 */
const withoutSuperseded = <T extends object>(answer: T, name: RoutineName) => {
  const twinned =
    Object.getOwnPropertyDescriptor(answer, name)?.enumerable === false;

  const superseded: string = SUPERSEDED[name];

  return Object.fromEntries(
    Object.entries(answer).filter(([key]) => !twinned || key !== superseded)
  );
};

/** A Plan (in full or a summary) with its Routines under `routines` only. */
export const routinesOnly = <P extends { routines?: unknown }>(
  plan: P
): Omit<P, "routines" | (typeof SUPERSEDED)["routines"]> & {
  routines: Exclude<P["routines"], undefined>;
} => ({
  // SAFETY: the copy holds every key of `plan` but the two left out of the type
  ...(withoutSuperseded(plan, "routines") as Omit<
    P,
    "routines" | (typeof SUPERSEDED)["routines"]
  >),
  // SAFETY: routineTwin rules out `undefined`, the only value Exclude removes
  routines: routineTwin(plan.routines, "routines") as Exclude<
    P["routines"],
    undefined
  >,
});

/**
 * A Workout Session (in full, a summary, or an Exercise history entry) naming
 * the Routine it was started from under `routine` only, `null` once gone.
 */
export const routineOnly = <S extends { routine?: unknown }>(
  session: S
): Omit<S, "routine" | (typeof SUPERSEDED)["routine"]> & {
  routine: Exclude<S["routine"], undefined>;
} => ({
  // SAFETY: the copy holds every key of `session` but the two left out of the type
  ...(withoutSuperseded(session, "routine") as Omit<
    S,
    "routine" | (typeof SUPERSEDED)["routine"]
  >),
  // SAFETY: routineTwin rules out `undefined`, the only value Exclude removes
  routine: routineTwin(session.routine, "routine") as Exclude<
    S["routine"],
    undefined
  >,
});
