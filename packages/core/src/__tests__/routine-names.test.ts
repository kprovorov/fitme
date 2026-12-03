import { describe, expect, expectTypeOf, it } from "vitest";

import type { CoverRoutine } from "../covers";
import * as core from "../index";
import {
  MAX_EXERCISES_PER_ROUTINE,
  MAX_ROUTINES_PER_PLAN,
  MAX_WORKOUT_DURATION_MINUTES,
} from "../limits";
import type {
  Plan,
  PlanData,
  Routine,
  RoutineData,
  RoutineExercise,
  RoutineExerciseSet,
  WorkoutSession,
} from "../models";

describe("Routine limits", () => {
  it("caps a Plan at 14 Routines and a Routine at 30 Exercises", () => {
    expect(MAX_ROUTINES_PER_PLAN).toBe(14);
    expect(MAX_EXERCISES_PER_ROUTINE).toBe(30);
  });

  it("keeps the Workout duration limit's name", () => {
    expect(MAX_WORKOUT_DURATION_MINUTES).toBe(600);
    expect(core.MAX_WORKOUT_DURATION_MINUTES).toBe(600);
  });

  it("are exported from the package root under the Routine names alone", () => {
    expect(core.MAX_ROUTINES_PER_PLAN).toBe(MAX_ROUTINES_PER_PLAN);
    expect(core.MAX_EXERCISES_PER_ROUTINE).toBe(MAX_EXERCISES_PER_ROUTINE);
    expect(Object.keys(core)).not.toContain("MAX_WORKOUTS_PER_PLAN");
    expect(Object.keys(core)).not.toContain("MAX_EXERCISES_PER_WORKOUT");
  });
});

describe("Routine types", () => {
  it("are what a Plan and a Workout Session hold", () => {
    expectTypeOf<Plan["workouts"]>().toEqualTypeOf<Routine[]>();
    expectTypeOf<PlanData["workouts"]>().toEqualTypeOf<RoutineData[]>();
    expectTypeOf<WorkoutSession["workout"]>().toEqualTypeOf<Routine | null>();
    expectTypeOf<Routine["exercises"]>().toEqualTypeOf<RoutineExercise[]>();
    expectTypeOf<RoutineExercise["sets"]>().toEqualTypeOf<
      RoutineExerciseSet[]
    >();
  });

  it("are exported from the package root", () => {
    expectTypeOf<core.Routine>().toEqualTypeOf<Routine>();
    expectTypeOf<core.RoutineExercise>().toEqualTypeOf<RoutineExercise>();
    expectTypeOf<core.CoverRoutine>().toEqualTypeOf<CoverRoutine>();
  });

  it("have no Workout-named twin left", () => {
    // @ts-expect-error: the old name of `Routine` is gone (ADR 0029)
    expectTypeOf<core.Workout>().not.toBeNever();
    // @ts-expect-error: the old name of `RoutineExercise` is gone
    expectTypeOf<core.WorkoutExercise>().not.toBeNever();
    // @ts-expect-error: the old name of `RoutineExerciseSet` is gone
    expectTypeOf<core.WorkoutExerciseSet>().not.toBeNever();
    // @ts-expect-error: the old name of `RoutineData` is gone
    expectTypeOf<core.WorkoutData>().not.toBeNever();
    // @ts-expect-error: the old name of `RoutineExerciseData` is gone
    expectTypeOf<core.WorkoutExerciseData>().not.toBeNever();
    // @ts-expect-error: the old name of `RoutineExerciseSetData` is gone
    expectTypeOf<core.WorkoutExerciseSetData>().not.toBeNever();
    // @ts-expect-error: the old name of `RoutineExerciseInput` is gone
    expectTypeOf<core.WorkoutExerciseInput>().not.toBeNever();
    // @ts-expect-error: the old name of `RoutineExerciseSetInput` is gone
    expectTypeOf<core.WorkoutExerciseSetInput>().not.toBeNever();
    // @ts-expect-error: the old name of `CoverRoutine` is gone
    expectTypeOf<core.CoverWorkout>().not.toBeNever();
  });
});
