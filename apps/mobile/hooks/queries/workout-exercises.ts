import { ApiError } from "@fitme/api-client";
import type { components } from "@fitme/api-client";
import { createMutation } from "react-query-kit";

import { addSet } from "~/hooks/added-sets";
import { publicApi } from "~/lib/public-api";
import { signedInUserId } from "~/lib/write-answers";

export interface StoreWorkoutExerciseData {
  exercise_slug: string;
}

export interface CreateWorkoutExercisesVariables {
  data: StoreWorkoutExerciseData;
  workoutId: string;
}

/** The Workout Exercise an add created, with its sets (none). */
export type AddedWorkoutExercise = components["schemas"]["WorkoutExercise"] & {
  weight_unit: components["schemas"]["WeightUnit"];
};

/**
 * Appends an Exercise to an open Workout through
 * `POST /v1/workouts/{id}/exercises`, which checks its slug against the
 * Library, and answers the Workout Exercise it created. That starts
 * with one blank set, the kind Add Set makes: on the phone until it's logged
 * (`~/hooks/added-sets`), and put there only while the User who added it is
 * still signed in. The screen re-reads the Workout. Rejects with an
 * `ApiError`, adding no set.
 */
export const useCreateWorkoutExerciseMutation = createMutation({
  mutationFn: async ({
    workoutId,
    data: { exercise_slug },
  }: CreateWorkoutExercisesVariables): Promise<AddedWorkoutExercise> => {
    const userId = signedInUserId();

    const { data } = await publicApi().POST("/v1/workouts/{id}/exercises", {
      body: { exercise_slug },
      params: { path: { id: workoutId } },
    });

    if (!data) {
      throw new ApiError("Public API answered without a Workout Exercise");
    }

    const added = data.data;

    if (userId && signedInUserId() === userId) {
      addSet(added.id, Math.max(0, ...added.sets.map(({ order }) => order)));
    }

    return added;
  },
});

export interface DeleteWorkoutExerciseVariables {
  exerciseId: string;
}

/**
 * Removes an Exercise, with its sets, from an open Workout through
 * `DELETE /v1/workout-exercises/{id}`, leaving the others' `order`; the
 * screen re-reads the Workout. Rejects with an `ApiError`.
 */
export const useDeleteWorkoutExerciseMutation = createMutation({
  mutationFn: async ({ exerciseId }: DeleteWorkoutExerciseVariables) => {
    await publicApi().DELETE("/v1/workout-exercises/{id}", {
      params: { path: { id: exerciseId } },
    });
  },
});

export interface ReplaceWorkoutExerciseVariables {
  data: {
    exercise_slug: string;
  };
  exerciseId: string;
}

/**
 * Replaces an open Workout's Exercise through
 * `PUT /v1/workout-exercises/{id}`, which checks its slug against the
 * Library and zeroes its sets' targets in the same transaction; the
 * screen re-reads the Workout. Rejects with an `ApiError`.
 */
export const useReplaceWorkoutExerciseMutation = createMutation({
  mutationFn: async ({
    exerciseId,
    data: { exercise_slug },
  }: ReplaceWorkoutExerciseVariables) => {
    await publicApi().PUT("/v1/workout-exercises/{id}", {
      body: { exercise_slug },
      params: { path: { id: exerciseId } },
    });
  },
});
