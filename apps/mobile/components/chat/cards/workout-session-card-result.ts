import { z } from "zod";

import type { WorkoutSessionHistoryRowEntry } from "~/components/views/workout-session-history-row";
import type {
  WorkoutSession,
  WorkoutSessionHistoryEntry,
} from "~/hooks/queries/workout-sessions";

export const WORKOUT_SESSION_CARD = "arnold-workout-session-card";

/**
 * What `show_workout` answers: the Workout's id. A result carrying a
 * `plan_id`, whatever it holds, is from before 2.11.0 and its `workout_id` a
 * Routine's, so it's never read as a Workout (ADR 0036).
 */
const ShownWorkout = z.object({
  plan_id: z.never().optional(),
  workout_id: z.string(),
});

/** What `show_workout_session` answered, the same card under its old name. */
const ShownWorkoutSession = z.object({ workout_session_id: z.string() });

/**
 * The Workout a `show_workout` result, or an older `show_workout_session`
 * one, names, or `null` when the result is neither (a malformed result draws
 * no card).
 */
export const shownWorkoutSessionId = (result: unknown): string | null => {
  const workout = ShownWorkout.safeParse(result);

  if (workout.success) {
    return workout.data.workout_id;
  }

  const session = ShownWorkoutSession.safeParse(result);

  return session.success ? session.data.workout_session_id : null;
};

/**
 * A Workout Session as History's row shows it, from its own read, by the
 * Public API's summary rules: a set counts once it's logged (`logged_at`),
 * and the volume is weight × reps over its sets with reps (a set without a
 * weight adding 0), in the session's unit,
 * with the Personal records History's read holds for it (none until read).
 */
export const historyEntryOf = (
  session: WorkoutSession,
  records: WorkoutSessionHistoryEntry["personal_records"]
): WorkoutSessionHistoryRowEntry => {
  const sets = session.exercises.flatMap((exercise) => exercise.sets);

  return {
    finished_at: session.finished_at,
    id: session.id,
    logged_set_count: sets.filter((set) => set.logged_at !== null).length,
    personal_records: records,
    routine: session.routine,
    started_at: session.started_at,
    volume: sets.reduce(
      (total, set) =>
        total + (set.weight_completed ?? 0) * (set.reps_completed ?? 0),
      0
    ),
  };
};
