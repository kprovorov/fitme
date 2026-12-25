import { z } from "zod";

export const ROUTINE_CARD = "arnold-routine-card";
export const ROUTINE_CARD_MORE = "arnold-routine-card-more";

/** What `show_routine` answers: the Routine's id and its Plan's. */
const ShownRoutine = z.object({ plan_id: z.string(), routine_id: z.string() });

/**
 * What `show_workout` answered, the same card under its old name (ADR 0029):
 * a Conversation saved before 2.11.0 still holds it. Its `plan_id` is what
 * tells it from a Workout's result, which has the same name now (ADR 0036).
 */
const ShownWorkout = z.object({ plan_id: z.string(), workout_id: z.string() });

export interface ShownRoutineIds {
  planId: string;
  routineId: string;
}

/**
 * The Routine a `show_routine` result, or an older `show_workout` one, names,
 * or `null` when the result is neither (a malformed result draws no card).
 */
export const shownRoutineIds = (result: unknown): ShownRoutineIds | null => {
  const routine = ShownRoutine.safeParse(result);

  if (routine.success) {
    return { planId: routine.data.plan_id, routineId: routine.data.routine_id };
  }

  const workout = ShownWorkout.safeParse(result);

  return workout.success
    ? { planId: workout.data.plan_id, routineId: workout.data.workout_id }
    : null;
};
