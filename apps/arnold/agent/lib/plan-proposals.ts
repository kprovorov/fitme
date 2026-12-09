import {
  MAX_EXERCISES_PER_ROUTINE,
  MAX_FREQUENCY,
  MAX_PLAN_NAME_LENGTH,
  MAX_PLAN_TEXT_LENGTH,
  MAX_REPS,
  MAX_REST_SECONDS,
  MAX_ROUTINES_PER_PLAN,
  MAX_SETS_PER_EXERCISE,
  MAX_WEIGHT,
  MAX_WEIGHT_DECIMALS,
  MAX_WORKOUT_DURATION_MINUTES,
  MIN_FREQUENCY,
} from "@fitme/core/limits";
import { experienceLevels, goals, places } from "@fitme/core/models";
import { asUser } from "@fitme/db";
import { planVersion } from "@fitme/services/plan-proposals";
import type {
  PlanProposal,
  PlanProposalChanges,
} from "@fitme/services/plan-proposals";
import { getPlan } from "@fitme/services/plans";
import type {
  NewPlanWithRoutines,
  PlanDetailWithRoutines,
} from "@fitme/services/plans";
import { z } from "zod";

import { checkExerciseSlugs, exerciseSlugSchema } from "./exercises";
import { getLibraryIndex } from "./library-index";
import { routinesOf } from "./plans";
import { routineName } from "./routine-names";

const WEIGHT_SCALE = 10 ** MAX_WEIGHT_DECIMALS;

/** A weight in hundredths, as numeric(8,2) stores it. */
const hundredths = (weight: number) => Math.round(weight * WEIGHT_SCALE);

const rowId = (row: string) =>
  z
    .guid()
    .optional()
    .describe(
      `The ${row}'s id as get_plan or get_active_plan answered it; leave it out for a new ${row}`
    );

/** A set's targets, within a Plan write's bounds. */
const setSchema = z.object({
  reps_recommended: z
    .number()
    .int()
    .min(1)
    .max(MAX_REPS)
    .describe("Number of reps recommended for this set"),
  rest_recommended: z
    .number()
    .int()
    .min(0)
    .max(MAX_REST_SECONDS)
    .describe("Rest time in seconds after this set"),
  weight_recommended: z
    .number()
    .min(0)
    .max(MAX_WEIGHT)
    .describe("Recommended weight in the user's unit system"),
});

const proposedSetSchema = setSchema.extend({
  id: rowId("set"),
  weight_recommended: setSchema.shape.weight_recommended
    .refine(
      (weight) => Math.abs(weight * WEIGHT_SCALE - hundredths(weight)) < 1e-6,
      `At most ${MAX_WEIGHT_DECIMALS} decimals`
    )
    .nullable()
    .describe(
      "Recommended weight in the user's unit (0 for bodyweight). In a new plan, null when the user has no history of the exercise to take one from: never invent a load. A change to a plan always sends a number"
    ),
});

const proposedExerciseSchema = z.object({
  exercise_slug: exerciseSlugSchema.describe(
    "The exercise_slug as get_plan answered it, or one search_exercises returned for a new or replacing exercise"
  ),
  id: rowId("exercise"),
  sets: z
    .array(proposedSetSchema)
    .min(1)
    .max(MAX_SETS_PER_EXERCISE)
    .describe("Every set of the exercise, in the order they are performed"),
});

const proposedRoutineSchema = z.object({
  description: z
    .string()
    .max(MAX_PLAN_TEXT_LENGTH)
    .describe(
      "The routine's description as read, or the new one; empty for none"
    ),
  exercises: z
    .array(proposedExerciseSchema)
    .min(1)
    .max(MAX_EXERCISES_PER_ROUTINE)
    .describe("Every exercise of the routine, in the order they are performed"),
  id: rowId("routine"),
  name: z.string().trim().min(1).max(MAX_PLAN_NAME_LENGTH),
});

