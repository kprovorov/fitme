import { z } from "zod";

import type { FullPlan, PlanExercise, PlanSet } from "~/hooks/queries/plans";

/** The Plan details a proposal can change, as the Plan names them. */
export const PROPOSED_DETAILS = [
  "name",
  "description",
  "goal",
  "experience_level",
  "frequency",
  "place",
  "workout_duration",
  "note",
] as const;

export type ProposedDetail = (typeof PROPOSED_DETAILS)[number];

/**
 * What a proposal does to a row against the Plan it was read from: none when
 * it's as the Plan has it, or when there's no Plan to compare with.
 */
export type ProposalMark = "added" | "changed" | "removed" | null;

export interface ShownSet {
  /** A React key, unique among its Exercise's sets. */
  key: string;
  mark: ProposalMark;
  reps: number;
  rest: number;
  /** Whether the proposal changes the rest the Plan has for this set. */
  restChanged: boolean;
  weight: number;
}

export interface ShownExercise {
  exerciseSlug: string;
  key: string;
  mark: ProposalMark;
  sets: ShownSet[];
}

export interface ShownRoutine {
  description: string;
  exercises: ShownExercise[];
  key: string;
  mark: ProposalMark;
  name: string;
}

export interface ShownDetail {
  detail: Exclude<ProposedDetail, "name">;
  mark: ProposalMark;
  /** The value the card shows: the proposed one, or the old one it clears. */
  value: number | string;
}

/** A proposal as the card draws it, marked against the Plan. */
export interface ShownProposal {
  /** The changed details but the name, in `PROPOSED_DETAILS`' order. */
  details: ShownDetail[];
  /** The Plan's name after the change, `null` while it can't be known. */
  name: string | null;
  nameMark: ProposalMark;
  routines: ShownRoutine[];
  /** The names of the Plan's Routines the proposal leaves as they are. */
  unchangedRoutines: string[];
  /** Each Routine's Workout duration in minutes, `null` unset. */
  workoutDuration: number | null;
}

const ProposedSetSchema = z
  .object({
    id: z.string().min(1).optional(),
    reps_recommended: z.number(),
    rest_recommended: z.number(),
    weight_recommended: z.number().nullable(),
  })
  // A new Plan's set may have no weight; a change always sends one
  .transform(
    ({ id, reps_recommended, rest_recommended, weight_recommended }) => ({
      id,
      reps: reps_recommended,
      rest: rest_recommended,
      weight: weight_recommended ?? 0,
    })
  );

const ProposedExerciseSchema = z
  .object({
    exercise_slug: z.string(),
    id: z.string().min(1).optional(),
    sets: z.array(ProposedSetSchema),
  })
  .transform(({ exercise_slug, id, sets }) => ({
    exerciseSlug: exercise_slug,
    id,
    sets,
  }));

const ProposedRoutineSchema = z.object({
  description: z.string().catch(""),
  exercises: z.array(ProposedExerciseSchema),
  id: z.string().min(1).optional(),
  name: z.string(),
});

const DetailValue = z.union([z.string(), z.number(), z.null()]).optional();

/** A detail left out stays as it is; `null` clears an optional one. */
const ProposedDetailsSchema = z.object({
  description: DetailValue,
  experience_level: DetailValue,
  frequency: DetailValue,
  goal: DetailValue,
  name: DetailValue,
  note: DetailValue,
  place: DetailValue,
  workout_duration: DetailValue,
});

/**
 * A proposal's Routines under either name (ADR 0029): `routines` and
 * `removed_routine_ids`, or the old `workouts` and `removed_workout_ids`
 * Arnold sends until the contract and a saved Conversation can hold for
 * good. One name per field; both at once isn't a proposal Arnold makes.
 */
const RoutineNamesSchema = z.object({
  removed_routine_ids: z.array(z.string()).optional(),
  removed_workout_ids: z.array(z.string()).optional(),
  routines: z.array(ProposedRoutineSchema).optional(),
  workouts: z.array(ProposedRoutineSchema).optional(),
});

type RoutineNames = z.infer<typeof RoutineNamesSchema>;

