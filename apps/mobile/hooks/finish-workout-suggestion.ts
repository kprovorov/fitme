import { createFinishSuggestionController } from "@fitme/core";
import type { SetTrackedEvent } from "@fitme/core";
import * as Sentry from "@sentry/react-native";
import { useCallback, useEffect, useSyncExternalStore } from "react";

import { withAddedSets } from "~/hooks/added-sets";
import { fetchWorkout } from "~/hooks/queries/workouts";
import { storage } from "~/lib/mmkv";

const suggestedKey = (workoutId: string) =>
  `finish-suggestion.suggested.${workoutId}`;

// One controller for the app, so the once-per-Workout suppression holds across
// every screen of a Workout.
const controller = createFinishSuggestionController({
  // Straight from the server: the query cache may hold a read that predates
  // the save. With the added sets as they are once it's read (logging one
  // marks it saved after the save is reported), so one still to log holds
  // the suggestion back and one just logged counts once.
  loadWorkout: async (workoutId) =>
    withAddedSets(await fetchWorkout(workoutId)),
  onError: (error) => Sentry.captureException(error),
  // Persisted, so a restart mid-Workout does not suggest the Workout again.
  suggestedWorkoutStore: {
    add: (workoutId) => storage.set(suggestedKey(workoutId), true),
    has: (workoutId) => storage.getBoolean(suggestedKey(workoutId)) === true,
  },
});

/**
 * Report a successfully saved Workout set. Call it from the set
 * create/update mutation's `onSuccess` with the set's `reps_completed` before
 * the save (`null` for a new set) and the mutation result. Only a save that
 * tracks a previously untracked set and leaves the whole Workout tracked
 * suggests finishing, once per Workout.
 */
export const reportWorkoutSetTracked = (event: SetTrackedEvent): void => {
  void controller.reportSetTracked(event);
};

/**
 * Whether to suggest finishing `workoutId`. `dismiss` hides the suggestion for
 * good; call it however the suggestion is closed (finish, keep training, or
 * dismissal). The Workout is watched while the calling component is mounted:
 * a save only suggests finishing while some screen of the Workout is mounted,
 * and the suggestion is cleared when the last one unmounts, so it never
 * reappears when a screen is reopened.
 */
export const useFinishWorkoutSuggestion = (workoutId: string) => {
  const suggestedWorkoutIds = useSyncExternalStore(
    controller.subscribe,
    controller.getSuggestedWorkoutIds
  );

  const dismiss = useCallback(() => controller.dismiss(workoutId), [workoutId]);

  useEffect(() => {
    const unwatch = controller.watch(workoutId);

    return () => {
      unwatch();
    };
  }, [workoutId]);

  return { dismiss, isSuggested: suggestedWorkoutIds.has(workoutId) };
};
