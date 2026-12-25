import { rateLimitedFor } from "@fitme/api-client";
import { countLoggedSets, countUnloggedSets } from "@fitme/core";
import * as Sentry from "@sentry/react-native";
import { useIsMutating, useQueryClient } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import { useNavigation, useRouter } from "expo-router";
import { useCallback, useMemo } from "react";
import { Alert } from "react-native";
import type { AlertButton } from "react-native";

import { withAddedSets, withoutRemovedSets } from "~/hooks/added-sets";
import {
  claimEndingQuestion,
  isWorkoutRoute,
  readsChangedByFinish,
} from "~/hooks/ending-workout";
import { showPlanUpdatePrompt } from "~/hooks/plan-update-prompt";
import {
  discardingFilters,
  fetchPlanUpdate,
  finishingFilters,
  seedWorkout,
  useFinishWorkoutMutation,
  useWorkoutQuery,
} from "~/hooks/queries/workouts";
import type { DiscardSource, Workout } from "~/hooks/queries/workouts";
import { analytics, workoutProperties } from "~/lib/analytics";
import { i18n } from "~/lib/i18n";
import {
  countPlanChanges,
  exerciseChangesOf,
  hasPlanUpdate,
  planUpdateProperties,
} from "~/lib/plan-changes";
import type { PlanUpdate } from "~/lib/plan-changes";
import { celebrationHref } from "~/lib/workout-summary";
import { isStillWriteStarter, rememberWriteStarter } from "~/lib/write-answers";

interface NavigationState {
  index: number;
  routes: { params?: object }[];
}

/**
 * Whether the screen `screensAbove` below the current one shows `workoutId`,
 * e.g. not when an exercise screen was opened straight from a link.
 */
const isWorkoutScreenBelow = (
  state: NavigationState | undefined,
  workoutId: string,
  screensAbove: number
): boolean => {
  if (!state || screensAbove <= 0) {
    return false;
  }

  return isWorkoutRoute(state.routes[state.index - screensAbove], workoutId);
};

const alertFinishFailed = (waitSeconds: number | null = null) =>
  Alert.alert(
    i18n.t("finishWorkout.failed.title"),
    waitSeconds === null
      ? i18n.t("finishWorkout.failed.network")
      : i18n.t("finishWorkout.failed.rateLimited", { seconds: waitSeconds })
  );

/**
 * What to ask after `workoutId` has finished: its Plan Update's Exercise
 * changes, weights in its `weight_unit`, or null when there's nothing to ask
 * (no Exercise change, or the Plan or Routine is gone). Throws when it can't
 * be read.
 */
const planUpdateQuestion = async (
  workoutId: string
): Promise<PlanUpdate | null> => {
  const preview = exerciseChangesOf(await fetchPlanUpdate(workoutId));

  if (!hasPlanUpdate(preview) || !(preview.plan && preview.routine)) {
    return null;
  }

  return preview;
};

/**
 * Calls `onFinish` when every set is logged, an added one still to log
 * included, otherwise only once the user confirms. With no set logged at
 * all (none planned included) the question offers `onDiscard` too, so an
 * empty Workout isn't saved by accident. Reads the Workout from the cache,
 * fetching it when it isn't there; if that fetch fails it alerts and skips
 * finishing, never treating an unreadable Workout as fully logged.
 * Asks nothing while a question about ending the Workout is already open (a
 * repeated tap, or the menu's "Discard workout?").
 */
const confirmFinishWorkout = async (
  queryClient: QueryClient,
  workoutId: string,
  { onDiscard, onFinish }: { onDiscard: () => void; onFinish: () => void }
): Promise<void> => {
  // Who is asked: another User may be signed in once it's answered.
  const asked = rememberWriteStarter(queryClient, []);
  let workout: Workout;

  try {
    // A set being removed isn't asked about, whatever the read still says,
    // and an added set still to log is, though only the phone has it.
    workout = withoutRemovedSets(
      withAddedSets(
        // oxlint-disable-next-line typescript/no-deprecated -- This cache-only fallback must keep ensureQueryData semantics on Query v5.
        await queryClient.ensureQueryData(
          useWorkoutQuery.getFetchOptions({ workoutId })
        )
      )
    );
  } catch (error) {
    Sentry.captureException(error);
    alertFinishFailed();

    return;
  }

  const nothingLogged = countLoggedSets(workout) === 0;
  const unloggedSets = countUnloggedSets(workout);

  if (unloggedSets === 0 && !nothingLogged) {
    onFinish();

    return;
  }

  const question = claimEndingQuestion(queryClient, workoutId);

  if (!question) {
    return;
  }

  let answered = false;

  const answer = (onAnswer?: () => void) => {
    if (answered) {
      return;
    }

    answered = true;
    question.release();

    // Ended elsewhere while it was asked: its screens have moved on.
    if (!question.isRevoked()) {
      onAnswer?.();
    }
  };

  const discardButton: AlertButton = {
    onPress: () =>
      answer(() => {
        if (isStillWriteStarter(asked)) {
          onDiscard();
        }
      }),
    style: "destructive",
    text: i18n.t("discardWorkout.confirm.discard"),
  };

  Alert.alert(
    i18n.t("finishWorkout.confirm.title"),
    nothingLogged
      ? i18n.t("discardWorkout.confirm.nothingLogged")
      : i18n.t("finishWorkout.confirm.unloggedSets", { count: unloggedSets }),
    [
      {
        onPress: () => answer(),
        style: "cancel",
        text: i18n.t("finishWorkout.confirm.cancel"),
      },
      ...(nothingLogged ? [discardButton] : []),
      {
        onPress: () => answer(onFinish),
        text: i18n.t("finishWorkout.confirm.finish"),
      },
    ],
    { cancelable: true, onDismiss: () => answer() }
  );
};

