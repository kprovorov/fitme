import { formatCount } from "@fitme/i18n";
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";
import type { SFSymbol } from "sf-symbols-typescript";
import { ScopedVariables } from "uniwind";

import {
  ArnoldCardShell,
  SkeletonBar,
} from "~/components/chat/cards/card-shell";
import type { ArnoldCardState } from "~/components/chat/cards/card-shell";
import {
  ROUTINE_CARD,
  ROUTINE_CARD_MORE,
  shownRoutineIds,
} from "~/components/chat/cards/routine-card-result";
import type { ArnoldCardProps } from "~/components/chat/cards/types";
import ExerciseImage from "~/components/exercises/exercise-image";
import { SymbolImage } from "~/components/symbol-image";
import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import { Text } from "~/components/ui/text";
import { BlockedStart } from "~/components/workout-sessions/blocked-start";
import { shownExercise, useExercises } from "~/hooks/queries/library";
import { usePlanQuery } from "~/hooks/queries/plans";
import type { PlanWorkout } from "~/hooks/queries/plans";
import {
  useOpenWorkoutSessionQuery,
  useOwnOpenWorkoutSession,
} from "~/hooks/queries/workout-sessions";
import {
  openSessionPath,
  useStartWorkout,
  workoutSessionPath,
} from "~/hooks/start-workout";
import { useI18n } from "~/lib/i18n";

/** A thumbnail's side and corner radius, in points (Figma's ExerciseThumbnail). */
const THUMBNAIL_SIZE = 50;
const THUMBNAIL_RADIUS = 10;

/** How many thumbnails the card shows; past them, a "+N" chip. */
const SHOWN_THUMBNAILS = 4;

/** The skeleton's thumbnails, one per slot. */
const SKELETON_THUMBNAILS = ["a", "b", "c", "d"];

/** One of the Routine's details: an SF Symbol and its text (Figma's Meta). */
const MetaItem = ({ icon, label }: { icon: SFSymbol; label: string }) => (
  <View className="flex-row items-center gap-1 py-0.5">
    <SymbolImage
      className="text-footnote-emphasized text-foreground"
      name={icon}
    />
    <Text className="text-footnote-emphasized text-muted-foreground">
      {label}
    </Text>
  </View>
);

interface RoutineCardBodyProps {
  /** The Plan's Workout duration in minutes, `null` while it's unset. */
  durationMinutes: number | null;
  planId: string;
  routine: PlanWorkout;
}

/**
 * The Routine as it is now (Figma's `Card / Workout`): its name with a
 * chevron, its Exercise count and planned duration, its first Exercises'
 * thumbnails (four, then "+N"), all one button opening its Routine screen,
 * then Start, Continue for its own open Workout Session, or the blocked Start
 * while another Routine's is open.
 */