/** Whether no field is sent under both names. */
const hasOneNameEach = ({
  removed_routine_ids,
  removed_workout_ids,
  routines,
  workouts,
}: RoutineNames) =>
  (routines === undefined || workouts === undefined) &&
  (removed_routine_ids === undefined || removed_workout_ids === undefined);

/** The Routines a proposal sends, under whichever name it sends them. */
const routinesOf = ({ routines, workouts }: RoutineNames) =>
  routines ?? workouts ?? [];

/**
 * A Plan Proposal that changes one of the User's Plans (ADR 0027), as Arnold
 * sends it to `propose_plan`: the Plan's id, only the Plan details that
 * change, each changed Routine in full (rows keep the ids they were read
 * under; a new row has none) and the Routines to remove, each under either
 * name. Only the fields the card draws are kept; a new Plan (no `plan_id`)
 * isn't one.
 */
const PlanProposalChangeSchema = z
  .object({
    ...RoutineNamesSchema.shape,
    details: ProposedDetailsSchema.default({}),
    plan_id: z.string().min(1),
  })
  .refine(hasOneNameEach)
  .transform((input) => ({
    details: input.details,
    planId: input.plan_id,
    removedRoutineIds:
      input.removed_routine_ids ?? input.removed_workout_ids ?? [],
    routines: routinesOf(input),
  }));

export type PlanProposalChange = z.infer<typeof PlanProposalChangeSchema>;

/**
 * A Plan Proposal that is a whole new Plan (ADR 0027), as Arnold sends it to
 * `propose_plan`: no Plan id, its details (name and frequency required by
 * Arnold, the rest optional) and every Routine in rotation order, under
 * either name. A set with no weight (no history to take it from) has none.
 */
const NewPlanProposalSchema = z
  .object({
    ...RoutineNamesSchema.shape,
    details: ProposedDetailsSchema.extend({ name: z.string().min(1) }),
    plan_id: z.undefined().optional(),
  })
  .refine(hasOneNameEach)
  .transform((input) => ({
    details: input.details,
    routines: routinesOf(input),
  }))
  .refine(({ routines }) => routines.length > 0);

export type NewPlanProposal = z.infer<typeof NewPlanProposalSchema>;

export type ProposedRoutine = z.infer<typeof ProposedRoutineSchema>;

export type ProposedExercise = z.infer<typeof ProposedExerciseSchema>;

export type ProposedSet = z.infer<typeof ProposedSetSchema>;

export type ProposedDetails = z.infer<typeof ProposedDetailsSchema>;

/**
 * A `propose_plan` call's input as a change to a Plan, or `null` for one the
 * card can't draw: a new Plan (no `plan_id`), or anything malformed, a field
 * sent under both its names included.
 */
export const parsePlanProposal = (
  input: unknown
): PlanProposalChange | null => {
  const parsed = PlanProposalChangeSchema.safeParse(input);

  return parsed.success ? parsed.data : null;
};

/**
 * A `propose_plan` call's input as a whole new Plan, or `null` for one that
 * isn't: a change (with a `plan_id`), or anything malformed, a new Plan
 * without a name or a Routine included (Arnold never holds one).
 */
export const parseNewPlanProposal = (
  input: unknown
): NewPlanProposal | null => {
  const parsed = NewPlanProposalSchema.safeParse(input);

  return parsed.success ? parsed.data : null;
};

/** Ids are compared as Postgres does, whatever their case. */
const sameId = (id: string | undefined, other: string) =>
  id !== undefined && id.toLowerCase() === other.toLowerCase();

/** A weight in hundredths: it is given and read with 2 decimals. */
const hundredths = (weight: number) => Math.round(weight * 100);

/**
 * `shown` with each removed row put back where it was in the Plan: after the
 * row that came before it there (by id), or first when none did. So a
 * removal reads next to its old neighbours even when the rest moved.
 */
const withRemoved = <T extends { key: string }>(
  shown: T[],
  planned: readonly { id: string }[],
  removed: { index: number; row: T }[]
): T[] => {
  const result = [...shown];

  for (const { index, row } of removed) {
    const before = planned[index - 1];

    const after = before
      ? result.findIndex(({ key }) => sameId(key, before.id))
      : -1;

    result.splice(after + 1, 0, row);
  }

  return result;
};

