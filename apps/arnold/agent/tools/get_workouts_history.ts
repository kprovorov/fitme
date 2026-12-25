import { asUser } from "@fitme/db";
import { listExerciseNotes } from "@fitme/services/exercise-notes";
import { listWorkoutHistory } from "@fitme/services/workouts";
import { defineTool } from "eve/tools";
import { z } from "zod";

import { appLanguage } from "../lib/client-context";
import { withExerciseDetails } from "../lib/exercises";
import { requireConversationOwner } from "../lib/owner";
import { shownWorkout } from "../lib/workouts";

export default defineTool({
  description:
    "Get the user's recent completed workout sessions, each with the routine it was started from (null once that routine is gone), its exercises and actual sets performed: each set's id, logged values, targets and note (null for none), and each exercise with the user's exercise note (exercise_note, null for none). Use this to analyze progress, spot patterns, or give personalized advice.",
  async execute({ limit }, ctx) {
    const userId = requireConversationOwner(ctx.session.auth);

    const { history, notes } = await asUser(userId, async (tx) => {
      const workouts = await listWorkoutHistory(tx, { limit });

      return {
        history: workouts,
        notes: workouts.length > 0 ? await listExerciseNotes(tx, userId) : [],
      };
    });

    const named = await withExerciseDetails(
      history.map(({ exercises }) => exercises),
      appLanguage(ctx.messages),
      notes
    );

    return history.map((workout, index) => shownWorkout(workout, named[index]));
  },
  inputSchema: z.object({
    limit: z
      .number()
      .int()
      .min(1)
      .max(20)
      .default(10)
      .describe("Number of recent sessions to fetch (default 10, max 20)"),
  }),
});
