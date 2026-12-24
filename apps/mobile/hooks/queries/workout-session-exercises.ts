import { ApiError } from "@fitme/api-client";
import type { components } from "@fitme/api-client";
import { createMutation } from "react-query-kit";

import { addSet } from "~/hooks/added-sets";
import { publicApi } from "~/lib/public-api";
import { signedInUserId } from "~/lib/write-answers";

export interface StoreWorkoutSessionExerciseData {
  exercise_slug: string;
}

export interface CreateWorkoutSessionExercisesVariables {
  data: StoreWorkoutSessionExerciseData;
  sessionId: string;
}

/** The Workout Session Exercise an add created, with its sets (none). */
export type AddedWorkoutSessionExercise =
  components["schemas"]["WorkoutSessionExercise"] & {
    weight_unit: components["schemas"]["WeightUnit"];
  };

/**
 * Appends an Exercise to an open Workout Session through
 * `POST /v1/workout-sessions/{id}/exercises`, which checks its slug against the
 * Library, and answers the Workout Session Exercise it created. That starts
 * with one blank set, the kind Add Set makes: on the phone until it's logged
 * (`~/hooks/added-sets`), and put there only while the User who added it is
 * still signed in. The screen re-reads the session. Rejects with an
 * `ApiError`, adding no set.
 */
export const useCreateWorkoutSessionExerciseMutation = createMutation({
  mutationFn: async ({
    sessionId,
    data: { exercise_slug },
  }: CreateWorkoutSessionExercisesVariables): Promise<AddedWorkoutSessionExercise> => {
    const userId = signedInUserId();

    const { data } = await publicApi().POST(
      "/v1/workout-sessions/{id}/exercises",
      {
        body: { exercise_slug },
        params: { path: { id: sessionId } },
      }
    );

    if (!data) {
      throw new ApiError(
        "Public API answered without a Workout Session Exercise"
      );
    }

    const added = data.data;

    if (userId && signedInUserId() === userId) {
      addSet(added.id, Math.max(0, ...added.sets.map(({ order }) => order)));
    }

    return added;
  },
});

export interface DeleteWorkoutSessionExerciseVariables {
  exerciseId: string;
}

/**
 * Removes an Exercise, with its sets, from an open Workout Session through
 * `DELETE /v1/workout-session-exercises/{id}`, leaving the others' `order`; the
 * screen re-reads the session. Rejects with an `ApiError`.
 */
export const useDeleteWorkoutSessionExerciseMutation = createMutation({
  mutationFn: async ({ exerciseId }: DeleteWorkoutSessionExerciseVariables) => {
    await publicApi().DELETE("/v1/workout-session-exercises/{id}", {
      params: { path: { id: exerciseId } },
    });
  },
});

export interface ReplaceWorkoutSessionExerciseVariables {
  data: {
    exercise_slug: string;
  };
  exerciseId: string;
}

/**
 * Replaces an open Workout Session's Exercise through
 * `PUT /v1/workout-session-exercises/{id}`, which checks its slug against the
 * Library and zeroes its sets' targets in the same transaction; the
 * screen re-reads the session. Rejects with an `ApiError`.
 */
export const useReplaceWorkoutSessionExerciseMutation = createMutation({
  mutationFn: async ({
    exerciseId,
    data: { exercise_slug },
  }: ReplaceWorkoutSessionExerciseVariables) => {
    await publicApi().PUT("/v1/workout-session-exercises/{id}", {
      body: { exercise_slug },
      params: { path: { id: exerciseId } },
    });
  },
});
