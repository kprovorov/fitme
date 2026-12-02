import { defineTool } from "eve/tools";
import { z } from "zod";

import { requireConversationOwner } from "../lib/owner";
import { findLiveRoutine } from "../lib/routines";
import { offeredForCard } from "../lib/tool-offer";

/**
 * The Routine card (ADR 0029, the Workout card under its new name): checks
 * the Routine is in one of the User's live Plans and answers its id and its
 * Plan's id; the app reads and draws it, with Start or Continue. Writes
 * nothing. A refusal is a thrown tool error, never an `{ error }` result.
 * Offered to a build that announces `routine`; one that announces `workout`
 * keeps `show_workout`.
 */
export const tool = defineTool({
  description:
    "Show the user one routine of their plans (a training day of a plan) as a card in the chat, with its exercises and a Start (or Continue) button, opening the routine on tap. Pass a routine id: the id of one of a plan's workouts from get_active_plan or get_plans. The card shows the routine as it is now, so don't repeat its exercises in your answer.",
  async execute({ routine_id }, ctx) {
    const userId = requireConversationOwner(ctx.session.auth);
    const found = await findLiveRoutine(userId, routine_id);

    if (!found) {
      throw new Error(
        `No routine ${routine_id} in the user's plans: it doesn't exist, was removed or its plan was deleted. Read get_active_plan or get_plans for the current ids of the plans' workouts.`
      );
    }

    return { plan_id: found.planId, routine_id: found.routineId };
  },
  inputSchema: z.object({
    routine_id: z
      .guid()
      .describe(
        "The id of the routine to show: the id of one of a plan's workouts"
      ),
  }),
});

export default offeredForCard("routine", tool);
