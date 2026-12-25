import { ApiError, rateLimitedFor } from "@fitme/api-client";
import { useQueryClient } from "@tanstack/react-query";
import { Alert } from "react-native";

import type { FullPlan, PlanRoutine } from "~/hooks/queries/plans";
import {
  OPEN_WORKOUT_QUERY_KEY,
  seedWorkout,
  useCreateWorkoutMutation,
  useOpenWorkoutQuery,
} from "~/hooks/queries/workouts";
import type { OpenWorkout } from "~/hooks/queries/workouts";
import { analytics, workoutProperties } from "~/lib/analytics";
import { i18n } from "~/lib/i18n";
import { isStillWriteStarter } from "~/lib/write-answers";

/** The Workout screen of a Routine of a Plan. */
export const workoutPath = (
  planId: string,
  routineId: string,
  workoutId: string
) => `/plans/${planId}/routines/${routineId}/workouts/${workoutId}` as const;

/**
 * The screen of the User's open Workout: under its Routine, or on its
 * own once the Routine is gone.
 */
export const openWorkoutPath = ({
  id,
  plan,
  routine,
}: Pick<OpenWorkout, "id" | "plan" | "routine">) =>
  plan && routine
    ? workoutPath(plan.id, routine.id, id)
    : (`/workouts/${id}` as const);

/**
 * The Plan's Next Routine: the first of its rotation (finishing one moves it
 * to the end), if it has any.
 */
export const nextRoutineOf = <R extends { order: number }>(plan: {
  routines: R[];
}): R | undefined =>
  // A copy: plan.routines is the query cache's array, never sorted in place.
  plan.routines.toSorted((a, b) => a.order - b.order)[0];

/**
 * What a User with no finished Workout does next (History's empty
 * card, Profile's New user state): resume the open Workout first (a
 * User has at most one, ADR 0013, with or without an active Plan), else start
 * the active Plan's Next Routine, else create a Plan. An active Plan with no
 * Routine has nothing to start, so it's Create a Plan too.
 */
export type NextStep =
  | { kind: "createPlan" }
  | { kind: "resume"; openWorkout: OpenWorkout }
  | { kind: "start"; plan: FullPlan; routine: PlanRoutine };

/**
 * The next step, from the open Workout and the active Plan as their
 * reads answered them (`null` for none: both read, never guessed).
 */
export const nextStepOf = (
  activePlan: FullPlan | null,
  openWorkout: OpenWorkout | null
): NextStep => {
  if (openWorkout) {
    return { kind: "resume", openWorkout };
  }

  const routine = activePlan ? nextRoutineOf(activePlan) : undefined;

  return activePlan && routine
    ? { kind: "start", plan: activePlan, routine }
    : { kind: "createPlan" };
};

const alertStartFailed = (waitSeconds: number | null) => {
  Alert.alert(
    i18n.t("startWorkout.failed.title"),
    waitSeconds === null
      ? i18n.t("startWorkout.failed.network")
      : i18n.t("startWorkout.failed.rateLimited", { seconds: waitSeconds })
  );
};

/** "Finish or discard <Routine> first", with a way into that Workout. */
const alertFinishOrDiscardFirst = (
  open: OpenWorkout,
  onContinue: (open: OpenWorkout) => void
) => {
  const name = open.routine?.name;
  Alert.alert(
    i18n.t("startWorkout.failed.title"),
    name
      ? i18n.t("startWorkout.finishOrDiscardFirstNamed", { name })
      : i18n.t("startWorkout.finishOrDiscardFirst"),
    [
      { style: "cancel", text: i18n.t("common.cancel") },
      {
        onPress: () => onContinue(open),
        text: name
          ? i18n.t("startWorkout.continueNamed", { name })
          : i18n.t("startWorkout.continue"),
      },
    ]
  );
};

/**
 * Starts a Workout of the Routine (or resumes its open one) through the Public
 * API, the way the Workout tab's cards and the Routine screen both do: the
 * answer is shown as the Workout's read (so its screen opens without reading
 * it again, unless a newer read landed meanwhile), the open Workout
 * read is invalidated, then `onStarted` opens the Workout; all of it only
 * while the User who pressed Start is still signed in. A failure is the "Couldn't start workout" alert (the
 * wait on a 429), except a 409 `workout_in_progress` (another Routine's
 * Workout opened meanwhile), which re-reads the open Workout so
 * `blockedBy` shows it instead (still the alert if the re-read shows none).
 *
 * `blockedBy` is another Routine's open Workout, which Start waits
 * on (a User has at most one, ADR 0013); `null` while it's unknown, so a
 * failed read never blocks: the API still refuses.
 *
 * `onContinueBlocking` is for a Start that stays pressable while blocked
 * (the Workout tab's cards, whose open Workout's own card reads Continue):
 * it still asks the API, and the 409 alerts "Finish or discard <Routine>
 * first", its Continue button handing the blocking Workout to
 * `onContinueBlocking`.
 */
export const useStartWorkout = (
  routineId: string,
  onStarted: (workoutId: string) => void,
  {
    onContinueBlocking,
  }: { onContinueBlocking?: (open: OpenWorkout) => void } = {}
) => {
  const queryClient = useQueryClient();
  const { data: openWorkout } = useOpenWorkoutQuery();

  const { mutate, isPending } = useCreateWorkoutMutation({
    // Signed out (or another User signed in) before the answer: it's the
    // previous User's, so it neither shows, nor reads, nor opens anything.
    onError: async (error, _variables, starter) => {
      if (!isStillWriteStarter(starter)) {
        return;
      }

      if (error instanceof ApiError && error.code === "workout_in_progress") {
        await queryClient.invalidateQueries({
          queryKey: OPEN_WORKOUT_QUERY_KEY,
        });

        if (!isStillWriteStarter(starter)) {
          return;
        }

        const open = queryClient.getQueryData<OpenWorkout | null>(
          OPEN_WORKOUT_QUERY_KEY
        );

        // The blocked state shows it; otherwise (finished meanwhile, or the
        // re-read failed) the press still gets an answer.
        if (open && open.routine?.id !== routineId) {
          if (onContinueBlocking) {
            alertFinishOrDiscardFirst(open, onContinueBlocking);
          }

          return;
        }
      }

      alertStartFailed(rateLimitedFor(error));
    },
    onSuccess: async ({ isNew, workout }, _variables, starter) => {
      // Only a new one, and only for the User who started it.
      if (isNew && isStillWriteStarter(starter)) {
        void analytics.send("Workout Started", workoutProperties(workout));
      }

      // Shown, or read again when a newer read landed meanwhile: either way
      // it opens. Signed out meanwhile, it was the previous User's.
      const seeded = await seedWorkout(queryClient, starter, workout, [
        { queryKey: OPEN_WORKOUT_QUERY_KEY },
      ]);

      if (seeded === "signed-out") {
        return;
      }

      onStarted(workout.id);
    },
  });

  const blockedBy =
    openWorkout && openWorkout.routine?.id !== routineId ? openWorkout : null;

  return {
    blockedBy,
    isStarting: isPending,
    startWorkout: () => mutate({ routineId }),
  };
};
