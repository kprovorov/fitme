import { McpServer } from "@modelcontextprotocol/server";
import type { ProtocolEra } from "@modelcontextprotocol/server";

import type { ToolContext } from "./context.js";
import { answerAsBefore } from "./older-clients.js";
import { registerCatalogTools } from "./tools/catalog.js";
import { registerExerciseTools } from "./tools/exercises.js";
import { registerNoteTools } from "./tools/notes.js";
import { registerPlanTools } from "./tools/plans.js";
import { registerProfileTools } from "./tools/profile.js";
import { registerWorkoutTools } from "./tools/workouts.js";

export const SERVER_NAME = "fitme";
export const SERVER_VERSION = "0.5.0";

const INSTRUCTIONS = `Fitme is a strength-training app. Catalog tools describe muscle groups and plan options; every other tool acts on the signed-in user's own data.
A plan's training days are its routines; a workout is the training the user does from one.
Typical flow: get_profile (units) -> list_exercises -> create_plan -> get_plan -> start_workout(routineId) -> log_set(setId, ...) for each set -> finish_workout.
Exercises come from the Fitme Library and are referred to by their Exercise slug (\`exercise_slug\`, e.g. barbell-back-squat), as list_exercises returns it.
Weights are in the user's unit (kg for metric, lbs for us/uk) and are never converted.`;

export interface CreateMcpServerOptions {
  /** The request's caller; the HTTP layer builds it from a verified token. */
  context: ToolContext;
  /**
   * The client's kind: `modern` for protocol 2026-07-28, `legacy` (the
   * default) for the versions before it. Both get the same tools.
   */
  era?: ProtocolEra;
}

/**
 * Builds a fresh MCP server. The HTTP endpoint is stateless, so a new
 * instance is created for every request, carrying that request's caller.
 */
export const createMcpServer = ({
  context: ctx,
  era = "legacy",
}: CreateMcpServerOptions): McpServer => {
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    {
      // The tools never change while the server runs, which a 2026-07-28
      // client is told, so it never asks for a stream of changes. An older
      // client can't open one (a GET is a 405), and keeps the answer it had
      capabilities: { tools: { listChanged: era === "legacy" } },
      instructions: INSTRUCTIONS,
    }
  );

  if (era === "legacy") {
    answerAsBefore(server);
  }

  registerCatalogTools(server, { name: SERVER_NAME, version: SERVER_VERSION });
  registerExerciseTools(server, ctx);
  registerNoteTools(server, ctx);
  registerPlanTools(server, ctx);
  registerWorkoutTools(server, ctx);
  registerProfileTools(server, ctx);

  return server;
};
