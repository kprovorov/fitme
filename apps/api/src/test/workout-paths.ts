/**
 * The two families of paths a Workout is served under until the old one is
 * removed (ADR 0036), for the suites that hold them to the same behaviour:
 * they differ in the two error codes and in what a message calls a Workout.
 */
export const workoutPaths = [
  {
    base: "/v1/workouts",
    finished: "workout_finished",
    inProgress: "workout_in_progress",
    noun: "Workout",
  },
  {
    base: "/v1/workout-sessions",
    finished: "session_finished",
    inProgress: "session_in_progress",
    noun: "Workout Session",
  },
] as const;