/** The Plan details a proposal changes; one left out stays as it is. */
const proposedDetailsSchema = z.object({
  description: z.string().max(MAX_PLAN_TEXT_LENGTH).optional(),
  experience_level: z
    .enum(experienceLevels)
    .nullable()
    .optional()
    .describe("null clears it"),
  frequency: z
    .number()
    .int()
    .min(MIN_FREQUENCY)
    .max(MAX_FREQUENCY)
    .optional()
    .describe("Workouts a week"),
  goal: z.enum(goals).nullable().optional().describe("null clears it"),
  name: z.string().trim().min(1).max(MAX_PLAN_NAME_LENGTH).optional(),
  note: z
    .string()
    .max(MAX_PLAN_TEXT_LENGTH)
    .nullable()
    .optional()
    .describe("null clears it"),
  place: z.enum(places).nullable().optional().describe("null clears it"),
  workout_duration: z
    .number()
    .int()
    .min(1)
    .max(MAX_WORKOUT_DURATION_MINUTES)
    .nullable()
    .optional()
    .describe("Minutes; null clears it"),
});

/**
 * `propose_plan`'s input: what changes in one of the User's Plans, or, with
 * no `plan_id`, a whole new Plan, its Routines under `routines` and
 * `removed_routine_ids` (ADR 0029).
 *
 * Strict: an unknown field is refused, never stripped. A proposal held under
 * the old names (`workouts`, `removed_workout_ids`) before the rename fails
 * eve's recheck of its input on Accept, so it ends as a tool error (the
 * card's not-saved state) rather than saving only the part the new names
 * still read, such as its details without its Routines.
 */
export const planProposalInputSchema = z.strictObject({
  details: proposedDetailsSchema
    .optional()
    .describe(
      "For a change, only the plan details that change. For a new plan, its details: name and frequency required, the rest optional"
    ),
  plan_id: z
    .guid()
    .optional()
    .describe("The id of the plan to change; leave it out for a new plan"),
  plan_version: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .optional()
    .describe(
      "The plan_version get_plan or get_active_plan answered with the plan you're changing; leave it out for a new plan"
    ),
  removed_routine_ids: z
    .array(z.guid())
    .max(MAX_ROUTINES_PER_PLAN)
    .optional()
    .describe("The ids of the routines to remove from the plan"),
  routines: z
    .array(proposedRoutineSchema)
    .max(MAX_ROUTINES_PER_PLAN)
    .optional()
    .describe(
      "The plan's routines (its training days). For a change, each changed routine in full, with every exercise and set it keeps, and new routines without an id; routines left out stay as they are. For a new plan, every routine in rotation order, no ids"
    ),
});

export type PlanProposalInput = z.infer<typeof planProposalInputSchema>;

/** A note as the proposal saves it: an empty one is no note. */
const noteOf = (note: string | null | undefined) => (note === "" ? null : note);

/** Whether the proposal is a whole new Plan rather than a change to one. */
export const isNewPlan = (input: PlanProposalInput): boolean =>
  input.plan_id === undefined;

type ProposedRoutine = NonNullable<PlanProposalInput["routines"]>[number];

/**
 * The Routines with every weight a number: a Plan set always has a weight
 * target, and one left empty (no history to take it from) is saved as none,
 * 0, as the Plan builder saves a set with no weight.
 */
const weighedRoutines = (routines: readonly ProposedRoutine[]) =>
  routines.map((routine) => ({
    ...routine,
    exercises: routine.exercises.map((exercise) => ({
      ...exercise,
      sets: exercise.sets.map((set) => ({
        ...set,
        weight_recommended: set.weight_recommended ?? 0,
      })),
    })),
  }));

/** The input as the Plan Proposal save takes it (a change, checked first). */
export const toPlanProposal = (input: PlanProposalInput): PlanProposal => ({
  details:
    input.details === undefined
      ? undefined
      : { ...input.details, note: noteOf(input.details.note) },
  planVersion: input.plan_version ?? "",
  removedRoutineIds: input.removed_routine_ids,
  routines:
    input.routines === undefined ? undefined : weighedRoutines(input.routines),
});

/**
 * A new Plan's input as `createPlan` takes it, each Routine with the Cover
 * picked for it. Throws without a name or a frequency, which the check
 * refuses first.
 */
