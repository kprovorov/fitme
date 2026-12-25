/**
 * The two families of paths Workouts are served under until the old one is
 * removed (ADR 0036), for the suites that hold them to the same behaviour:
 * they differ in the two error codes, in the field an Exercise history entry
 * carries its Workout under and in what a message calls a Workout.
 */
export const workoutPaths = [
  {
    base: "/v1/workouts",
    exercises: "/v1/workout-exercises",
    finished: "workout_finished",
    historyField: "workout",
    inProgress: "workout_in_progress",
    noun: "Workout",
    sets: "/v1/workout-sets",
  },
  {
    base: "/v1/workout-sessions",
    exercises: "/v1/workout-session-exercises",
    finished: "session_finished",
    historyField: "session",
    inProgress: "session_in_progress",
    noun: "Workout Session",
    sets: "/v1/workout-session-sets",
  },
] as const;
