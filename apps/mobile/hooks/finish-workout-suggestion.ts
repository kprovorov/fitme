import { createFinishSuggestionController } from "@fitme/core";
import type { SetTrackedEvent } from "@fitme/core";
import * as Sentry from "@sentry/react-native";
import { useCallback, useEffect, useSyncExternalStore } from "react";

import { withAddedSets } from "~/hooks/added-sets";
import { fetchWorkoutSession } from "~/hooks/queries/workout-sessions";
import { storage } from "~/lib/mmkv";

const suggestedKey = (sessionId: string) =>
  `finish-suggestion.suggested.${sessionId}`;

// One controller for the app, so the once-per-session suppression holds across
// every screen of a workout session.
const controller = createFinishSuggestionController({
  // Straight from the server: the query cache may hold a read that predates
  // the save. With the added sets as they are once it's read (logging one
  // marks it saved after the save is reported), so one still to log holds
  // the suggestion back and one just logged counts once.
  loadSession: async (sessionId) =>
    withAddedSets(await fetchWorkoutSession(sessionId)),
  onError: (error) => Sentry.captureException(error),
  // Persisted, so a restart mid-session does not suggest the session again.
  suggestedSessionStore: {
    add: (sessionId) => storage.set(suggestedKey(sessionId), true),
    has: (sessionId) => storage.getBoolean(suggestedKey(sessionId)) === true,
  },
});

/**
 * Report a successfully saved workout session set. Call it from the set
 * create/update mutation's `onSuccess` with the set's `reps_completed` before
 * the save (`null` for a new set) and the mutation result. Only a save that
 * tracks a previously untracked set and leaves the whole session tracked
 * suggests finishing, once per session.
 */
export const reportWorkoutSetTracked = (event: SetTrackedEvent): void => {
  void controller.reportSetTracked(event);
};

/**
 * Whether to suggest finishing `sessionId`. `dismiss` hides the suggestion for
 * good; call it however the suggestion is closed (finish, keep training, or
 * dismissal). The session is watched while the calling component is mounted:
 * a save only suggests finishing while some screen of the session is mounted,
 * and the suggestion is cleared when the last one unmounts, so it never
 * reappears when a screen is reopened.
 */
export const useFinishWorkoutSuggestion = (sessionId: string) => {
  const suggestedSessionIds = useSyncExternalStore(
    controller.subscribe,
    controller.getSuggestedSessionIds
  );

  const dismiss = useCallback(() => controller.dismiss(sessionId), [sessionId]);

  useEffect(() => {
    const unwatch = controller.watch(sessionId);

    return () => {
      unwatch();
    };
  }, [sessionId]);

  return { dismiss, isSuggested: suggestedSessionIds.has(sessionId) };
};
