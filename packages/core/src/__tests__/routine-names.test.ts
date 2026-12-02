import { describe, expect, expectTypeOf, it } from "vitest";

import type { CoverRoutine, CoverWorkout } from "../covers";
import * as core from "../index";
import {
  MAX_EXERCISES_PER_ROUTINE,
  MAX_EXERCISES_PER_WORKOUT,
  MAX_ROUTINES_PER_PLAN,
  MAX_WORKOUT_DURATION_MINUTES,
  MAX_WORKOUTS_PER_PLAN,
} from "../limits";
import type {
  Plan,
  PlanData,
  Routine,
  RoutineData,
  RoutineExercise,
  RoutineExerciseData,
  RoutineExerciseInput,
  RoutineExerciseSet,
  RoutineExerciseSetData,
  RoutineExerciseSetInput,
  Workout,
  WorkoutData,
  WorkoutExercise,
  WorkoutExerciseData,
  WorkoutExerciseInput,
  WorkoutExerciseSet,
  WorkoutExerciseSetData,
  WorkoutExerciseSetInput,
  WorkoutSession,
} from "../models";

describe("Routine limits", () => {
  it("caps a Plan at 14 Routines and a Routine at 30 Exercises", () => {
    expect(MAX_ROUTINES_PER_PLAN).toBe(14);
    expect(MAX_EXERCISES_PER_ROUTINE).toBe(30);
  });

  it("keeps the old names with the same values", () => {
    expect(MAX_WORKOUTS_PER_PLAN).toBe(MAX_ROUTINES_PER_PLAN);
    expect(MAX_EXERCISES_PER_WORKOUT).toBe(MAX_EXERCISES_PER_ROUTINE);
  });

  it("keeps the Workout duration limit's name", () => {
    expect(MAX_WORKOUT_DURATION_MINUTES).toBe(600);
  });

  it("exports both names from the package root", () => {
    expect(core.MAX_ROUTINES_PER_PLAN).toBe(MAX_ROUTINES_PER_PLAN);
    expect(core.MAX_EXERCISES_PER_ROUTINE).toBe(MAX_EXERCISES_PER_ROUTINE);
    expect(core.MAX_WORKOUTS_PER_PLAN).toBe(MAX_ROUTINES_PER_PLAN);
    expect(core.MAX_EXERCISES_PER_WORKOUT).toBe(MAX_EXERCISES_PER_ROUTINE);
  });
});

describe("Routine types", () => {
  it("are the old Workout types under their new names", () => {
    expectTypeOf<Workout>().toEqualTypeOf<Routine>();
    expectTypeOf<WorkoutExercise>().toEqualTypeOf<RoutineExercise>();
    expectTypeOf<WorkoutExerciseSet>().toEqualTypeOf<RoutineExerciseSet>();
    expectTypeOf<WorkoutData>().toEqualTypeOf<RoutineData>();
    expectTypeOf<WorkoutExerciseData>().toEqualTypeOf<RoutineExerciseData>();
    expectTypeOf<WorkoutExerciseSetData>().toEqualTypeOf<RoutineExerciseSetData>();
    expectTypeOf<WorkoutExerciseInput>().toEqualTypeOf<RoutineExerciseInput>();
    expectTypeOf<WorkoutExerciseSetInput>().toEqualTypeOf<RoutineExerciseSetInput>();
    expectTypeOf<CoverWorkout>().toEqualTypeOf<CoverRoutine>();
  });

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
});
