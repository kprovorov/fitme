import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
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
import { OLD_EXERCISE_NOTE_NOTE, namedWorkout } from "./library.js";
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from "./limits.js";
import { registerSetNoteTool } from "./notes.js";
import { routineIdSchema, routineNotFound } from "./workouts.js";

/**
 * The seven Workout tools (`workouts.ts`, and the set note in `notes.ts`)
 * under the Workout Session names they had before ADR 0036. ChatGPT reviewed
 * them as they are and hides a new tool name until it's approved, so their
 * names, inputs, outputs, texts and annotations never change
 * (`old-session-tools.json` holds them). The services speak the Workout names
 * only: the old ones are put back here.
 *
 * Once the new names are approved (FIT-1384) this file goes whole, and with it
 * the old names in `SetNoteToolNames` (`notes.ts`), `OLD_EXERCISE_NOTE_NOTE`
 * (`library.ts`) and the instructions' line on the two sets (`server.ts`).
 */

const sessionIdSchema = z
  .guid()
  .describe("Workout session id (workout_sessions.id).");

const sessionSetIdSchema = z
  .guid()
  .describe(
    "Session set id (workout_session_exercise_sets.id) from get_workout_session or start_workout_session — not a plan set id."
  );

const sessionNotFound = (sessionId: string) =>
  `Workout session ${sessionId} not found (it may have been deleted or belong to another user).`;

const setNotFound = (setId: string) =>
  `Set ${setId} not found. Use the set ids from get_workout_session (workout_session_exercise_sets.id).`;

const registerSessionReadTools = (server: McpServer, ctx: ToolContext) => {
  server.registerTool(
    "get_workout_session",
    {
      annotations: READ_ONLY,
      description: `Returns a workout session with the routine it was started from and its plan (id, name; \`routine\` is null once that routine is gone), and its exercises in order, each with the Exercise's \`exercise_slug\`, \`name\` and \`muscle_groups\` from the Library and its sets in order. Each set's \`id\` is the \`setId\` that log_set and remove_set_from_workout_session need; its \`order\` can have gaps where sets were removed, so count sets by position; \`reps_completed\` / \`weight_completed\` / \`logged_at\` are null until the set is logged. ${OLD_EXERCISE_NOTE_NOTE} ${WEIGHT_UNIT_NOTE}`,
      inputSchema: { sessionId: sessionIdSchema },
      title: "Get workout session",
    },
    withServices(ctx, async ({ sessionId }, services) => {
      const { exerciseNotes, value } = await services.getWorkout(sessionId);

      return asJson(
        await namedWorkout(
          ctx,
          requireFound(value, sessionNotFound(sessionId)),
          exerciseNotes
        )
      );
    })
  );

  server.registerTool(
    "list_workout_sessions",
    {
      annotations: READ_ONLY,
      description:
        "Lists the user's workout sessions, newest first, with the names of the routine each was started from and its plan, and how many sets were logged. Filter by status to find an in-progress session to resume. Returns `total` and `hasMore`; an offset past the end returns an empty page. Use get_workout_session for the sets.",
      inputSchema: {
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
          .describe("Number of sessions to skip, for pagination."),
        status: z
          .enum(["all", "in_progress", "finished"])
          .default("all")
          .describe("`in_progress` = not finished yet."),
      },
      title: "List workout sessions",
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
        sessions: workouts,
        total,
      });
    })
  );
};

const sessionInProgress = (sessionId: string, routineName: string | null) => {
  const open =
    routineName === null
      ? `Workout session ${sessionId} is already in progress`
      : `A workout session of routine "${routineName}" is already in progress (session ${sessionId})`;

  return `${open}: a user has at most one open workout session. Finish it with finish_workout_session (or delete_workout_session) before starting another.`;
};

