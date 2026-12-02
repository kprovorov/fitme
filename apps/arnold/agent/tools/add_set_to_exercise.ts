import { MAX_REPS, MAX_REST_SECONDS, MAX_WEIGHT } from "@fitme/core/limits";
import { asUser } from "@fitme/db";
import { addSetToExercise } from "@fitme/services/workout-edits";
import { defineTool } from "eve/tools";
import { z } from "zod";

import { requireConversationOwner } from "../lib/owner";
import { requestKey } from "../lib/request-key";
import { withheldForCard } from "../lib/tool-offer";
import { reportingEditErrors } from "../lib/workout-edits";

export const tool = defineTool({
  description:
    "Add a new set to an existing exercise of a routine in the user's plan. The set is appended after all current sets. Find workout_exercise_id via get_active_plan: the 'id' of the exercise in its routine.",
  async execute(input, ctx) {
    const userId = requireConversationOwner(ctx.session.auth);
    const { workout_exercise_id, ...set } = input;

    return await reportingEditErrors(async () => {
      const added = await asUser(
        userId,
        async (tx) =>
          await addSetToExercise(tx, userId, {
            requestKey: requestKey(ctx, input),
            set,
            workoutExerciseId: workout_exercise_id,
          })
      );

      return added
        ? { order: added.order, set_id: added.id, success: true }
        : { error: "Workout exercise not found" };
    });
  },
  // Not setSchema: ai-agent described these fields differently here
  inputSchema: z.object({
    reps_recommended: z
      .number()
      .int()
      .min(1)
      .max(MAX_REPS)
      .describe("Recommended reps for the new set"),
    rest_recommended: z
      .number()
      .int()
      .min(0)
      .max(MAX_REST_SECONDS)
      .describe("Recommended rest time in seconds after this set"),
    weight_recommended: z
      .number()
      .min(0)
      .max(MAX_WEIGHT)
      .describe("Recommended weight for the new set in the user's unit system"),
    workout_exercise_id: z
      .guid()
      .describe(
        "The ID of the routine's exercise to add a set to (the 'id' field on each exercise of a routine from get_active_plan)"
      ),
  }),
});

// A build that draws the Plan Proposal changes Plans only through it (ADR 0027).
export default withheldForCard("plan_proposal", tool);