const RoutineCardBody = ({
  durationMinutes,
  planId,
  routine,
}: RoutineCardBodyProps) => {
  const router = useRouter();
  const { t } = useTranslation();
  const i18n = useI18n();

  const openSession = (sessionId: string) => {
    router.push(workoutSessionPath(planId, routine.id, sessionId));
  };

  // Start stays pressable while the open Workout Session is unknown (a
  // failed read never blocks); the API's 409 then alerts "Finish or discard
  // <Workout> first", with a way into that session.
  const { blockedBy, isStarting, startWorkout } = useStartWorkout(
    routine.id,
    openSession,
    { onContinueBlocking: (open) => router.push(openSessionPath(open)) }
  );

  const { isPending: isOpenSessionPending } = useOpenWorkoutSessionQuery();

  const ownOpenSession = useOwnOpenWorkoutSession(routine.id);

  const exercises = routine.exercises.toSorted((a, b) => a.order - b.order);

  const thumbnails = exercises.slice(0, SHOWN_THUMBNAILS);

  // Only the Exercises it draws are looked up.
  const shownBySlug = useExercises(
    thumbnails.map(({ exercise_slug }) => exercise_slug)
  );

  const hiddenCount = exercises.length - thumbnails.length;
  const exerciseCount = formatCount(i18n, "exercises", exercises.length);

  const openRoutine = () => {
    router.push(`/plans/${planId}/routines/${routine.id}`);
  };

  const actions = () => {
    if (ownOpenSession) {
      return (
        <Button
          accessibilityLabel={t("home.card.continueNamed", {
            name: routine.name,
          })}
          label={t("home.card.continue")}
          onPress={() => openSession(ownOpenSession.id)}
          size="lg"
        />
      );
    }

    if (blockedBy) {
      return (
        <BlockedStart
          blockedBy={blockedBy}
          onContinue={() => router.push(openSessionPath(blockedBy))}
        />
      );
    }

    return (
      <Button
        accessibilityLabel={t("home.card.startNamed", { name: routine.name })}
        isLoading={isStarting || isOpenSessionPending}
        label={t("home.card.start")}
        onPress={startWorkout}
        size="lg"
      />
    );
  };

  return (
    <Card testID={ROUTINE_CARD}>
      <View className="gap-sm">
        <Pressable
          accessibilityHint={t("workoutCard.openHint")}
          accessibilityLabel={[
            routine.name,
            exerciseCount,
            ...(durationMinutes === null
              ? []
              : [formatCount(i18n, "minutes", durationMinutes)]),
          ].join(", ")}
          accessibilityRole="button"
          className="gap-3 active:opacity-70"
          onPress={openRoutine}
        >
          <View className="gap-1">
            <View className="gap-xs flex-row items-center">
              <Text
                className="text-title-3-emphasized flex-1"
                numberOfLines={1}
              >
                {routine.name}
              </Text>
              <SymbolImage
                className="text-footnote-emphasized text-muted-foreground"
                name="chevron.right"
              />
            </View>
            <View className="gap-xs flex-row flex-wrap items-center">
              <MetaItem icon="bolt.fill" label={exerciseCount} />
              {durationMinutes === null ? null : (
                <MetaItem
                  icon="timer"
                  label={t("plannedWorkout.durationMinutes", {
                    minutes: durationMinutes,
                  })}
                />
              )}
            </View>
          </View>
          {thumbnails.length > 0 ? (
            <View className="gap-xs flex-row">
              {thumbnails.map(({ exercise_slug, id }) => (
                <ExerciseImage
                  exercise={
                    shownBySlug[exercise_slug] ??
                    shownExercise(exercise_slug, null)
                  }
                  key={id}
                  radius={THUMBNAIL_RADIUS}
                  size={THUMBNAIL_SIZE}
                />
              ))}
              {hiddenCount > 0 ? (
                <ScopedVariables
                  variables={{
                    "--routine-card-thumbnail-radius": THUMBNAIL_RADIUS,
                    "--routine-card-thumbnail-size": THUMBNAIL_SIZE,
                  }}
                >
                  <View
                    className="bg-secondary size-(--routine-card-thumbnail-size) items-center justify-center rounded-(--routine-card-thumbnail-radius)"
                    testID={ROUTINE_CARD_MORE}
                  >
                    <Text className="text-mono-subhead text-muted-foreground">
                      {t("plans.more", { count: hiddenCount })}
                    </Text>
                  </View>
                </ScopedVariables>
              ) : null}
            </View>
          ) : null}
        </Pressable>
        {actions()}
      </View>
    </Card>
  );
};

/** The skeleton (Figma's `Card / Workout / loading`). */
const RoutineSkeleton = () => (
  <View className="gap-sm">
    <View className="gap-xs">
      <SkeletonBar className="h-4 w-3/5" />
      <SkeletonBar className="h-3 w-1/3" />
    </View>
    <View className="gap-xs flex-row">
      {SKELETON_THUMBNAILS.map((key) => (
        <View className="bg-muted size-12.5 rounded-lg" key={key} />
      ))}
    </View>
    <View className="bg-muted h-12.5 rounded-xl" />
  </View>
);

/**
 * Arnold's Routine card (ADR 0027, ADR 0029), drawn from a `show_routine`
 * result, or from a `show_workout` one a Conversation saved before the app
 * announced `routine`: the Routine as it is now, read through its Plan's
 * query with the ids Arnold answered, so a renamed one shows its new name and
 * a removed one (or one whose Plan is gone) says so. Tapping it opens the
 * Routine screen, and Start starts it through the app's shared start logic.
 * Its text still says Workout until the app's copy switches.
 */
export const RoutineCard = ({ result }: ArnoldCardProps) => {
  const { t } = useTranslation();
  const ids = shownRoutineIds(result);

  const {
    data: plan,
    error,
    isFetching,
    refetch,
  } = usePlanQuery({
    enabled: ids !== null,
    variables: { id: ids?.planId ?? "" },
  });

  if (!ids) {
    return null;
  }

  const routine = plan?.workouts.find(({ id }) => id === ids.routineId);

  const state = ((): ArnoldCardState => {
    if (plan === undefined) {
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
    }

    return routine ? { status: "shown" } : { status: "gone" };
  })();

  return (
    <ArnoldCardShell
      failedTitle={t("arnold.cards.workout.failed")}
      goneMessage={t("arnold.cards.workout.gone")}
      loadingLabel={t("plans.loadingPlan")}
      skeleton={<RoutineSkeleton />}
      state={state}
    >
      {plan && routine ? (
        <RoutineCardBody
          durationMinutes={plan.workout_duration}
          planId={plan.id}
          routine={routine}
        />
      ) : null}
    </ArnoldCardShell>
  );
};
