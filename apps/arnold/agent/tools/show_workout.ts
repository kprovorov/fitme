import { defineTool } from "eve/tools";
import { z } from "zod";

import { requireConversationOwner } from "../lib/owner";
import { findLiveRoutine } from "../lib/routines";
import { offeredForCard } from "../lib/tool-offer";

/**
 * The Workout card (ADR 0027): checks the Workout is in one of the User's
 * live Plans and answers its id and its Plan's id; the app reads and draws
 * it, with Start or Continue. Writes nothing. A refusal is a thrown tool
 * error, never an `{ error }` result. Offered to a build that announces
 * `workout`, until installed builds doing so are cut off; a build that
 * announces `routine` gets `show_routine` instead (ADR 0029).
 */
export const tool = defineTool({
  description:
    "Show the user one workout of their plans as a card in the chat, with its exercises and a Start (or Continue) button, opening the workout on tap. Pass a workout id from get_active_plan or get_plans; the card shows the workout as it is now, so don't repeat its exercises in your answer.",
  async execute({ workout_id }, ctx) {
    const userId = requireConversationOwner(ctx.session.auth);
    const found = await findLiveRoutine(userId, workout_id);

    if (!found) {
      throw new Error(
        `No workout ${workout_id} in the user's plans: it doesn't exist, was removed or its plan was deleted. Read get_active_plan or get_plans for the current workout ids.`
      );
    }

    return { plan_id: found.planId, workout_id: found.routineId };
  },
  inputSchema: z.object({
    workout_id: z.guid().describe("The id of the workout to show"),
  }),
});

export default offeredForCard("workout", tool);
