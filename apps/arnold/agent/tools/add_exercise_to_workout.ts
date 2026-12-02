import { MAX_SETS_PER_EXERCISE } from "@fitme/core/limits";
import { asUser } from "@fitme/db";
import { addExerciseToWorkout } from "@fitme/services/workout-edits";
import { defineTool } from "eve/tools";
import { z } from "zod";

import { checkExerciseSlugs, exerciseSlugSchema } from "../lib/exercises";
import { requireConversationOwner } from "../lib/owner";
import { requestKey } from "../lib/request-key";
import { withheldForCard } from "../lib/tool-offer";
import { reportingEditErrors, setSchema } from "../lib/workout-edits";

export const tool = defineTool({
  description:
    "Add an exercise to a specific routine (a training day) of the user's plan. Use search_exercises first to find a valid exercise_slug. Provide initial sets with rep, weight, and rest recommendations.",
  async execute(input, ctx) {
    const userId = requireConversationOwner(ctx.session.auth);
    const { exercise_slug, sets, workout_id } = input;
    const refused = await checkExerciseSlugs([exercise_slug]);

    if (refused) {
      return refused;
    }

    return await reportingEditErrors(async () => {
      const added = await asUser(
        userId,
        async (tx) =>
          await addExerciseToWorkout(tx, userId, {
            exerciseSlug: exercise_slug,
            requestKey: requestKey(ctx, input),
            sets,
            workoutId: workout_id,
          })
      );

      return added
        ? {
            sets_added: added.setsAdded,
            success: true,
            workout_exercise_id: added.id,
          }
        : { error: "Workout not found" };
    });
  },
  inputSchema: z.object({
    exercise_slug: exerciseSlugSchema.describe(
      "The exercise_slug of the exercise to add (from search_exercises)"
    ),
    sets: z
      .array(setSchema)
      .min(1)
      .max(MAX_SETS_PER_EXERCISE)
      .describe("Initial sets configuration for this exercise"),
    workout_id: z
      .guid()
      .describe(
        "The ID of the routine to add the exercise to, from get_active_plan"
      ),
  }),
});

// A build that draws the Plan Proposal changes Plans only through it (ADR 0027).
export default withheldForCard("plan_proposal", tool);
