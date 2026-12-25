import { ApiError, rateLimitedFor } from "@fitme/api-client";
import type { TFunction } from "i18next";

/** Whether the API refused a write because its Workout is finished (a 409). */
export const isWorkoutFinishedRefusal = (error: ApiError): boolean =>
  error.code === "workout_finished";

/** What to tell the User after a failed edit of the Workout Session's Exercises. */
export const sessionEditFailureMessage = (t: TFunction, error: unknown) => {
  if (error instanceof ApiError) {
    if (error.code === "library_unavailable") {
      return t("workout.editFailed.libraryUnavailable");
    }

    if (isWorkoutFinishedRefusal(error)) {
      return t("workout.editFailed.workoutFinished");
    }
  }

  const waitSeconds = rateLimitedFor(error);

  return waitSeconds === null
    ? t("workout.editFailed.generic")
    : t("workout.editFailed.rateLimited", { seconds: waitSeconds });
};