const registerSessionWriteTools = (server: McpServer, ctx: ToolContext) => {
  server.registerTool(
    "start_workout_session",
    {
      annotations: {
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
        readOnlyHint: false,
      },
      description: `Starts a workout session from one of the routines of the user's plans (ids from get_plan / list_plans): the routine's exercises and recommended sets are copied into the session. A user has at most one unfinished session: if it's this routine's, that session is returned instead (\`resumed: true\`); if it's another routine's, the start fails naming that routine, and nothing is written (finish or delete it first). Returns \`{ resumed, session }\`, the session as get_workout_session shows it; its set ids are what log_set and remove_set_from_workout_session need. Call finish_workout_session when done. ${OLD_EXERCISE_NOTE_NOTE}`,
      // strict: an old `workoutId` is refused, never stripped (ADR 0029)
      inputSchema: z.strictObject({
        routineId: routineIdSchema,
      }),
      title: "Start workout session",
    },
    withServices(ctx, async ({ routineId }, services) => {
      const { exerciseNotes, value: result } =
        await services.startWorkout(routineId);

      if (result.status === "not_found") {
        throw new ToolError(routineNotFound(routineId));
      }

      if (result.status === "workout_in_progress") {
        throw new ToolError(
          sessionInProgress(result.workoutId, result.routineName)
        );
      }

      const { resumed, workout } = result;

      return asJson({
        resumed,
        session: await namedWorkout(ctx, workout, exerciseNotes),
      });
    })
  );

  server.registerTool(
    "remove_set_from_workout_session",
    {
      annotations: {
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
        readOnlyHint: false,
      },
      description:
        "Permanently removes one set, logged or not, from an open (in-progress) workout session; a finished session can't be changed. This cannot be undone; removing an unknown or already removed set is an error. The plan isn't changed, now or after the session is finished. The other sets keep their ids and their `order`, so a removed set leaves a gap in `order`: count sets by position.",
      inputSchema: { setId: sessionSetIdSchema },
      title: "Remove set from workout session",
    },
    withServices(ctx, async ({ setId }, services) => {
      const result = await services.removeSetFromWorkout(setId);

      if (result.status === "not_found") {
        throw new ToolError(setNotFound(setId));
      }

      if (result.status === "workout_finished") {
        throw new ToolError(
          `Workout session ${result.workoutId} was finished at ${result.finishedAt}; its sets can no longer be removed.`
        );
      }

      return asJson({ removed: true, setId });
    })
  );

  server.registerTool(
    "finish_workout_session",
    {
      annotations: {
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
        readOnlyHint: false,
      },
      description: `Marks an in-progress workout session as finished and moves its routine to the end of the plan's rotation, so the next routine comes up (\`rotated: true\`). Rotation is skipped (\`rotated: false\`) when the session's routine no longer exists, e.g. after update_plan replaced the routines. Calling it on an already finished session changes nothing (\`alreadyFinished: true\`). Returns \`{ alreadyFinished, rotated, session }\`, the session as get_workout_session shows it. ${OLD_EXERCISE_NOTE_NOTE}`,
      inputSchema: { sessionId: sessionIdSchema },
      title: "Finish workout session",
    },
    withServices(ctx, async ({ sessionId }, services) => {
      const { exerciseNotes, value: result } =
        await services.finishWorkout(sessionId);

      if (result.status === "not_found") {
        throw new ToolError(sessionNotFound(sessionId));
      }

      const { alreadyFinished, rotated, workout } = result;

      return asJson({
        alreadyFinished,
        rotated,
        session: await namedWorkout(ctx, workout, exerciseNotes),
      });
    })
  );

  server.registerTool(
    "delete_workout_session",
    {
      annotations: {
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
        readOnlyHint: false,
      },
      description:
        "Permanently deletes a workout session and all of its logged sets (e.g. to discard a session started by mistake). This cannot be undone; deleting an unknown or already deleted session is an error.",
      inputSchema: { sessionId: sessionIdSchema },
      title: "Delete workout session",
    },
    withServices(ctx, async ({ sessionId }, services) => {
      if (!(await services.deleteWorkout(sessionId))) {
        throw new ToolError(sessionNotFound(sessionId));
      }

      return asJson({ deleted: true, sessionId });
    })
  );
};

export const registerOldSessionTools = (
  server: McpServer,
  ctx: ToolContext
) => {
  registerSessionReadTools(server, ctx);
  registerSessionWriteTools(server, ctx);
  registerSetNoteTool(server, ctx, {
    name: "set_workout_session_set_note",
    readTool: "get_workout_session",
    setIdName: "Session set id (workout_session_exercise_sets.id)",
    title: "Set workout session set note",
    training: "workout session",
  });
};
