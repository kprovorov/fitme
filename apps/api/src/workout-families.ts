import { z } from "@hono/zod-openapi";

import {
  errorResponse,
  Id,
  SetNote,
  timestamp,
  WeightUnit,
} from "./schemas.js";

/** The codes a family refuses with; the services' own are the new names. */
interface RefusalCodes {
  /** A change to a finished one. */
  finished: "session_finished" | "workout_finished";
  /** A start while another Routine's is open. */
  inProgress: "session_in_progress" | "workout_in_progress";
}

/**
 * The names a family of paths serves Workouts under (ADR 0036). Both families
 * run the same code over the same services, which speak of Workouts only.
 */
interface WorkoutNames extends RefusalCodes {
  /** What its component names are built from (`WorkoutSummary`, …). */
  component: string;
  /** Where its Workouts are served. */
  path: string;
  /** What its descriptions and messages call one. */
  noun: string;
  /** The family that replaces it, for one on its way out. */
  replacement?: RefusalCodes & { path: string };
}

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

  return {
    ...names,
    /**
     * An operation's `description`. On a family on its way out it ends with
     * the path that replaces it, and with the new code when the operation has
     * a `refusal` of its own.
     */
    described: (
      operation: string,
      text?: string,
      { refusal }: { refusal?: keyof RefusalCodes } = {}
    ): OperationDescription => {
      if (!replacement) {
        return text === undefined ? {} : { description: text };
      }

      const [method, operationPath = ""] = operation.split(" ");

      const refuses = refusal
        ? `, but refuses with \`${replacement[refusal]}\` instead of \`${names[refusal]}\``
        : "";

      const replaced = `Replaced by \`${method} ${replacement.path}${operationPath}\`, which does the same${refuses}. This path will be removed.`;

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

/** `/v1/workouts`. */
export const WORKOUT_FAMILY = workoutFamily({
  component: "Workout",
  finished: "workout_finished",
  inProgress: "workout_in_progress",
  noun: "Workout",
  path: "/v1/workouts",
});

/**
 * The old names: `/v1/workout-sessions`, `/v1/workout-session-exercises` and
 * `/v1/workout-session-sets`, served until the minimum app version is a build
 * that uses the new ones, then removed.
 */
export const WORKOUT_SESSION_FAMILY = workoutFamily({
  component: "WorkoutSession",
  finished: "session_finished",
  inProgress: "session_in_progress",
  noun: "Workout Session",
  path: "/v1/workout-sessions",
  replacement: WORKOUT_FAMILY,
});
