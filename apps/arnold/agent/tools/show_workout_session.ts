import { defineTool } from "eve/tools";
import { z } from "zod";

import { offeredUnderOldName } from "../lib/tool-offer";
import { requireWorkoutId } from "../lib/workouts";

/**
 * The Workout card (ADR 0027) under its old name, `show_workout` for the
 * builds before it: checks the Workout is the User's and answers its id; the
 * app reads and draws it. Writes nothing. A refusal is a thrown tool error,
 * never an `{ error }` result.
 */
export const tool = defineTool({
  description:
    "Show the user one of their workouts as a card in the chat, with its date, duration, sets, volume and personal records, opening its summary on tap. Pass a workout id from get_workouts_history or get_open_workout_session; the card shows the workout as it is now, so don't repeat its numbers in your answer.",
  async execute({ workout_session_id }, ctx) {
    return {
      workout_session_id: await requireWorkoutId(ctx, workout_session_id),
    };
  },
  inputSchema: z.object({
    workout_session_id: z.guid().describe("The id of the workout to show"),
  }),
});

export default offeredUnderOldName(tool, { card: "workout_session" });
