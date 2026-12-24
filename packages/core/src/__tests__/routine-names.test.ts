import { describe, expect, expectTypeOf, it } from "vitest";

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
  Workout,
  WorkoutExercise,
  WorkoutExerciseSet,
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
  it("are what a Plan and a Workout hold", () => {
    expectTypeOf<Plan["routines"]>().toEqualTypeOf<Routine[]>();
    expectTypeOf<PlanData["routines"]>().toEqualTypeOf<RoutineData[]>();
    expectTypeOf<Workout["routine"]>().toEqualTypeOf<Routine | null>();
    expectTypeOf<Workout["routine_id"]>().toEqualTypeOf<string | null>();
    expectTypeOf<Routine["exercises"]>().toEqualTypeOf<RoutineExercise[]>();
    expectTypeOf<RoutineExercise["routine"]>().toEqualTypeOf<Routine>();
    expectTypeOf<RoutineExercise["routine_id"]>().toEqualTypeOf<string>();
    expectTypeOf<RoutineExercise["sets"]>().toEqualTypeOf<
      RoutineExerciseSet[]
    >();
    expectTypeOf<
      RoutineExerciseSet["routine_exercise_id"]
    >().toEqualTypeOf<string>();
  });

  it("have no field under its old Workout name", () => {
    expectTypeOf<Plan>().not.toHaveProperty("workouts");
    expectTypeOf<PlanData>().not.toHaveProperty("workouts");
    expectTypeOf<Workout>().not.toHaveProperty("workout");
    expectTypeOf<Workout>().not.toHaveProperty("workout_id");
    expectTypeOf<RoutineExercise>().not.toHaveProperty("workout");
    expectTypeOf<RoutineExercise>().not.toHaveProperty("workout_id");
    expectTypeOf<RoutineExerciseSet>().not.toHaveProperty(
      "workout_exercise_id"
    );
  });

  it("are exported from the package root", () => {
    expectTypeOf<core.Routine>().toEqualTypeOf<Routine>();
    expectTypeOf<core.RoutineExercise>().toEqualTypeOf<RoutineExercise>();
  });

  it("have no Workout-named twin left", () => {
    // @ts-expect-error: the old name of `RoutineData` is gone (ADR 0029)
    expectTypeOf<core.WorkoutData>().not.toBeNever();
    // @ts-expect-error: the old name of `RoutineExerciseData` is gone
    expectTypeOf<core.WorkoutExerciseData>().not.toBeNever();
    // @ts-expect-error: the old name of `RoutineExerciseSetData` is gone
    expectTypeOf<core.WorkoutExerciseSetData>().not.toBeNever();
    // @ts-expect-error: the old name of `RoutineExerciseInput` is gone
    expectTypeOf<core.WorkoutExerciseInput>().not.toBeNever();
    // @ts-expect-error: the old name of `RoutineExerciseSetInput` is gone
    expectTypeOf<core.WorkoutExerciseSetInput>().not.toBeNever();
  });
});

describe("Workout types", () => {
  it("are the training, while a Routine is the Plan's day", () => {
    expectTypeOf<Workout>().toHaveProperty("started_at");
    expectTypeOf<Workout>().toHaveProperty("finished_at");
    expectTypeOf<Routine>().not.toHaveProperty("started_at");
    expectTypeOf<Routine>().not.toHaveProperty("finished_at");

    expectTypeOf<WorkoutExerciseSet>().toHaveProperty("reps_completed");
    expectTypeOf<WorkoutExerciseSet>().toHaveProperty("logged_at");
    expectTypeOf<RoutineExerciseSet>().not.toHaveProperty("reps_completed");
    expectTypeOf<RoutineExerciseSet>().not.toHaveProperty("logged_at");
  });

  it("hold each other under the Workout names", () => {
    expectTypeOf<Workout["exercises"]>().toEqualTypeOf<WorkoutExercise[]>();
    expectTypeOf<WorkoutExercise["workout_id"]>().toEqualTypeOf<string>();
    expectTypeOf<WorkoutExercise["sets"]>().toEqualTypeOf<
      WorkoutExerciseSet[]
    >();
    expectTypeOf<
      WorkoutExerciseSet["workout_exercise_id"]
    >().toEqualTypeOf<string>();
  });

  it("are exported from the package root", () => {
    expectTypeOf<core.Workout>().toEqualTypeOf<Workout>();
    expectTypeOf<core.WorkoutExercise>().toEqualTypeOf<WorkoutExercise>();
    expectTypeOf<core.WorkoutExerciseSet>().toEqualTypeOf<WorkoutExerciseSet>();
  });

  it("are gone under their old Workout Session names (ADR 0036)", () => {
    // @ts-expect-error: the old name of `Workout` is gone
    expectTypeOf<core.WorkoutSession>().not.toBeNever();
    // @ts-expect-error: the old name of `WorkoutExercise` is gone
    expectTypeOf<core.WorkoutSessionExercise>().not.toBeNever();
    // @ts-expect-error: the old name of `WorkoutExerciseSet` is gone
    expectTypeOf<core.WorkoutSessionExerciseSet>().not.toBeNever();
    expect(
      Object.keys(core).filter((name) => /session/iu.test(name))
    ).toStrictEqual([]);
  });
});
