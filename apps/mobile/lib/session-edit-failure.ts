import { ApiError, rateLimitedFor } from "@fitme/api-client";
import type { TFunction } from "i18next";

/**
 * Whether the API refused a write because its Workout is finished (a 409):
 * `workout_finished` from `/v1/workouts`, `session_finished` from the
 * `/v1/workout-session-exercises` and `/v1/workout-session-sets` paths the
 * app still replaces and removes an Exercise and writes a set through (ADR
 * 0036).
 */
export const isWorkoutFinishedRefusal = (error: ApiError): boolean =>
  error.code === "workout_finished" || error.code === "session_finished";

/** What to tell the User after a failed edit of the Workout Session's Exercises. */
export const sessionEditFailureMessage = (t: TFunction, error: unknown) => {
  if (error instanceof ApiError) {
    if (error.code === "library_unavailable") {
      return t("workoutSession.editFailed.libraryUnavailable");
    }

    if (isWorkoutFinishedRefusal(error)) {
      return t("workoutSession.editFailed.sessionFinished");
    }
  }

  const waitSeconds = rateLimitedFor(error);

  return waitSeconds === null
    ? t("workoutSession.editFailed.generic")
    : t("workoutSession.editFailed.rateLimited", { seconds: waitSeconds });
};
