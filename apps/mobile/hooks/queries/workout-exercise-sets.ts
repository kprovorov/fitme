import { ApiError } from "@fitme/api-client";
import { useMutationState } from "@tanstack/react-query";
import { createMutation } from "react-query-kit";

import type { WorkoutSet } from "~/hooks/queries/workouts";
import { publicApi } from "~/lib/public-api";

export interface UpdateWorkoutExerciseSetParams {
  setId: string;
}

export interface UpdateWorkoutExerciseSetData {
  reps_completed: number;
  weight_completed: number;
}

export interface UpdateWorkoutExerciseSetVariables {
  data: UpdateWorkoutExerciseSetData;
  params: UpdateWorkoutExerciseSetParams;
}

/** A saved set, as both saves answer it: the Workout's own set. */
export type SavedWorkoutExerciseSet = WorkoutSet;

/**
 * Logs a set's reps and weight through `PATCH /v1/workout-sets/{id}`;
 * the API sets `logged_at`. Rejects with an `ApiError`.
 */
/** Logging a set, whichever screen's row runs it. */
const LOG_SET_MUTATION_KEY = ["workout-set", "log"];

/** Logging an added set, which creates it, whichever screen's row runs it. */
const ADD_SET_MUTATION_KEY = ["workout-set", "add"];

export const useUpdateWorkoutExerciseSetMutation = createMutation<
  SavedWorkoutExerciseSet,
  UpdateWorkoutExerciseSetVariables
>({
  mutationKey: LOG_SET_MUTATION_KEY,
  mutationFn: async ({
    data,
    params: { setId },
  }: UpdateWorkoutExerciseSetVariables): Promise<SavedWorkoutExerciseSet> => {
    const { data: logged } = await publicApi().PATCH("/v1/workout-sets/{id}", {
      body: {
        reps_completed: data.reps_completed,
        weight_completed: data.weight_completed,
      },
      params: { path: { id: setId } },
    });

    if (!logged) {
      throw new ApiError("Public API answered without the logged set");
    }

    return logged.data;
  },
});

export interface CreateWorkoutExerciseSetParams {
  exerciseId: string;
}

export interface CreateWorkoutExerciseSetData {
  reps_completed: number;
  weight_completed: number;
}

export interface CreateWorkoutExerciseSetVariables {
  data: CreateWorkoutExerciseSetData;
  params: CreateWorkoutExerciseSetParams;
}

/**
 * Adds a set, logged with these reps and weight, after a Workout
 * Exercise's last one through `POST /v1/workout-exercises/{id}/sets`;
 * the API sets `logged_at` and `order`. Rejects with an `ApiError`.
 */
export const useCreateWorkoutExerciseSetMutation = createMutation<
  SavedWorkoutExerciseSet,
  CreateWorkoutExerciseSetVariables
>({
  mutationKey: ADD_SET_MUTATION_KEY,
  mutationFn: async ({
    data,
    params: { exerciseId },
  }: CreateWorkoutExerciseSetVariables): Promise<SavedWorkoutExerciseSet> => {
    const { data: added } = await publicApi().POST(
      "/v1/workout-exercises/{id}/sets",
      {
        body: {
          reps_completed: data.reps_completed,
          weight_completed: data.weight_completed,
        },
        params: { path: { id: exerciseId } },
      }
    );

    if (!added) {
      throw new ApiError("Public API answered without the added set");
    }

    return added.data;
  },
});

export interface DeleteWorkoutSetVariables {
  setId: string;
}

/**
 * Removes a set from an open Workout through
 * `DELETE /v1/workout-sets/{id}`, which answers 204 for a set that's
 * already gone too. Rejects with an `ApiError`.
 */
export const useDeleteWorkoutSetMutation = createMutation({
  mutationFn: async ({ setId }: DeleteWorkoutSetVariables) => {
    await publicApi().DELETE("/v1/workout-sets/{id}", {
      params: { path: { id: setId } },
    });
  },
});

/**
 * Whether a save of this set runs, from any screen: the Workout
 * screen and the Workout Exercise screen each have their own row for
 * it. `setId` is `null` for an added set not saved yet, whose save is any
 * set added to its Workout Exercise.
 */
export const useIsSavingSet = (
  setId: string | null,
  exerciseId: string
): boolean => {
  // Each pending save's set (a log) or Workout Exercise (an add).
  const logged = useMutationState({
    filters: { mutationKey: LOG_SET_MUTATION_KEY, status: "pending" },
    select: ({ state }) =>
      // SAFETY: only `useUpdateWorkoutExerciseSetMutation` runs under
      // this key, and it takes these variables.
      (state.variables as UpdateWorkoutExerciseSetVariables | undefined)?.params
        .setId,
  });

  const added = useMutationState({
    filters: { mutationKey: ADD_SET_MUTATION_KEY, status: "pending" },
    select: ({ state }) =>
      // SAFETY: only `useCreateWorkoutExerciseSetMutation` runs under
      // this key, and it takes these variables.
      (state.variables as CreateWorkoutExerciseSetVariables | undefined)?.params
        .exerciseId,
  });

  return setId === null ? added.includes(exerciseId) : logged.includes(setId);
};
