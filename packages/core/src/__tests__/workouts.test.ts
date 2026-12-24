import { describe, expect, it } from "vitest";

import {
  countUnloggedSets,
  isWorkoutFullyTracked,
  loggedExercises,
} from "../workouts";
import type { TrackableWorkout } from "../workouts";

const workout = (
  exercises: (number | null)[][],
  finished_at: string | null = null
): TrackableWorkout => ({
  exercises: exercises.map((reps) => ({
    sets: reps.map((reps_completed) => ({ reps_completed })),
  })),
  finished_at,
});

describe("workout tracking completeness", () => {
  it("returns true when every set of every exercise has reps", () => {
    expect(isWorkoutFullyTracked(workout([[10, 8], [12]]))).toBeTruthy();
  });

  it("returns false when the Workout has no exercises", () => {
    expect(isWorkoutFullyTracked(workout([]))).toBeFalsy();
  });

  it("returns false when an exercise has no sets", () => {
    expect(isWorkoutFullyTracked(workout([[10], []]))).toBeFalsy();
  });

  it("returns false when any set has null reps", () => {
    expect(isWorkoutFullyTracked(workout([[10, null], [12]]))).toBeFalsy();
  });

  it("treats zero reps as tracked", () => {
    expect(isWorkoutFullyTracked(workout([[0], [0, 5]]))).toBeTruthy();
  });

  it("is independent of exercise and set order", () => {
    // Later sets tracked before earlier ones still leave the Workout incomplete.
    expect(isWorkoutFullyTracked(workout([[null, 8], [12]]))).toBeFalsy();
    expect(isWorkoutFullyTracked(workout([[12], [8, null]]))).toBeFalsy();
    expect(isWorkoutFullyTracked(workout([[12], [8, 10]]))).toBeTruthy();
  });

  it("returns false for a finished Workout", () => {
    expect(
      isWorkoutFullyTracked(workout([[10], [12]], "2026-10-08T08:00:00Z"))
    ).toBeFalsy();
  });

  it("treats an undefined finish time as active", () => {
    expect(
      isWorkoutFullyTracked({
        exercises: [{ sets: [{ reps_completed: 1 }] }],
        finished_at: undefined,
      })
    ).toBeTruthy();
  });
});

describe("exercises with logged sets", () => {
  it("keeps only exercises with at least one logged set", () => {
    const squat = {
      name: "squat",
      sets: [{ reps_completed: 8 }, { reps_completed: null }],
    };

    const bench = { name: "bench", sets: [{ reps_completed: null }] };
    const plank = { name: "plank", sets: [] };

    expect(loggedExercises([squat, bench, plank])).toStrictEqual([squat]);
  });

  it("counts zero reps as logged", () => {
    const pullUp = { sets: [{ reps_completed: 0 }] };

    expect(loggedExercises([pullUp])).toStrictEqual([pullUp]);
  });
});

describe("unlogged set count", () => {
  it("counts every set without reps across exercises", () => {
    expect(
      countUnloggedSets(
        workout([
          [60, 65, null],
          [null, null, null],
        ])
      )
    ).toBe(4);
  });

  it("returns zero when every set is logged", () => {
    expect(countUnloggedSets(workout([[0], [8, 8]]))).toBe(0);
  });
});
