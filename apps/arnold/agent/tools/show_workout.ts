import { defineTool } from "eve/tools";
import { z } from "zod";

import { offeredForCard } from "../lib/tool-offer";
import { findWorkoutId } from "../lib/workouts";

/**
 * The Workout card (ADR 0027, ADR 0036): checks the Workout is the User's and
 * answers its id; the app reads and draws it. Writes nothing. A refusal is a
 * thrown tool error, never an `{ error }` result. Never answer a `plan_id`
 * here: before ADR 0029 this name showed a Routine and answered
 * `{ plan_id, workout_id }`, which is how the app tells the two apart in a
 * saved Conversation.
 */
export const tool = defineTool({
  description:
    "Show the user one of their workouts as a card in the chat, with its date, duration, sets, volume and personal records, opening its summary on tap. Pass a workout id from get_workouts_history or get_open_workout; the card shows the workout as it is now, so don't repeat its numbers in your answer.",
  async execute({ workout_id }, ctx) {
    const id = await findWorkoutId(ctx, workout_id);

    if (id === null) {
      throw new Error(
        `No workout ${workout_id} for the user: it doesn't exist or was deleted. Read get_workouts_history for the current workout ids.`
      );
    }

    return { workout_id: id };
  },
  inputSchema: z.object({
    workout_id: z.guid().describe("The id of the workout to show"),
  }),
});

export default offeredForCard("workout", tool);
