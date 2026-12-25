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
  shownWorkoutSessionId,
  WORKOUT_SESSION_CARD,
} from "~/components/chat/cards/workout-session-card-result";
import { Card } from "~/components/ui/card";
import WorkoutSessionHistoryRow from "~/components/views/workout-session-history-row";
import {
  useOpenWorkoutSessionQuery,
  useWorkoutSessionHistoryQuery,
  useWorkoutSessionQuery,
} from "~/hooks/queries/workout-sessions";
import type { WorkoutSession } from "~/hooks/queries/workout-sessions";
import { openSessionPath } from "~/hooks/start-workout";

/** The skeleton, in History's row shape: the date tile, the title, the stats. */
const WorkoutSessionSkeleton = () => (
  <View className="gap-sm flex-row items-center">
    <View className="bg-muted size-11 rounded-xl" />
    <View className="flex-1 gap-2">
      <SkeletonBar className="h-4 w-3/5" />
      <SkeletonBar className="h-3 w-2/5" />
    </View>
  </View>
);

/** Where a tap goes: an open Workout Session's own screen, else its Summary. */
const hrefOf = (session: WorkoutSession) =>
  session.status === "finished"
    ? (`/workouts/${session.id}/summary` as const)
    : openSessionPath(session);

/** The Workout Session as it is now: History's row on a card. */
const WorkoutSessionCardBody = ({ session }: { session: WorkoutSession }) => {
  // The Personal records are the server's (ADR 0015), on the session's own
  // History entry, as the Workout Summary reads them; none until it's read.
  // History holds finished sessions only, so an open one isn't looked up.
  const { data: history } = useWorkoutSessionHistoryQuery({
    enabled: session.status === "finished",
  });

  const records =
    history?.sessions.find(({ id }) => id === session.id)?.personal_records ??
    [];

  return (
    <Card padding="none">
      <WorkoutSessionHistoryRow
        className="p-sm"
        entry={historyEntryOf(session, records)}
        href={hrefOf(session)}
        // History's records are in its own read's unit, which a measurement
        // system switched between the two reads makes another than the session's.
        recordsWeightUnit={history?.weightUnit}
        testID={WORKOUT_SESSION_CARD}
        weightUnit={session.weight_unit}
      />
    </Card>
  );
};

/**
 * Arnold's Workout card (ADR 0027), drawn from a `show_workout` result, or
 * from a `show_workout_session` one a Conversation saved before the app
 * announced `workout` (ADR 0036): the Workout Session as it is now, read
 * through its query with the id Arnold answered, as History's row draws it
 * (date, Routine, duration, sets, volume in the session's own unit, the PR
 * badge). Tapping it opens its Workout Summary, or an open one's screen; a
 * deleted or discarded one (the API's 404) says it's gone.
 */
export const WorkoutSessionCard = ({ result }: ArnoldCardProps) => {
  const { t } = useTranslation();
  const sessionId = shownWorkoutSessionId(result);

  const {
    data: session,
    error,
    isFetching,
    refetch,
  } = useWorkoutSessionQuery({
    enabled: sessionId !== null,
    variables: { sessionId: sessionId ?? "" },
  });

  // An open session finished or discarded elsewhere (its own screens, the
  // job closing a Forgotten one) leaves the open Workout Session's read, which
  // is polled while one is open and read again after a finish or a discard:
  // read this one again then, so the card shows it finished, or gone.
  const isOpen = session?.status === "in_progress";
  const { data: openSession } = useOpenWorkoutSessionQuery({ enabled: isOpen });

  const stillOpen =
    openSession === undefined ? undefined : openSession?.id === sessionId;

  useEffect(() => {
    if (isOpen && stillOpen === false) {
      void refetch();
    }
  }, [isOpen, refetch, stillOpen]);

  if (!sessionId) {
    return null;
  }

  const state = ((): ArnoldCardState => {
    if (error instanceof ApiError && error.status === 404) {
      return { status: "gone" };
    }

    // Read again because it ended elsewhere, and that read failed: the card
    // can't show it open any more, so it offers Try Again rather than staying
    // on a session the open Workout Session's read no longer names.
    const endedUnread = isOpen && stillOpen === false && !isFetching;

    if (session && !(endedUnread && error)) {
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
      failedTitle={t("arnold.cards.workoutSession.failed")}
      goneMessage={t("arnold.cards.workoutSession.gone")}
      loadingLabel={t("arnold.cards.workoutSession.loading")}
      skeleton={<WorkoutSessionSkeleton />}
      state={state}
    >
      {session ? <WorkoutSessionCardBody session={session} /> : null}
    </ArnoldCardShell>
  );
};
