import { z } from "zod";

import type { WorkoutSessionHistoryRowEntry } from "~/components/views/workout-session-history-row";
import type {
  WorkoutSession,
  WorkoutSessionHistoryEntry,
} from "~/hooks/queries/workout-sessions";

export const WORKOUT_SESSION_CARD = "arnold-workout-session-card";

/** What `show_workout_session` answers: the Workout Session's id. */
const ShownWorkoutSession = z.object({ workout_session_id: z.string() });

/**
 * The Workout Session a `show_workout_session` result names, or `null` when
 * the result isn't one (a malformed result draws no card).
 */
export const shownWorkoutSessionId = (result: unknown): string | null => {
  const parsed = ShownWorkoutSession.safeParse(result);

  return parsed.success ? parsed.data.workout_session_id : null;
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
    started_at: session.started_at,
    volume: sets.reduce(
      (total, set) =>
        total + (set.weight_completed ?? 0) * (set.reps_completed ?? 0),
      0
    ),
    workout: session.workout,
  };
};
