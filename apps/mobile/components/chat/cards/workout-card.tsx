import { ApiError } from "@fitme/api-client";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import {
  ArnoldCardShell,
  SkeletonBar,
} from "~/components/chat/cards/card-shell";
import type { ArnoldCardState } from "~/components/chat/cards/card-shell";
import type { ArnoldCardProps } from "~/components/chat/cards/types";
import {
  historyEntryOf,
  shownWorkoutId,
  WORKOUT_CARD,
} from "~/components/chat/cards/workout-card-result";
import { Card } from "~/components/ui/card";
import WorkoutHistoryRow from "~/components/views/workout-history-row";
import {
  useOpenWorkoutQuery,
  useWorkoutHistoryQuery,
  useWorkoutQuery,
} from "~/hooks/queries/workouts";
import type { Workout } from "~/hooks/queries/workouts";
import { openWorkoutPath } from "~/hooks/start-workout";

/** The skeleton, in History's row shape: the date tile, the title, the stats. */
const WorkoutSkeleton = () => (
  <View className="gap-sm flex-row items-center">
    <View className="bg-muted size-11 rounded-xl" />
    <View className="flex-1 gap-2">
      <SkeletonBar className="h-4 w-3/5" />
      <SkeletonBar className="h-3 w-2/5" />
    </View>
  </View>
);

/** Where a tap goes: an open Workout's own screen, else its Summary. */
const hrefOf = (workout: Workout) =>
  workout.status === "finished"
    ? (`/workouts/${workout.id}/summary` as const)
    : openWorkoutPath(workout);

/** The Workout as it is now: History's row on a card. */
const WorkoutCardBody = ({ workout }: { workout: Workout }) => {
  // The Personal records are the server's (ADR 0015), on the Workout's own
  // History entry, as the Workout Summary reads them; none until it's read.
  // History holds finished Workouts only, so an open one isn't looked up.
  const { data: history } = useWorkoutHistoryQuery({
    enabled: workout.status === "finished",
  });

  const records =
    history?.workouts.find(({ id }) => id === workout.id)?.personal_records ??
    [];

  return (
    <Card padding="none">
      <WorkoutHistoryRow
        className="p-sm"
        entry={historyEntryOf(workout, records)}
        href={hrefOf(workout)}
        // History's records are in its own read's unit, which a measurement
        // system switched between the two reads makes another than the Workout's.
        recordsWeightUnit={history?.weightUnit}
        testID={WORKOUT_CARD}
        weightUnit={workout.weight_unit}
      />
    </Card>
  );
};

/**
 * Arnold's Workout card (ADR 0027), drawn from a `show_workout` result, or
 * from a `show_workout_session` one a Conversation saved before the app
 * announced `workout` (ADR 0036): the Workout as it is now, read
 * through its query with the id Arnold answered, as History's row draws it
 * (date, Routine, duration, sets, volume in the Workout's own unit, the PR
 * badge). Tapping it opens its Workout Summary, or an open one's screen; a
 * deleted or discarded one (the API's 404) says it's gone.
 */
export const WorkoutCard = ({ result }: ArnoldCardProps) => {
  const { t } = useTranslation();
  const workoutId = shownWorkoutId(result);

  const {
    data: workout,
    error,
    isFetching,
    refetch,
  } = useWorkoutQuery({
    enabled: workoutId !== null,
    variables: { workoutId: workoutId ?? "" },
  });

  // An open Workout finished or discarded elsewhere (its own screens, the
  // job closing a Forgotten one) leaves the open Workout's read, which
  // is polled while one is open and read again after a finish or a discard:
  // read this one again then, so the card shows it finished, or gone.
  const isOpen = workout?.status === "in_progress";
  const { data: openWorkout } = useOpenWorkoutQuery({ enabled: isOpen });

  const stillOpen =
    openWorkout === undefined ? undefined : openWorkout?.id === workoutId;

  useEffect(() => {
    if (isOpen && stillOpen === false) {
      void refetch();
    }
  }, [isOpen, refetch, stillOpen]);

  if (!workoutId) {
    return null;
  }

  const state = ((): ArnoldCardState => {
    if (error instanceof ApiError && error.status === 404) {
      return { status: "gone" };
    }

    // Read again because it ended elsewhere, and that read failed: the card
    // can't show it open any more, so it offers Try Again rather than staying
    // on a Workout the open Workout's read no longer names.
    const endedUnread = isOpen && stillOpen === false && !isFetching;

    if (workout && !(endedUnread && error)) {
      return { status: "shown" };
    }

    return error
      ? {
          error,
          isRetrying: isFetching,
          onRetry: () => {
            void refetch();
          },
          status: "failed",
        }
      : { status: "loading" };
  })();

  return (
    <ArnoldCardShell
      failedTitle={t("arnold.cards.workout.failed")}
      goneMessage={t("arnold.cards.workout.gone")}
      loadingLabel={t("arnold.cards.workout.loading")}
      skeleton={<WorkoutSkeleton />}
      state={state}
    >
      {workout ? <WorkoutCardBody workout={workout} /> : null}
    </ArnoldCardShell>
  );
};