export const toNewPlan = (
  input: PlanProposalInput,
  covers: readonly (string | null)[]
): NewPlanWithRoutines => {
  const details = input.details ?? {};
  const { frequency, name } = details;

  // Never a default: a Plan without either is refused, not made up
  if (name === undefined || frequency === undefined) {
    throw new Error(
      "Nothing was saved: a new plan needs details.name and details.frequency."
    );
  }

  return {
    description: details.description ?? "",
    experience_level: details.experience_level ?? null,
    frequency,
    goal: details.goal ?? null,
    name,
    note: noteOf(details.note) ?? null,
    place: details.place ?? null,
    routines: weighedRoutines(input.routines ?? []).map((routine, index) => ({
      cover: covers[index] ?? null,
      description: routine.description,
      exercises: routine.exercises.map((exercise) => ({
        exercise_slug: exercise.exercise_slug,
        sets: exercise.sets.map((set) => ({
          reps_recommended: set.reps_recommended,
          rest_recommended: set.rest_recommended,
          weight_recommended: set.weight_recommended,
        })),
      })),
      name: routine.name,
    })),
    workout_duration: details.workout_duration ?? null,
  };
};

/** A saved proposal's counts, by the Routine names (ADR 0029). */
export interface ProposalCounts {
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
 * The counts a saved proposal answered, read by the services' Routine names
 * (ADR 0029), never by the old `workouts*` ones. It throws only on a services
 * answer without them, a bug.
 */
export const savedCounts = ({
  exercisesAdded,
  exercisesRemoved,
  routinesAdded,
  routinesChanged,
  routinesRemoved,
  setsAdded,
  setsChanged,
  setsRemoved,
}: PlanProposalChanges): ProposalCounts => ({
  exercisesAdded,
  exercisesRemoved,
  routinesAdded: routineName(routinesAdded, "routinesAdded"),
  routinesChanged: routineName(routinesChanged, "routinesChanged"),
  routinesRemoved: routineName(routinesRemoved, "routinesRemoved"),
  setsAdded,
  setsChanged,
  setsRemoved,
});

/** What a new Plan adds, counted as a change's counts are. */
export const newPlanChanges = (input: PlanProposalInput): ProposalCounts => {
  const routines = input.routines ?? [];
  const exercises = routines.flatMap((routine) => routine.exercises);

  return {
    exercisesAdded: exercises.length,
    exercisesRemoved: 0,
    routinesAdded: routines.length,
    routinesChanged: 0,
    routinesRemoved: 0,
    setsAdded: exercises.reduce(
      (count, exercise) => count + exercise.sets.length,
      0
    ),
    setsChanged: 0,
    setsRemoved: 0,
  };
};

/**
 * The save's counts, as the tool answers them, the Routine counts under the
 * Routine names (ADR 0029). The app reads the saved Plan Proposal's line
 * from them.
 */
export const shownChanges = (counts: ProposalCounts) => ({
  exercises_added: counts.exercisesAdded,
  exercises_removed: counts.exercisesRemoved,
  routines_added: counts.routinesAdded,
  routines_changed: counts.routinesChanged,
  routines_removed: counts.routinesRemoved,
  sets_added: counts.setsAdded,
  sets_changed: counts.setsChanged,
  sets_removed: counts.setsRemoved,
});

/** What the model is told when the Plan moved on since it was read. */
export const PLAN_CHANGED =
  "The plan changed since you read it (the user trained, edited it or took a plan update), so nothing was saved. Read it again with get_plan and propose the change afresh from what it is now.";

/** Every input problem, each with the field it's in, for the model to fix. */
const inputProblems = (error: z.ZodError) =>
  error.issues
    .map((issue) => `${issue.path.join(".") || "input"}: ${issue.message}`)
    .join("; ");

/**
 * The problems of an input `propose_plan`'s schema refuses, or `null` for
 * one it takes. eve hands a held call's input to the policy and to `execute`
 * as it was held, so a proposal held under the old names (`workouts`,
 * `removed_workout_ids`) is refused here rather than read in part.
 */
export const invalidProposalInput = (toolInput: unknown): string | null => {
  const parsed = planProposalInputSchema.safeParse(toolInput);

  return parsed.success ? null : inputProblems(parsed.error);
};

const lowercase = (id: string) => id.toLowerCase();

/**
 * The ids the proposal sends that aren't this Plan's rows under the parent
 * they're sent under, or are sent more than once.
 */
const foreignIds = (
  plan: PlanDetailWithRoutines,
  input: PlanProposalInput
): string[] => {
  const routines = routinesOf(plan);
  const routineIds = new Set(routines.map((routine) => routine.id));
  const exerciseParent = new Map<string, string>();
  const setParent = new Map<string, string>();

  for (const routine of routines) {
    for (const exercise of routine.exercises) {
      exerciseParent.set(exercise.id, routine.id);

      for (const set of exercise.sets) {
        setParent.set(set.id, exercise.id);
      }
    }
  }

  const seen = new Set<string>();
  const foreign = new Set<string>();

  const check = (id: string, belongs: boolean) => {
    const key = lowercase(id);

    if (!belongs || seen.has(key)) {
      foreign.add(id);
    }

    seen.add(key);
  };

  for (const routine of input.routines ?? []) {
    const routineId =
      routine.id === undefined ? undefined : lowercase(routine.id);

    if (routine.id !== undefined && routineId !== undefined) {
      check(routine.id, routineIds.has(routineId));
    }

    for (const exercise of routine.exercises) {
      const exerciseId =
        exercise.id === undefined ? undefined : lowercase(exercise.id);

      if (exercise.id !== undefined && exerciseId !== undefined) {
        check(
          exercise.id,
          routineId !== undefined &&
            exerciseParent.get(exerciseId) === routineId
        );
      }

      for (const set of exercise.sets) {
        if (set.id !== undefined) {
          check(
            set.id,
            exerciseId !== undefined &&
              setParent.get(lowercase(set.id)) === exerciseId
          );
        }
      }
    }
  }

  for (const id of input.removed_routine_ids ?? []) {
    check(id, routineIds.has(lowercase(id)));
  }

  return [...foreign];
};

/** The Plan details as a proposal compares them, an unset one as `null`. */
const readDetails = (plan: PlanDetailWithRoutines) => ({
  description: plan.description ?? "",
  experience_level: plan.experience_level ?? null,
  frequency: plan.frequency,
  goal: plan.goal ?? null,
  name: plan.name,
  note: plan.note ?? null,
  place: plan.place ?? null,
  workout_duration: plan.workout_duration ?? null,
});

const DETAIL_KEYS = [
  "description",
  "experience_level",
  "frequency",
  "goal",
  "name",
  "note",
  "place",
  "workout_duration",
] as const satisfies readonly (keyof ReturnType<typeof readDetails>)[];

/** Whether a detail the proposal sends differs from the Plan's. */
const changesDetails = (
  plan: PlanDetailWithRoutines,
  details: NonNullable<PlanProposalInput["details"]>
): boolean => {
  const read = readDetails(plan);

  const sent = { ...details, note: noteOf(details.note) };

  return DETAIL_KEYS.some(
    (key) => sent[key] !== undefined && sent[key] !== read[key]
  );
};

/** Whether saving the proposal would change anything in the Plan. */
const changesPlan = (
  plan: PlanDetailWithRoutines,
  input: PlanProposalInput
): boolean => {
  if (
    (input.removed_routine_ids ?? []).length > 0 ||
    changesDetails(plan, input.details ?? {})
  ) {
    return true;
  }

  const read = new Map(
    routinesOf(plan).map((routine) => [routine.id, routine])
  );

  return (input.routines ?? []).some((routine) => {
    const kept =
      routine.id === undefined ? undefined : read.get(lowercase(routine.id));

    if (kept === undefined) {
      return true;
    }

    const shape = (r: {
      description: string;
      exercises: readonly {
        exercise_slug: string;
        id?: string;
        sets: readonly {
          id?: string;
          reps_recommended: number;
          rest_recommended: number;
          weight_recommended: number | null;
        }[];
      }[];
      name: string;
    }) =>
      JSON.stringify([
        r.name,
        r.description,
        r.exercises.map((exercise) => [
          exercise.id === undefined ? null : lowercase(exercise.id),
          exercise.exercise_slug,
          exercise.sets.map((set) => [
            set.id === undefined ? null : lowercase(set.id),
            set.reps_recommended,
            set.rest_recommended,
            hundredths(set.weight_recommended ?? 0),
          ]),
        ]),
      ]);

    return shape(kept) !== shape(routine);
  });
};

/**
 * The checks against the Plan as read: still the version Arnold read, every
 * row id its own under the parent it was sent under, at least one and at
 * most the bound of Routines left, and something that changes.
 */
const checkAgainstPlan = (
  plan: PlanDetailWithRoutines,
  input: PlanProposalInput
): string | null => {
  if (planVersion(plan) !== input.plan_version) {
    return PLAN_CHANGED;
  }

  const foreign = foreignIds(plan, input);

  if (foreign.length > 0) {
    return `These ids aren't rows of this plan under the routine or exercise they were sent under, or are sent twice: ${foreign.join(", ")}. Keep each row under the id get_plan answered it with, leave the id out for a new row, and propose again.`;
  }

  const newRoutines = (input.routines ?? []).filter(
    (routine) => routine.id === undefined
  ).length;

  const remaining =
    routinesOf(plan).length -
    (input.removed_routine_ids ?? []).length +
    newRoutines;

  if (remaining < 1) {
    return "The proposal would leave the plan without a routine. Keep at least one, or propose a new plan instead.";
  }

  if (remaining > MAX_ROUTINES_PER_PLAN) {
    return `The proposal would leave the plan with ${remaining} routines; a plan has at most ${MAX_ROUTINES_PER_PLAN}.`;
  }

  if (!changesPlan(plan, input)) {
    return "The proposal changes nothing in the plan as it is: every routine and detail sent is what get_plan answered. Send only what changes.";
  }

  return null;
};

/**
 * The slugs the proposal brings in: every Exercise's but a kept one's still
 * under the slug it was read with, so an untouched Exercise whose slug left
 * the Library never refuses a change to another.
 */
const changedSlugs = (
  plan: PlanDetailWithRoutines,
  input: PlanProposalInput
): string[] => {
  const readSlugs = new Map(
    routinesOf(plan).flatMap((routine) =>
      routine.exercises.map((exercise) => [exercise.id, exercise.exercise_slug])
    )
  );

  return (input.routines ?? []).flatMap((routine) =>
    routine.exercises.flatMap((exercise) =>
      exercise.id !== undefined &&
      readSlugs.get(lowercase(exercise.id)) === exercise.exercise_slug
        ? []
        : [exercise.exercise_slug]
    )
  );
};

const LIBRARY_INDEX_UNAVAILABLE =
  "The exercise library is unavailable right now, so the proposal wasn't shown. Try again in a moment.";

/** The ids a new Plan's rows carry, none of which a new row has. */
const sentRowIds = (input: PlanProposalInput): string[] =>
  (input.routines ?? []).flatMap((routine) => [
    ...(routine.id === undefined ? [] : [routine.id]),
    ...routine.exercises.flatMap((exercise) => [
      ...(exercise.id === undefined ? [] : [exercise.id]),
      ...exercise.sets.flatMap((set) => (set.id === undefined ? [] : [set.id])),
    ]),
  ]);

/**
 * Checks a proposal of a whole new Plan: no marker, removal or row id (there
 * is no Plan to have them), a name, a frequency and at least one Routine
 * (the schema already holds each Routine to an Exercise and each Exercise to
 * a set), every slug against the new Library, and that the Library index can
 * load for the Routines' Covers.
 */
const checkNewPlan = async (
  input: PlanProposalInput
): Promise<string | null> => {
  if (
    input.plan_version !== undefined ||
    (input.removed_routine_ids ?? []).length > 0
  ) {
    return "A new plan has no plan_version or removed_routine_ids. To change an existing plan, pass its plan_id with them; for a new one, leave all three out.";
  }

  const ids = sentRowIds(input);

  if (ids.length > 0) {
    return `A new plan's routines, exercises and sets have no ids, but these were sent: ${ids.join(", ")}. Leave every id out, or pass the plan_id of the plan they belong to.`;
  }

  const missing = [
    ...(input.details?.name === undefined ? ["details.name"] : []),
    ...(input.details?.frequency === undefined ? ["details.frequency"] : []),
  ];

  if (missing.length > 0) {
    return `A new plan needs ${missing.join(" and ")}. Add them and propose again.`;
  }

  const routines = input.routines ?? [];

  if (routines.length === 0) {
    return "A new plan needs at least one routine, each with its exercises and sets. Add them and propose again.";
  }

  const unknown = await checkExerciseSlugs(
    routines.flatMap((routine) =>
      routine.exercises.map((exercise) => exercise.exercise_slug)
    )
  );

  if (unknown) {
    return unknown.error;
  }

  const index = await getLibraryIndex().lookup([]);

  return index.status === "unavailable" ? LIBRARY_INDEX_UNAVAILABLE : null;
};

/** The set positions of a change whose weight was left empty. */
const emptyWeights = (input: PlanProposalInput): string[] =>
  (input.routines ?? []).flatMap((routine, w) =>
    routine.exercises.flatMap((exercise, e) =>
      exercise.sets.flatMap((set, s) =>
        set.weight_recommended === null
          ? [`routines.${w}.exercises.${e}.sets.${s}.weight_recommended`]
          : []
      )
    )
  );

/**
 * Checks a proposal to change one of `userId`'s Plans before the User sees
 * it (ADR 0027): its shape and every Plan bound, every Exercise slug against
 * the new Library, that the Plan is the User's and still the one Arnold read
 * (its version marker), every row id against the Plan under the parent it
 * was read under, the Routines the Plan would be left with, that it changes
 * something, and that the Library index can load when it adds a Routine (for
 * its Cover). Without a `plan_id` it's a new Plan, checked by
 * `checkNewPlan`. Answers `null` when it passes, else the reason for the
 * model, naming what to fix. Reads only; nothing is written.
 */
export const checkPlanProposal = async (
  userId: string,
  toolInput: unknown
): Promise<string | null> => {
  const parsed = planProposalInputSchema.safeParse(toolInput);

  if (!parsed.success) {
    return `The proposal isn't valid, so it wasn't shown: ${inputProblems(parsed.error)}. Fix those and propose again.`;
  }

  const input = parsed.data;

  if (input.plan_id === undefined) {
    return await checkNewPlan(input);
  }

  if (input.plan_version === undefined) {
    return "A change to a plan needs the plan_version get_plan or get_active_plan answered with it. Read the plan and propose again.";
  }

  const empty = emptyWeights(input);

  if (empty.length > 0) {
    return `A change to a plan gives every set a weight (0 for bodyweight); these are empty: ${empty.join(", ")}.`;
  }

  if (
    (input.routines ?? []).length === 0 &&
    (input.removed_routine_ids ?? []).length === 0 &&
    Object.keys(input.details ?? {}).length === 0
  ) {
    return "The proposal changes nothing: send the changed routines, the routines to remove or the changed plan details.";
  }

  const planId = input.plan_id;

  const plan = await asUser(
    userId,
    async (tx) => await getPlan(tx, userId, planId)
  );

  if (plan === null) {
    return `No plan ${input.plan_id} for the user: it doesn't exist or was deleted. Read get_plans for the current plan ids.`;
  }

  const refused = checkAgainstPlan(plan, input);

  if (refused !== null) {
    return refused;
  }

  const slugs = changedSlugs(plan, input);

  if (slugs.length > 0) {
    const unknown = await checkExerciseSlugs(slugs);

    if (unknown) {
      return unknown.error;
    }
  }

  const newRoutines = (input.routines ?? []).filter(
    (routine) => routine.id === undefined
  ).length;

  if (newRoutines > 0) {
    const index = await getLibraryIndex().lookup([]);

    if (index.status === "unavailable") {
      return LIBRARY_INDEX_UNAVAILABLE;
    }
  }

  return null;
};
