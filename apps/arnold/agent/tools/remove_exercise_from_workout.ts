import { asUser } from "@fitme/db";
import { removeExerciseFromWorkout } from "@fitme/services/workout-edits";
import { defineTool } from "eve/tools";
import { z } from "zod";

import { requireConversationOwner } from "../lib/owner";
import { withheldForCard } from "../lib/tool-offer";

export const tool = defineTool({
  description:
    "Remove an exercise from a routine of the user's plan. Use get_active_plan to find the workout_exercise_id (the 'id' on each exercise of a routine in the plan, not the exercise_slug). This also removes all associated sets.",
  async execute({ workout_exercise_id }, ctx) {
    const userId = requireConversationOwner(ctx.session.auth);

    const removed = await asUser(
      userId,
      async (tx) =>
        await removeExerciseFromWorkout(tx, userId, workout_exercise_id)
    );

    // A re-run step repeats a removal that already committed
    return removed
      ? { success: true, workout_exercise_id }
      : {
          error:
            "Workout exercise not found: it doesn't exist or was already removed",
        };
  },
  inputSchema: z.object({
    workout_exercise_id: z
      .guid()
      .describe(
        "The ID of the routine's exercise to remove (the 'id' field on each exercise of a routine from get_active_plan)"
      ),
  }),
});

// A build that draws the Plan Proposal changes Plans only through it (ADR 0027).
export default withheldForCard("plan_proposal", tool);
