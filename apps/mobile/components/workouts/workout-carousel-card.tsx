import { formatCount } from "@fitme/i18n";
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";
import type { SFSymbol } from "sf-symbols-typescript";
import { ScopedVariables } from "uniwind";

import ExerciseImage from "~/components/exercises/exercise-image";
import { SymbolImage } from "~/components/symbol-image";
import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import { Text } from "~/components/ui/text";
import { BlockedStart } from "~/components/workout-sessions/blocked-start";
import { shownExercise, useExercises } from "~/hooks/queries/library";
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

/** How many slots the thumbnail row has; past them, the last reads "+N". */
export const THUMBNAIL_SLOTS = 6;

/** A thumbnail's largest side and its corner radius (Figma's ExerciseThumbnail). */
const THUMBNAIL_MAX_SIZE = 50;
const THUMBNAIL_RADIUS = 10;

/** The card's padding (`sm`) on each side, and the gap between slots (`xs`). */
const CARD_PADDING = 16;
const THUMBNAIL_GAP = 8;

/**
 * A slot's side: Figma's 50 pt where six fit the card's width, smaller on a
 * narrower phone, so the row never runs past the card.
 */
const thumbnailSize = (cardWidth: number) =>
  Math.min(
    THUMBNAIL_MAX_SIZE,
    Math.floor(
      (cardWidth - 2 * CARD_PADDING - (THUMBNAIL_SLOTS - 1) * THUMBNAIL_GAP) /
        THUMBNAIL_SLOTS
    )
  );

/** One of the Workout's details: an SF Symbol and its text (Figma's Meta). */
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

interface WorkoutCarouselCardProps {
  /** The Plan's Workout duration in minutes, `null` when it's unset. */
  durationMinutes: number | null;
  /**
   * Whether it's the Next Workout's card (the carousel's first): the only
   * one with the lime Start or Continue, and the one showing Start blocked
   * while a Workout outside the Plan is in progress.
   */
  isNext: boolean;
  /** The Plan the Workout is in. */
  planId: string;
  /** The card's width, in points, which its thumbnails are sized for. */
  width: number;
  workout: PlanWorkout;
}

/**
 * A Workout on the Workout tab's carousel (Figma `Workout Card`): its name
 * with a chevron, its Exercise count and the Plan's duration (left out while
 * that's unset, ADR 0017), and its Exercises' thumbnails in order (six slots,
 * the last "+N" past them), all one button opening its Workout screen. Under
 * it Start (a new Workout Session through `useStartWorkout`), or Continue for
 * its own open Workout Session: lime on the Next Workout's card, outlined on
 * the others. The Next Workout's card shows the blocked Start while another
 * Workout's session is open; the others still ask the API, whose 409 alerts.
 */
const WorkoutCarouselCard = ({
  durationMinutes,
  isNext,
  planId,
  width,
  workout,
}: WorkoutCarouselCardProps) => {
  const router = useRouter();
  const { t } = useTranslation();
  const i18n = useI18n();

  const openSession = (sessionId: string) => {
    router.push(workoutSessionPath(planId, workout.id, sessionId));
  };

  const { blockedBy, isStarting, startWorkout } = useStartWorkout(
    workout.id,
    openSession,
    { onContinueBlocking: (open) => router.push(openSessionPath(open)) }
  );

  const { isPending: isOpenSessionPending } = useOpenWorkoutSessionQuery();
  const ownOpenSession = useOwnOpenWorkoutSession(workout.id);

  const exercises = workout.exercises.toSorted((a, b) => a.order - b.order);

  // Six slots: every Exercise when they fit, else five and "+N" in the last.
  const thumbnails =
    exercises.length > THUMBNAIL_SLOTS
      ? exercises.slice(0, THUMBNAIL_SLOTS - 1)
      : exercises;

  const hiddenCount = exercises.length - thumbnails.length;

  // Only the Exercises it draws are looked up.
  const shownBySlug = useExercises(
    thumbnails.map(({ exercise_slug }) => exercise_slug)
  );

  const exerciseCount = formatCount(i18n, "exercises", exercises.length);
  const size = thumbnailSize(width);

  const openWorkout = () => {
    router.push(`/plans/${planId}/routines/${workout.id}`);
  };

  const variant = isNext ? "default" : "secondary";

  const renderAction = () => {
    if (ownOpenSession) {
      return (
        <Button
          accessibilityLabel={t("home.card.continueNamed", {
            name: workout.name,
          })}
          label={t("home.card.continue")}
          onPress={() => openSession(ownOpenSession.id)}
          size="lg"
          variant={variant}
        />
      );
    }

    if (isNext && blockedBy) {
      return (
        <BlockedStart
          blockedBy={blockedBy}
          onContinue={() => router.push(openSessionPath(blockedBy))}
        />
      );
    }

    return (
      <Button
        accessibilityLabel={t("home.card.startNamed", { name: workout.name })}
        // The Next Workout's Start waits for the open Workout Session, so it
        // never shows lime and then blocked (a failed read never blocks).
        isLoading={isStarting || (isNext && isOpenSessionPending)}
        label={t("home.card.start")}
        onPress={startWorkout}
        size="lg"
        variant={variant}
      />
    );
  };

  return (
    <Card className="flex-1" testID={`workout-card-${workout.id}`}>
      <View className="gap-sm flex-1 justify-between">
        <Pressable
          accessibilityHint={t("workoutCard.openHint")}
          accessibilityLabel={[
            workout.name,
            exerciseCount,
            ...(durationMinutes === null
              ? []
              : [formatCount(i18n, "minutes", durationMinutes)]),
          ].join(", ")}
          accessibilityRole="button"
          className="gap-3 active:opacity-70"
          onPress={openWorkout}
          testID={`workout-card-open-${workout.id}`}
        >
          <View className="gap-1">
            <View className="gap-xs flex-row items-center">
              <Text
                className="text-title-3-emphasized flex-1"
                numberOfLines={1}
              >
                {workout.name}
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
                  size={size}
                />
              ))}
              {hiddenCount > 0 ? (
                <ScopedVariables
                  variables={{
                    "--workout-card-thumbnail-radius": THUMBNAIL_RADIUS,
                    "--workout-card-thumbnail-size": size,
                  }}
                >
                  <View
                    className="bg-secondary size-(--workout-card-thumbnail-size) items-center justify-center rounded-(--workout-card-thumbnail-radius)"
                    testID={`workout-card-more-${workout.id}`}
                  >
                    <Text className="text-mono-subhead text-muted-foreground">
                      {t("home.card.moreExercises", { count: hiddenCount })}
                    </Text>
                  </View>
                </ScopedVariables>
              ) : null}
            </View>
          ) : null}
        </Pressable>
        {renderAction()}
      </View>
    </Card>
  );
};

export default WorkoutCarouselCard;