/**
 * Whether the rows a proposal keeps are in the order the Plan has them: a
 * proposal that only moves rows still changes what Accept saves.
 */
const keepsOrder = (
  proposed: readonly { id?: string }[],
  planned: readonly { id: string }[]
) => {
  const kept = proposed.flatMap(({ id }) =>
    planned.some((read) => sameId(id, read.id)) ? [id?.toLowerCase()] : []
  );

  const read = planned.flatMap(({ id }) =>
    proposed.some((sent) => sameId(sent.id, id)) ? [id.toLowerCase()] : []
  );

  return (
    kept.length === read.length && kept.every((id, index) => id === read[index])
  );
};

const unmarkedSet = (set: ProposedSet, index: number): ShownSet => ({
  key: set.id ?? `new-${String(index)}`,
  mark: null,
  reps: set.reps,
  rest: set.rest,
  restChanged: false,
  weight: set.weight,
});

const removedSet = (set: PlanSet): ShownSet => ({
  key: set.id,
  mark: "removed",
  reps: set.reps_recommended,
  rest: set.rest_recommended,
  restChanged: false,
  weight: set.weight_recommended,
});

const compareSets = (
  proposed: ProposedSet[],
  planned: PlanSet[] | null
): ShownSet[] => {
  if (planned === null) {
    return proposed.map(unmarkedSet);
  }

  const shown = proposed.map((set, index): ShownSet => {
    const read = planned.find(({ id }) => sameId(set.id, id));
    const row = unmarkedSet(set, index);

    if (!read) {
      return { ...row, mark: "added" };
    }

    const restChanged = read.rest_recommended !== set.rest;

    const isSame =
      read.reps_recommended === set.reps &&
      !restChanged &&
      hundredths(read.weight_recommended) === hundredths(set.weight);

    return isSame ? row : { ...row, mark: "changed", restChanged };
  });

  const removed = planned.flatMap((set, index) =>
    proposed.some(({ id }) => sameId(id, set.id))
      ? []
      : [{ index, row: removedSet(set) }]
  );

  return withRemoved(shown, planned, removed);
};

const unmarkedExercise = (
  exercise: ProposedExercise,
  index: number
): ShownExercise => ({
  exerciseSlug: exercise.exerciseSlug,
  key: exercise.id ?? `new-${String(index)}`,
  mark: null,
  sets: compareSets(exercise.sets, null),
});

const removedExercise = (exercise: PlanExercise): ShownExercise => ({
  exerciseSlug: exercise.exercise_slug,
  key: exercise.id,
  mark: "removed",
  sets: exercise.sets.map((set) => ({ ...removedSet(set), mark: null })),
});

const compareExercises = (
  proposed: ProposedExercise[],
  planned: PlanExercise[] | null
): ShownExercise[] => {
  if (planned === null) {
    return proposed.map(unmarkedExercise);
  }

  const shown = proposed.map((exercise, index): ShownExercise => {
    const read = planned.find(({ id }) => sameId(exercise.id, id));
    const row = unmarkedExercise(exercise, index);

    if (!read) {
      return { ...row, mark: "added" };
    }

    const sets = compareSets(exercise.sets, read.sets);

    const isSame =
      read.exercise_slug === exercise.exerciseSlug &&
      keepsOrder(exercise.sets, read.sets) &&
      sets.every(({ mark }) => mark === null);

    return { ...row, mark: isSame ? null : "changed", sets };
  });

  const removed = planned.flatMap((exercise, index) =>
    proposed.some(({ id }) => sameId(id, exercise.id))
      ? []
      : [{ index, row: removedExercise(exercise) }]
  );

  return withRemoved(shown, planned, removed);
};

const unmarkedRoutine = (
  routine: ProposedRoutine,
  index: number
): ShownRoutine => ({
  description: routine.description,
  exercises: compareExercises(routine.exercises, null),
  key: routine.id ?? `new-${String(index)}`,
  mark: null,
  name: routine.name,
});

