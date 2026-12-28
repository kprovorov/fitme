import { MAX_REPS, MAX_WEIGHT } from "@fitme/core/limits";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

import type { ToolContext } from "../context.js";
import {
  asJson,
  READ_ONLY,
  requireFound,
  ToolError,
  WEIGHT_UNIT_NOTE,
  withServices,
} from "./helpers.js";
import { EXERCISE_NOTE_NOTE, namedWorkout } from "./library.js";
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from "./limits.js";

const workoutIdSchema = z.guid().describe("Workout id (workouts.id).");

const routineIdSchema = z
  .guid()
  .describe(
    "Routine id (routines.id) of one of the user's plans, e.g. from get_plan."
  );

const workoutSetIdSchema = z
  .guid()
  .describe(
    "Workout set id (workout_exercise_sets.id) from get_workout or start_workout — not a plan set id."
  );

const workoutNotFound = (workoutId: string) =>
  `Workout ${workoutId} not found (it may have been deleted or belong to another user).`;

const setNotFound = (setId: string) =>
  `Set ${setId} not found. Use the set ids from get_workout (workout_exercise_sets.id).`;

const routineNotFound = (routineId: string) =>
  `Routine ${routineId} not found (its plan may have been deleted or belong to another user, or update_plan replaced it — get_plan returns the current routine ids).`;

const registerWorkoutReadTools = (server: McpServer, ctx: ToolContext) => {
  server.registerTool(
    "get_workout",
    {
      annotations: READ_ONLY,
      description: `Returns a workout with the routine it was started from and its plan (id, name; \`routine\` is null once that routine is gone), and its exercises in order, each with the Exercise's \`exercise_slug\`, \`name\` and \`muscle_groups\` from the Library and its sets in order. Each set's \`id\` is the \`setId\` that log_set and remove_set_from_workout need; its \`order\` can have gaps where sets were removed, so count sets by position; \`reps_completed\` / \`weight_completed\` / \`logged_at\` are null until the set is logged. ${EXERCISE_NOTE_NOTE} ${WEIGHT_UNIT_NOTE}`,
      inputSchema: z.object({ workoutId: workoutIdSchema }),
      title: "Get workout",
    },
    withServices(ctx, async ({ workoutId }, services) => {
      const { exerciseNotes, value } = await services.getWorkout(workoutId);

      return asJson(
        await namedWorkout(
          ctx,
          requireFound(value, workoutNotFound(workoutId)),
          exerciseNotes
        )
      );
    })
  );

  server.registerTool(
    "list_workouts",
    {
      annotations: READ_ONLY,
      description:
        "Lists the user's workouts, newest first, with the names of the routine each was started from and its plan, and how many sets were logged. Filter by status to find an in-progress workout to resume. Returns `total` and `hasMore`; an offset past the end returns an empty page. Use get_workout for the sets.",
      inputSchema: z.object({
        limit: z
          .number()
          .int()
          .min(1)
          .max(MAX_PAGE_SIZE)
          .default(DEFAULT_PAGE_SIZE)
          .describe(
            `Page size (default ${DEFAULT_PAGE_SIZE}, max ${MAX_PAGE_SIZE}).`
          ),
        offset: z
          .number()
          .int()
          .min(0)
          .default(0)
          .describe("Number of workouts to skip, for pagination."),
        status: z
          .enum(["all", "in_progress", "finished"])
          .default("all")
          .describe("`in_progress` = not finished yet."),
      }),
      title: "List workouts",
    },
    withServices(ctx, async ({ limit, offset, status }, services) => {
      const { total, workouts } = await services.listWorkouts({
        limit,
        offset,
        status,
      });

      return asJson({
        hasMore: offset + workouts.length < total,
        limit,
        offset,
        total,
        workouts,
      });
    })
  );
};

const workoutInProgress = (workoutId: string, routineName: string | null) => {
  const open =
    routineName === null
      ? `Workout ${workoutId} is already in progress`
      : `A workout of routine "${routineName}" is already in progress (workout ${workoutId})`;

  return `${open}: a user has at most one open workout. Finish it with finish_workout (or delete_workout) before starting another.`;
};

