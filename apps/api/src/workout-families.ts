import { MAX_REPS, MAX_WEIGHT } from "@fitme/core/limits";
import { z } from "@hono/zod-openapi";

import {
  errorResponse,
  Id,
  SetNote,
  timestamp,
  WEIGHT_STEP,
  WeightUnit,
} from "./schemas.js";

/** The names an answer carries that differ between the two families. */
interface AnsweredNames {
  /** The code of a refused change to a finished one. */
  finished: "session_finished" | "workout_finished";
  /** The field an Exercise history entry carries its Workout under. */
  historyField: "session" | "workout";
  /** The code of a start refused while another Routine's is open. */
  inProgress: "session_in_progress" | "workout_in_progress";
}

/** Where a family serves its Workouts, their Exercises and their sets. */
interface WorkoutPaths {
  exercises: string;
  sets: string;
  workouts: string;
}

/**
 * The names a family of paths serves Workouts under (ADR 0036). Both families
 * run the same code over the same services, which speak of Workouts only.
 */
interface WorkoutNames extends AnsweredNames {
  /** What its component names are built from (`WorkoutSummary`, …). */
  component: string;
  /** What its Exercise history components' names are built from. */
  historyComponent: string;
  /** What its descriptions and messages call one. */
  noun: string;
  paths: WorkoutPaths;
  /** The family that replaces it, for one on its way out. */
  replacement?: AnsweredNames & { paths: WorkoutPaths };
}

/** How a description says that the replacement answers another name. */
const DIFFERENCES: Record<keyof AnsweredNames, string> = {
  finished: "refuses with",
  historyField: "carries each entry's Workout under",
  inProgress: "refuses with",
};

/** What `createRoute` takes: no `description` for an operation without one. */
interface OperationDescription {
  description?: string;
}

/** A family's names with the schemas and answers its routes share. */
const workoutFamily = (names: WorkoutNames) => {
  const { component, finished, noun, replacement } = names;

  const WorkoutSet = z
    .object({
      id: Id,
      logged_at: timestamp("When its result was logged").nullable(),
      note: SetNote,
      order: z.int().openapi({ example: 1 }),
      reps_completed: z.int().nullable().openapi({ example: 8 }),
      reps_recommended: z.int().nullable().openapi({ example: 8 }),
      rest_recommended: z.int().nullable().openapi({
        description: "Rest after the set, in seconds",
        example: 90,
      }),
      weight_completed: z.number().nullable().openapi({
        description: "In `weight_unit`",
        example: 80.5,
      }),
      weight_recommended: z.number().nullable().openapi({
        description: "In `weight_unit`",
        example: 80,
      }),
    })
    .openapi(`${component}Set`);

  const WorkoutExercise = z
    .object({
      exercise_slug: z.string().openapi({
        description: "The Library's key for the Exercise",
        example: "barbell-bench-press",
      }),
      id: Id,
      order: z.int().openapi({ example: 1 }),
      sets: z.array(WorkoutSet).openapi({ description: "In order" }),
    })
    .openapi(`${component}Exercise`);

  /** A set's result, as logging a set and adding one take it. */
  const LoggedSet = z
    .strictObject({
      reps_completed: z.number().int().min(0).max(MAX_REPS).openapi({
        description: "Repetitions done",
        example: 8,
      }),
      weight_completed: z
        .number()
        .min(0)
        .max(MAX_WEIGHT)
        .multipleOf(WEIGHT_STEP)
        .openapi({
          description:
            "In the User's weight unit (`kg` for metric, `lbs` for us and uk), as stored; at most 2 decimals. 0 for bodyweight",
          example: 80.5,
        }),
    })
    .openapi(`Log${component}Set`);

  return {
    ...names,
    /**
     * Writes the `description`s of the operations under one of its `paths`. On
     * a family on its way out each ends with the path that replaces it, and
     * with the name that path answers instead when the operation `differs`.
     */
    describing:
      (resource: keyof WorkoutPaths) =>
      (
        operation: string,
        text?: string,
        { differs }: { differs?: keyof AnsweredNames } = {}
      ): OperationDescription => {
        if (!replacement) {
          return text === undefined ? {} : { description: text };
        }

        const [method, operationPath = ""] = operation.split(" ");

        const difference = differs
          ? `, but ${DIFFERENCES[differs]} \`${replacement[differs]}\` instead of \`${names[differs]}\``
          : "";

        const replaced = `Replaced by \`${method} ${replacement.paths[resource]}${operationPath}\`, which does the same${difference}. This path will be removed.`;

        return {
          description: text === undefined ? replaced : `${text} ${replaced}`,
        };
      },
    /** The 409 of an edit to a finished one. */
    finishedError: (id: string, finishedAt: string) => ({
      error: {
        code: finished,
        message: `${noun} ${id} was finished at ${finishedAt}; it can no longer be changed`,
      },
    }),
    finishedResponse: errorResponse(
      `\`${finished}\`: the ${noun} is finished; nothing was written`
    ),
    LoggedSet,
    WorkoutExercise,
    /** An Exercise of one that a write answers, with the User's weight unit. */
    WorkoutExerciseResponse: z.object({
      data: WorkoutExercise.extend({ weight_unit: WeightUnit }),
    }),
    /** A set a write answers, with the User's weight unit. */
    WorkoutSetResponse: z.object({
      data: WorkoutSet.extend({ weight_unit: WeightUnit }),
    }),
  };
};

export type WorkoutFamily = ReturnType<typeof workoutFamily>;

/** `/v1/workouts`, `/v1/workout-exercises` and `/v1/workout-sets`. */
export const WORKOUT_FAMILY = workoutFamily({
  component: "Workout",
  finished: "workout_finished",
  historyComponent: "WorkoutExerciseHistory",
  historyField: "workout",
  inProgress: "workout_in_progress",
  noun: "Workout",
  paths: {
    exercises: "/v1/workout-exercises",
    sets: "/v1/workout-sets",
    workouts: "/v1/workouts",
  },
});

/**
 * The old names: `/v1/workout-sessions`, `/v1/workout-session-exercises` and
 * `/v1/workout-session-sets`, served until the minimum app version is a build
 * that uses the new ones, then removed.
 */
export const WORKOUT_SESSION_FAMILY = workoutFamily({
  component: "WorkoutSession",
  finished: "session_finished",
  historyComponent: "ExerciseHistory",
  historyField: "session",
  inProgress: "session_in_progress",
  noun: "Workout Session",
  paths: {
    exercises: "/v1/workout-session-exercises",
    sets: "/v1/workout-session-sets",
    workouts: "/v1/workout-sessions",
  },
  replacement: WORKOUT_FAMILY,
});
