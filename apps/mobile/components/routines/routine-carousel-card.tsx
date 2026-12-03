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
import type { PlanRoutine } from "~/hooks/queries/plans";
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

interface RoutineCarouselCardProps {
  /** The Plan's Workout duration in minutes, `null` when it's unset. */
  durationMinutes: number | null;
  /**
   * Whether it's the Next Routine's card (the carousel's first): the only
   * one with the lime Start or Continue, and the one showing Start blocked
   * while a Routine outside the Plan is in progress.
   */
  isNext: boolean;
  /** The Plan the Routine is in. */
  planId: string;
  /** The card's width, in points, which its thumbnails are sized for. */
  width: number;
  routine: PlanRoutine;
}

/**
 * A Routine on the Workout tab's carousel (Figma `Workout Card`): its name
 * with a chevron, its Exercise count and the Plan's duration (left out while
 * that's unset, ADR 0017), and its Exercises' thumbnails in order (six slots,
 * the last "+N" past them), all one button opening its Routine screen. Under
 * it Start (a new Workout Session through `useStartWorkout`), or Continue for
 * its own open Workout Session: lime on the Next Routine's card, outlined on
 * the others. The Next Routine's card shows the blocked Start while another
 * Routine's session is open; the others still ask the API, whose 409 alerts.
 */
const RoutineCarouselCard = ({
  durationMinutes,
  isNext,
  planId,
  width,
  routine,
}: RoutineCarouselCardProps) => {
  const router = useRouter();
  const { t } = useTranslation();
  const i18n = useI18n();

  const openSession = (sessionId: string) => {
    router.push(workoutSessionPath(planId, routine.id, sessionId));
  };

  const { blockedBy, isStarting, startWorkout } = useStartWorkout(
    routine.id,
    openSession,
    { onContinueBlocking: (open) => router.push(openSessionPath(open)) }
  );

  const { isPending: isOpenSessionPending } = useOpenWorkoutSessionQuery();
  const ownOpenSession = useOwnOpenWorkoutSession(routine.id);

  const exercises = routine.exercises.toSorted((a, b) => a.order - b.order);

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

  const openRoutine = () => {
    router.push(`/plans/${planId}/routines/${routine.id}`);
  };

  const variant = isNext ? "default" : "secondary";

  const renderAction = () => {
    if (ownOpenSession) {
      return (
        <Button
          accessibilityLabel={t("home.card.continueNamed", {
            name: routine.name,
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
        accessibilityLabel={t("home.card.startNamed", { name: routine.name })}
        // The Next Routine's Start waits for the open Workout Session, so it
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
    <Card className="flex-1" testID={`routine-card-${routine.id}`}>
      <View className="gap-sm flex-1 justify-between">
        <Pressable
          accessibilityHint={t("routineCard.openHint")}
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
          testID={`routine-card-open-${routine.id}`}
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
                  label={t("plannedRoutine.durationMinutes", {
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
                    "--routine-card-thumbnail-radius": THUMBNAIL_RADIUS,
                    "--routine-card-thumbnail-size": size,
                  }}
                >
                  <View
                    className="bg-secondary size-(--routine-card-thumbnail-size) items-center justify-center rounded-(--routine-card-thumbnail-radius)"
                    testID={`routine-card-more-${routine.id}`}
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

export default RoutineCarouselCard;
