import { z } from "zod";

export const WORKOUT_CARD = "arnold-workout-card";
export const WORKOUT_CARD_MORE = "arnold-workout-card-more";

/** What `show_workout` answers: the Workout's id and its Plan's. */
const ShownWorkout = z.object({ plan_id: z.string(), workout_id: z.string() });

export interface ShownWorkoutIds {
  planId: string;
  workoutId: string;
}

/**
 * The Workout a `show_workout` result names, or `null` when the result isn't
 * one (a malformed result draws no card).
 */
export const shownWorkoutIds = (result: unknown): ShownWorkoutIds | null => {
  const parsed = ShownWorkout.safeParse(result);

  return parsed.success
    ? { planId: parsed.data.plan_id, workoutId: parsed.data.workout_id }
    : null;
};