/**
 * Finishes a Workout and opens its Summary. When the finished Workout
 * changed its Routine's Exercises (replaced, added or removed), the "Update
 * your plan?" sheet comes first (`PlanUpdateSheetHost`), and
 * the Summary opens once the User has answered it. If those changes can't be
 * read, it's reported and the Summary opens without asking: finishing never
 * fails because of it. Shared by every way of
 * finishing a Workout (the header's Finish button and the finish
 * suggestion), so they behave the same. `isFinishing` covers finishes
 * started from any screen, and `finish` does nothing while one is pending
 * (or a discard, `useDiscardWorkout`), so the Workout is never finished
 * twice. A failed finish shows an alert and leaves the Workout active, so the
 * user can try again.
 *
 * `screensAboveWorkout` is how many screens the caller sits above the
 * Workout screen (e.g. 1 for an exercise of the Workout). When that screen
 * is indeed this Workout's, the ones above it are closed before Summary
 * replaces it, so finishing from anywhere leaves the same stack as finishing
 * from the Workout screen.
 *
 * `confirmFinish` is for the header's Finish button: it
 * asks first when some planned sets aren't logged, and when no set is logged
 * at all, where it offers the given `discard` (`useDiscardWorkout`'s,
 * which never asks again) too (see `confirmFinishWorkout`). `finish` never
 * asks, for the finish suggestion, which only opens once every set is logged.
 */
export const useFinishWorkout = (
  workoutId: string,
  { screensAboveWorkout = 0 }: { screensAboveWorkout?: number } = {}
) => {
  const queryClient = useQueryClient();
  const router = useRouter();
  const navigation = useNavigation();
  const filters = useMemo(() => finishingFilters(workoutId), [workoutId]);
  const isFinishing = useIsMutating(filters) > 0;

  const { mutate } = useFinishWorkoutMutation({
    onError: (error, _variables, starter) => {
      const waitSeconds = rateLimitedFor(error);

      // Too many requests is the User's to wait out, not a bug.
      if (waitSeconds === null) {
        Sentry.captureException(error);
      }

      // Never alert the next User about the previous one's finish.
      if (isStillWriteStarter(starter)) {
        alertFinishFailed(waitSeconds);
      }
    },
    // Signed out (or another User signed in) before the answer, or at any
    // step after it: the rest is the previous User's, so it neither shows,
    // nor reads, nor opens anything.
    onSuccess: async ({ alreadyFinished, workout }, _variables, starter) => {
      // A repeat finish was counted by the one that landed.
      if (!alreadyFinished && isStillWriteStarter(starter)) {
        void analytics.send("Workout Completed", workoutProperties(workout));
      }

      // Every screen of it (the Summary included) shows the answer, with no
      // re-read (or reads it again, when a newer read landed meanwhile), and
      // the reads it changed are read again.
      const seeded = await seedWorkout(
        queryClient,
        starter,
        workout,
        readsChangedByFinish()
      );

      if (seeded === "signed-out") {
        return;
      }

      const openSummary = () => {
        if (!isStillWriteStarter(starter)) {
          return;
        }

        if (
          isWorkoutScreenBelow(
            navigation.getState(),
            workoutId,
            screensAboveWorkout
          )
        ) {
          router.dismiss(screensAboveWorkout);
        }

        // The celebration: only the app's own Finish opens it.
        router.replace(celebrationHref(workoutId));
      };

      let preview: PlanUpdate | null;

      try {
        preview = await planUpdateQuestion(workoutId);
      } catch (error) {
        Sentry.captureException(error);
        openSummary();

        return;
      }

      if (!preview) {
        openSummary();

        return;
      }

      if (!isStillWriteStarter(starter)) {
        return;
      }

      void analytics.send("Plan Update Suggested", {
        ...countPlanChanges(preview),
        ...planUpdateProperties(workoutId, preview),
      });
      showPlanUpdatePrompt({
        onDone: openSummary,
        preview,
        workoutId,
      });
    },
  });

  const finish = useCallback(() => {
    if (
      queryClient.isMutating(filters) > 0 ||
      queryClient.isMutating(discardingFilters(workoutId)) > 0
    ) {
      return;
    }

    mutate({ workoutId });
  }, [filters, mutate, queryClient, workoutId]);

  const confirmFinish = useCallback(
    (discard: (source: DiscardSource) => void) => {
      if (queryClient.isMutating(discardingFilters(workoutId)) > 0) {
        return;
      }

      void confirmFinishWorkout(queryClient, workoutId, {
        onDiscard: () => discard("finish_alert"),
        onFinish: finish,
      });
    },
    [finish, queryClient, workoutId]
  );

  return { confirmFinish, finish, isFinishing };
};
