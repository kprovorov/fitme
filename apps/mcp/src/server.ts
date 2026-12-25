import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

import type { ToolContext } from "./context.js";
import { registerCatalogTools } from "./tools/catalog.js";
import { registerExerciseTools } from "./tools/exercises.js";
import { registerNoteTools } from "./tools/notes.js";
import { registerPlanTools } from "./tools/plans.js";
import { registerProfileTools } from "./tools/profile.js";
import { registerOldSessionTools } from "./tools/sessions.js";
import { registerWorkoutTools } from "./tools/workouts.js";

export const SERVER_NAME = "fitme";
export const SERVER_VERSION = "0.4.0";

const INSTRUCTIONS = `Fitme is a strength-training app. Catalog tools describe muscle groups and plan options; every other tool acts on the signed-in user's own data.
A plan's training days are its routines; a workout is the training the user does from one.
Typical flow: get_profile (units) -> list_exercises -> create_plan -> get_plan -> start_workout(routineId) -> log_set(setId, ...) for each set -> finish_workout.
Seven workout tools are also listed under their earlier names, where a workout is called a workout session: \`workoutId\` is \`sessionId\` (the same id), and \`workout\` / \`workouts\` in an answer are \`session\` / \`sessions\`. The pairs: delete_workout_session is delete_workout, finish_workout_session is finish_workout, get_workout_session is get_workout, list_workout_sessions is list_workouts, remove_set_from_workout_session is remove_set_from_workout, set_workout_session_set_note is set_workout_set_note, start_workout_session is start_workout. Each pair is one tool acting on the same workouts, so call only one of the two, never both: use the new name, or the earlier one if it's the only one you have.
Exercises come from the Fitme Library and are referred to by their Exercise slug (\`exercise_slug\`, e.g. barbell-back-squat), as list_exercises returns it.
Weights are in the user's unit (kg for metric, lbs for us/uk) and are never converted.`;

export interface CreateMcpServerOptions {
  /** The request's caller; the HTTP layer builds it from a verified token. */
  context: ToolContext;
}

/**
 * Builds a fresh MCP server. The HTTP transport runs stateless, so a new
 * instance is created for every request, carrying that request's caller.
 */
export const createMcpServer = ({
  context: ctx,
}: CreateMcpServerOptions): McpServer => {
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    { instructions: INSTRUCTIONS }
  );

  registerCatalogTools(server, { name: SERVER_NAME, version: SERVER_VERSION });
  registerExerciseTools(server, ctx);
  registerNoteTools(server, ctx);
  registerPlanTools(server, ctx);
  registerWorkoutTools(server, ctx);
  registerOldSessionTools(server, ctx);
  registerProfileTools(server, ctx);

  return server;
};
