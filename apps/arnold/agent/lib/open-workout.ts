import { asUser } from "@fitme/db";
import { listExerciseNotes } from "@fitme/services/exercise-notes";
import { getWorkout, listWorkouts } from "@fitme/services/workouts";
import type { ToolContext } from "eve/tools";

import { appLanguage } from "./client-context";
import { withExerciseDetails } from "./exercises";
import { requireConversationOwner } from "./owner";
import { shownWorkout } from "./workouts";

/**
 * What `get_open_workout` answers, under its old name too (ADR 0036): the
 * owner's open Workout in full, or an `{ error }` when none is open.
 */
export const readOpenWorkout = async (ctx: ToolContext) => {
  const userId = requireConversationOwner(ctx.session.auth);

  const { notes, workout } = await asUser(userId, async (tx) => {
    // A User has at most one open Workout (ADR 0013).
    const {
      workouts: [open],
    } = await listWorkouts(tx, {
      limit: 1,
      offset: 0,
      status: "in_progress",
    });

    const detail = open ? await getWorkout(tx, open.id) : null;

    return {
      notes: detail ? await listExerciseNotes(tx, userId) : [],
      workout: detail,
    };
  });

  // Finished or discarded between the two reads (READ COMMITTED) is not open.
  if (workout?.status !== "in_progress") {
    return { error: "No workout is open" };
  }

  const [exercises] = await withExerciseDetails(
    [workout.exercises],
    appLanguage(ctx.messages),
    notes
  );

  return shownWorkout(workout, exercises);
};