const registerWorkoutWriteTools = (server: McpServer, ctx: ToolContext) => {
  server.registerTool(
    "start_workout",
    {
      annotations: {
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
        readOnlyHint: false,
      },
      description: `Starts a workout from one of the routines of the user's plans (ids from get_plan / list_plans): the routine's exercises and recommended sets are copied into the workout. A user has at most one unfinished workout: if it's this routine's, that workout is returned instead (\`resumed: true\`); if it's another routine's, the start fails naming that routine, and nothing is written (finish or delete it first). Returns \`{ resumed, workout }\`, the workout as get_workout shows it; its set ids are what log_set and remove_set_from_workout need. Call finish_workout when done. ${EXERCISE_NOTE_NOTE}`,
      // strict: an unknown id (an old `workoutId`) is refused, never stripped
      // (ADR 0029)
      inputSchema: z.strictObject({
        routineId: routineIdSchema,
      }),
      title: "Start workout",
    },
    withServices(ctx, async ({ routineId }, services) => {
      const { exerciseNotes, value: result } =
        await services.startWorkout(routineId);

      if (result.status === "not_found") {
        throw new ToolError(routineNotFound(routineId));
      }

      if (result.status === "workout_in_progress") {
        throw new ToolError(
          workoutInProgress(result.workoutId, result.routineName)
        );
      }

      const { resumed, workout } = result;

      return asJson({
        resumed,
        workout: await namedWorkout(ctx, workout, exerciseNotes),
      });
    })
  );

  server.registerTool(
    "log_set",
    {
      annotations: {
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
        readOnlyHint: false,
      },
      description: `Records what the user actually did for one set of an in-progress workout: sets reps_completed, weight_completed and logged_at (now). Logging the same set again overwrites the previous values. ${WEIGHT_UNIT_NOTE} Use 0 for bodyweight exercises.`,
      inputSchema: z.object({
        repsCompleted: z
          .number()
          .int()
          .min(0)
          .max(MAX_REPS)
          .describe("Repetitions performed."),
        setId: workoutSetIdSchema,
        weightCompleted: z
          .number()
          .min(0)
          .max(MAX_WEIGHT)
          .describe("Weight used, in the user's unit (kg or lbs)."),
      }),
      title: "Log set",
    },
    withServices(ctx, async (input, services) => {
      const result = await services.logSet(input);

      if (result.status === "not_found") {
        throw new ToolError(setNotFound(input.setId));
      }

      if (result.status === "workout_finished") {
        throw new ToolError(
          `Workout ${result.workoutId} was finished at ${result.finishedAt}; its sets can no longer be logged.`
        );
      }

      return asJson(result.set);
    })
  );

  server.registerTool(
    "remove_set_from_workout",
    {
      annotations: {
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
        readOnlyHint: false,
      },
      description:
        "Permanently removes one set, logged or not, from an open (in-progress) workout; a finished workout can't be changed. This cannot be undone; removing an unknown or already removed set is an error. The plan isn't changed, now or after the workout is finished. The other sets keep their ids and their `order`, so a removed set leaves a gap in `order`: count sets by position.",
      inputSchema: z.object({ setId: workoutSetIdSchema }),
      title: "Remove set from workout",
    },
    withServices(ctx, async ({ setId }, services) => {
      const result = await services.removeSetFromWorkout(setId);

      if (result.status === "not_found") {
        throw new ToolError(setNotFound(setId));
      }

      if (result.status === "workout_finished") {
        throw new ToolError(
          `Workout ${result.workoutId} was finished at ${result.finishedAt}; its sets can no longer be removed.`
        );
      }

      return asJson({ removed: true, setId });
    })
  );

  server.registerTool(
    "finish_workout",
    {
      annotations: {
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
        readOnlyHint: false,
      },
      description: `Marks an in-progress workout as finished and moves its routine to the end of the plan's rotation, so the next routine comes up (\`rotated: true\`). Rotation is skipped (\`rotated: false\`) when the workout's routine no longer exists, e.g. after update_plan replaced the routines. Calling it on an already finished workout changes nothing (\`alreadyFinished: true\`). Returns \`{ alreadyFinished, rotated, workout }\`, the workout as get_workout shows it. ${EXERCISE_NOTE_NOTE}`,
      inputSchema: z.object({ workoutId: workoutIdSchema }),
      title: "Finish workout",
    },
    withServices(ctx, async ({ workoutId }, services) => {
      const { exerciseNotes, value: result } =
        await services.finishWorkout(workoutId);

      if (result.status === "not_found") {
        throw new ToolError(workoutNotFound(workoutId));
      }

      const { alreadyFinished, rotated, workout } = result;

      return asJson({
        alreadyFinished,
        rotated,
        workout: await namedWorkout(ctx, workout, exerciseNotes),
      });
    })
  );

  server.registerTool(
    "delete_workout",
    {
      annotations: {
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
        readOnlyHint: false,
      },
      description:
        "Permanently deletes a workout and all of its logged sets (e.g. to discard a workout started by mistake). This cannot be undone; deleting an unknown or already deleted workout is an error.",
      inputSchema: z.object({ workoutId: workoutIdSchema }),
      title: "Delete workout",
    },
    withServices(ctx, async ({ workoutId }, services) => {
      if (!(await services.deleteWorkout(workoutId))) {
        throw new ToolError(workoutNotFound(workoutId));
      }

      return asJson({ deleted: true, workoutId });
    })
  );
};

export const registerWorkoutTools = (server: McpServer, ctx: ToolContext) => {
  registerWorkoutReadTools(server, ctx);
  registerWorkoutWriteTools(server, ctx);
};
