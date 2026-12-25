import { rateLimitedFor } from "@fitme/api-client";
import { countLoggedSets } from "@fitme/core";
import * as Sentry from "@sentry/react-native";
import { useIsMutating, useQueryClient } from "@tanstack/react-query";
import { useNavigation } from "expo-router";
import type {
  NavigationProp,
  ParamListBase,
} from "expo-router/react-navigation";
import { useCallback, useMemo } from "react";
import { Alert } from "react-native";

import {
  claimEndingQuestion,
  closeDiscardedWorkout,
  readsChangedByFinish,
} from "~/hooks/ending-workout";
import {
  discardingFilters,
  finishingFilters,
  OPEN_WORKOUT_QUERY_KEY,
  seedWorkout,
  useDiscardWorkoutMutation,
  useWorkoutQuery,
} from "~/hooks/queries/workouts";
import type { DiscardSource, Workout } from "~/hooks/queries/workouts";
import { analytics } from "~/lib/analytics";
import { i18n } from "~/lib/i18n";
import { isStillWriteStarter, rememberWriteStarter } from "~/lib/write-answers";

const alertDiscardFailed = (waitSeconds: number | null) =>
  Alert.alert(
    i18n.t("discardWorkout.failed.title"),
    waitSeconds === null
      ? i18n.t("discardWorkout.failed.network")
      : i18n.t("discardWorkout.failed.rateLimited", { seconds: waitSeconds })
  );

/**
 * Discards an open Workout for good, as if it had never been started.
 * Every way of discarding goes through it: `confirmDiscard` asks first (the
 * Workout screen's menu), `discard` is for a caller that has already asked
 * (the Finish alert with nothing logged).
 *
 * It waits for the server: the Workout is read again and, only while it's
 * still open, deleted (`useDiscardWorkoutMutation`). Once it's gone its
 * own screens close, whatever else is open, and nothing else is shown. One
 * finished elsewhere is shown finished, with an alert. A failure shows an
 * alert and keeps the Workout, so the User can try again. Nothing happens
 * while the Workout is already being discarded or finished, nor once the
 * User who asked has signed out.
 */
export const useDiscardWorkout = (workoutId: string) => {
  const queryClient = useQueryClient();
  const navigation = useNavigation<NavigationProp<ParamListBase>>();
  const filters = useMemo(() => discardingFilters(workoutId), [workoutId]);
  const isDiscarding = useIsMutating(filters) > 0;

  const { mutate } = useDiscardWorkoutMutation({
    onError: (error, { starter }) => {
      const waitSeconds = rateLimitedFor(error);

      // Too many requests is the User's to wait out, not a bug.
      if (waitSeconds === null) {
        Sentry.captureException(error);
      }

      // Never alert the next User about the previous one's discard.
      if (isStillWriteStarter(starter)) {
        alertDiscardFailed(waitSeconds);
      }
    },
    onSuccess: async (result, { source, starter }) => {
      const queryKey = useWorkoutQuery.getKey({ workoutId });

      if (result.status === "signed-out" || !isStillWriteStarter(starter)) {
        return;
      }

      // A read in flight was asked before the answer.
      await Promise.all([
        queryClient.cancelQueries({ exact: true, queryKey }),
        queryClient.cancelQueries({ queryKey: OPEN_WORKOUT_QUERY_KEY }),
      ]);

      if (!isStillWriteStarter(starter)) {
        return;
      }

      if (result.status === "finished") {
        Alert.alert(i18n.t("discardWorkout.alreadyFinished.title"));

        // Over what was shown when the discard started, or read again when a
        // newer read landed meanwhile.
        const seeded = await seedWorkout(
          queryClient,
          starter,
          result.workout,
          readsChangedByFinish()
        );

        // A finish is for good: reading it again may have failed, but an open
        // Workout is never left on screen.
        if (seeded === "superseded") {
          queryClient.setQueryData<Workout>(queryKey, (shown) =>
            shown?.finished_at ? shown : result.workout
          );
        }

        return;
      }

      const shown = queryClient.getQueryData<Workout>(queryKey);
      const deleted = result.status === "discarded" ? result.workout : shown;

      closeDiscardedWorkout(queryClient, navigation, workoutId, [
        shown,
        deleted,
      ]);

      void analytics.send("Workout Discarded", {
        logged_set_count: deleted ? countLoggedSets(deleted) : 0,
        source,
      });
    },
  });

  const isBusy = useCallback(
    () =>
      queryClient.isMutating(filters) > 0 ||
      queryClient.isMutating(finishingFilters(workoutId)) > 0,
    [filters, queryClient, workoutId]
  );

  const discard = useCallback(
    (source: DiscardSource) => {
      if (!isBusy()) {
        const starter = rememberWriteStarter(queryClient, [
          useWorkoutQuery.getKey({ workoutId }),
        ]);

        mutate({ workoutId, source, starter });
      }
    },
    [isBusy, mutate, queryClient, workoutId]
  );

  const confirmDiscard = useCallback(
    (workout: Workout, source: DiscardSource) => {
      if (isBusy()) {
        return;
      }

      const question = claimEndingQuestion(queryClient, workoutId);

      if (!question) {
        return;
      }

      const { isRevoked, release } = question;

      // Who is asked: another User may be signed in once it's answered.
      const asked = rememberWriteStarter(queryClient, []);
      const loggedSets = countLoggedSets(workout);

      Alert.alert(
        i18n.t("discardWorkout.confirm.title"),
        loggedSets === 0
          ? i18n.t("discardWorkout.confirm.nothingLogged")
          : i18n.t("discardWorkout.confirm.loggedSets", { count: loggedSets }),
        [
          {
            onPress: release,
            style: "cancel",
            text: i18n.t("discardWorkout.confirm.keepTraining"),
          },
          {
            onPress: () => {
              release();

              if (!isRevoked() && isStillWriteStarter(asked)) {
                discard(source);
              }
            },
            style: "destructive",
            text: i18n.t("discardWorkout.confirm.discard"),
          },
        ],
        {
          cancelable: true,
          onDismiss: release,
        }
      );
    },
    [isBusy, queryClient, discard, workoutId]
  );

  return { confirmDiscard, discard, isDiscarding };
};
