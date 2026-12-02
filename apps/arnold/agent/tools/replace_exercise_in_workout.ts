import { MAX_SETS_PER_EXERCISE } from "@fitme/core/limits";
import { asUser } from "@fitme/db";
import { replaceExerciseInWorkout } from "@fitme/services/workout-edits";
import { defineTool } from "eve/tools";
import { z } from "zod";

import { checkExerciseSlugs, exerciseSlugSchema } from "../lib/exercises";
import { requireConversationOwner } from "../lib/owner";
import { withheldForCard } from "../lib/tool-offer";
import { reportingEditErrors, setSchema } from "../lib/workout-edits";

export const tool = defineTool({
  description:
    "Swap one exercise for another in a routine of the user's plan and replace its sets with new rep/weight/rest recommendations suited to the new exercise. Use search_exercises to find the new_exercise_slug.",
  async execute({ new_exercise_slug, sets, workout_exercise_id }, ctx) {
    const userId = requireConversationOwner(ctx.session.auth);
    const refused = await checkExerciseSlugs([new_exercise_slug]);

    if (refused) {
      return refused;
    }

    return await reportingEditErrors(async () => {
      const replaced = await asUser(
        userId,
        async (tx) =>
          await replaceExerciseInWorkout(tx, userId, {
            newExerciseSlug: new_exercise_slug,
            sets,
            workoutExerciseId: workout_exercise_id,
          })
      );

      return replaced
        ? {
            new_exercise_slug,
            sets_replaced: sets.length,
            success: true,
            workout_exercise_id,
          }
        : { error: "Workout exercise not found" };
    });
  },
  inputSchema: z.object({
    new_exercise_slug: exerciseSlugSchema.describe(
      "The exercise_slug of the replacement exercise (from search_exercises)"
    ),
    sets: z
      .array(setSchema)
      .min(1)
      .max(MAX_SETS_PER_EXERCISE)
      .describe(
        "New sets configuration suited to the replacement exercise. Replaces all existing sets."
      ),
    workout_exercise_id: z
      .guid()
      .describe(
        "The ID of the routine's exercise to replace (the 'id' field on each exercise of a routine from get_active_plan)"
      ),
  }),
});

// A build that draws the Plan Proposal changes Plans only through it (ADR 0027).
export default withheldForCard("plan_proposal", tool);