const compareDetails = (
  details: ProposedDetails,
  plan: FullPlan | null
): ShownDetail[] =>
  PROPOSED_DETAILS.flatMap((detail): ShownDetail[] => {
    if (detail === "name" || !(detail in details)) {
      return [];
    }

    const proposed = details[detail] ?? null;

    if (plan === null) {
      return proposed === null || proposed === ""
        ? []
        : [{ detail, mark: null, value: proposed }];
    }

    const read = plan[detail] ?? null;

    if (proposed === read || (proposed === "" && read === null)) {
      return [];
    }

    if (proposed === null || proposed === "") {
      return read === null ? [] : [{ detail, mark: "removed", value: read }];
    }

    return [
      { detail, mark: read === null ? "added" : "changed", value: proposed },
    ];
  });

/**
 * The proposal as the card draws it, marked against `plan`, the Plan as the
 * app reads it now (`null` while it loads or can't be read: then nothing is
 * marked, and neither removed rows nor unchanged Routines can be named).
 *
 * Rows match by id, whatever its case; a row without one, or with one the
 * Plan doesn't have there, is added. A set differing in reps, weight (in
 * hundredths, as stored) or rest is changed; an Exercise with another slug,
 * its sets in another order or any marked set is changed, and so is a
 * Routine renamed, with another description, its Exercises in another order
 * or any marked Exercise. A removed row is kept after the row it followed in
 * the Plan, marked removed. A Routine sent as the Plan has it counts as
 * unchanged.
 */
export const comparePlanProposal = (
  proposal: PlanProposalChange,
  plan: FullPlan | null
): ShownProposal => {
  const details = compareDetails(proposal.details, plan);

  const proposedName = z
    .string()
    .nullable()
    .catch(null)
    .parse(proposal.details.name ?? null);

  const workoutDuration =
    proposal.details.workout_duration === undefined
      ? (plan?.workout_duration ?? null)
      : z
          .number()
          .nullable()
          .catch(null)
          .parse(proposal.details.workout_duration);

  if (plan === null) {
    return {
      details,
      name: proposedName,
      nameMark: null,
      routines: proposal.routines.map(unmarkedRoutine),
      unchangedRoutines: [],
      workoutDuration,
    };
  }

  const routines: ShownRoutine[] = [];
  const unchangedRoutines: string[] = [];

  for (const read of plan.routines) {
    const sent = proposal.routines.find(({ id }) => sameId(id, read.id));

    if (sent) {
      const exercises = compareExercises(sent.exercises, read.exercises);

      const isSame =
        sent.name === read.name &&
        sent.description === read.description &&
        keepsOrder(sent.exercises, read.exercises) &&
        exercises.every(({ mark }) => mark === null);

      if (isSame) {
        unchangedRoutines.push(read.name);
      } else {
        routines.push({
          description: sent.description,
          exercises,
          key: read.id,
          mark: "changed",
          name: sent.name,
        });
      }
    } else if (proposal.removedRoutineIds.some((id) => sameId(id, read.id))) {
      routines.push({
        description: read.description,
        exercises: read.exercises.map((exercise) => ({
          ...removedExercise(exercise),
          mark: null,
        })),
        key: read.id,
        mark: "removed",
        name: read.name,
      });
    } else {
      unchangedRoutines.push(read.name);
    }
  }

  for (const [index, sent] of proposal.routines.entries()) {
    if (!plan.routines.some(({ id }) => sameId(sent.id, id))) {
      routines.push({ ...unmarkedRoutine(sent, index), mark: "added" });
    }
  }

  const name = proposedName ?? plan.name;

  return {
    details,
    name,
    nameMark:
      proposedName !== null && proposedName !== plan.name ? "changed" : null,
    routines,
    unchangedRoutines,
    workoutDuration,
  };
};

/**
 * A new Plan's proposal as the card draws it: nothing marked, since all of
 * it is new. Its details are the ones it sets (an unset or empty one is
 * never shown), but the Workout duration, which each Routine's head shows.
 */
export const showNewPlanProposal = (
  proposal: NewPlanProposal
): ShownProposal => {
  const shown = comparePlanProposal(
    { ...proposal, planId: "", removedRoutineIds: [] },
    null
  );

  return {
    ...shown,
    details: shown.details.filter(
      ({ detail }) => detail !== "workout_duration"
    ),
  };
};
