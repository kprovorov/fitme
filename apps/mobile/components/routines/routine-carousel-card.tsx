import { formatCount } from "@fitme/i18n";
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";
import type { SFSymbol } from "sf-symbols-typescript";
import { ScopedVariables } from "uniwind";

import ExerciseImage from "~/components/exercises/exercise-image";
import { MuscleBadges } from "~/components/routines/muscle-badges";
import { SymbolImage } from "~/components/symbol-image";
import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import { Text } from "~/components/ui/text";
import { BlockedStart } from "~/components/workout-sessions/blocked-start";
import { shownExercise, useExerciseLookups } from "~/hooks/queries/library";
import type { PlanExercise, PlanRoutine } from "~/hooks/queries/plans";
import {
  useOpenWorkoutSessionQuery,
  useOwnOpenWorkoutSession,
} from "~/hooks/queries/workout-sessions";
import { useStackedLayout } from "~/hooks/stacked-layout";
import {
  openSessionPath,
  useStartWorkout,
  workoutSessionPath,
} from "~/hooks/start-workout";
import { useChoiceLabels } from "~/lib/choices";
import { useI18n } from "~/lib/i18n";
import { plannedMuscleGroupsOf } from "~/lib/muscles-trained";
import { cn } from "~/lib/utils";

/** The thumbnail grid's slots: two rows of two; past four, the last reads "+N". */
export const THUMBNAIL_SLOTS = 4;

/** A thumbnail's side and its corner radius (Figma's ExerciseThumbnail). */
const THUMBNAIL_SIZE = 50;
const THUMBNAIL_RADIUS = 10;

/** The `xs` spacing token: the gap between thumbnails. */
const THUMBNAIL_GAP = 8;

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

/** A slot of the thumbnail grid: an Exercise, "+N", or blank. */
type ThumbnailSlot = { key: string } & (
  | { exercise: PlanExercise; kind: "exercise" }
  | { behind: PlanExercise; count: number; kind: "more" }
  | { kind: "blank" }
);

/**
 * The grid's four slots: up to four Exercises in order, the rest blank; past
 * four, three Exercises and "+N" (the Exercise count less three), drawn over
 * the fourth Exercise's faded thumbnail.
 */
const thumbnailSlotsOf = (exercises: readonly PlanExercise[]) =>
  Array.from({ length: THUMBNAIL_SLOTS }, (_, index): ThumbnailSlot => {
    const exercise = exercises[index];

    if (!exercise) {
      return { key: `blank-${index}`, kind: "blank" };
    }

    if (index === THUMBNAIL_SLOTS - 1 && exercises.length > THUMBNAIL_SLOTS) {
      return {
        behind: exercise,
        count: exercises.length - (THUMBNAIL_SLOTS - 1),
        key: "more",
        kind: "more",
      };
    }

    return { exercise, key: exercise.id, kind: "exercise" };
  });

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
  routine: PlanRoutine;
}

/**
 * A Routine on the Workout tab's carousel (the iOS Figma file's `Routine
 * Card`): a 2×2 grid of its Exercises' thumbnails (the fourth "+N" past
 * four), beside its name (two lines at most), its Exercise count and the
 * Plan's duration (left out while that's unset, ADR 0017), and one line of
 * its planned Muscle groups (its Exercises' primary groups, most planned sets
 * first), all one button opening its Routine screen, read with every group.
 * Under it Start (`play.fill`, a new Workout Session through
 * `useStartWorkout`), or Continue for its own open Workout Session: lime on
 * the Next Routine's card, outlined on the others. The Next Routine's card
 * shows the blocked Start while another Routine's session is open; the
 * others still ask the API, whose 409 alerts.
 */
const RoutineCarouselCard = ({
  durationMinutes,
  isNext,
  planId,
  routine,
}: RoutineCarouselCardProps) => {
  const router = useRouter();
  const { t } = useTranslation();
  const i18n = useI18n();
  const labels = useChoiceLabels();
  const stacked = useStackedLayout();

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

  // Every Exercise is looked up: the badges count them all.
  const { lookups } = useExerciseLookups(
    exercises.map(({ exercise_slug }) => exercise_slug)
  );

  const shownBySlug = Object.fromEntries(
    lookups.map((lookup) => [
      lookup.slug,
      shownExercise(
        lookup.slug,
        lookup.status === "shown" ? lookup.exercise : null
      ),
    ])
  );

  // An Exercise not resolved (yet, or ever: the Library doesn't have it)
  // adds none. The lookups go out together, so the badges come in at once.
  const muscleGroups = plannedMuscleGroupsOf(exercises, shownBySlug);

  const badges = muscleGroups.map(({ group }) => ({
    key: group,
    name: labels.muscleGroup(group),
  }));

  const exerciseCount = formatCount(i18n, "exercises", exercises.length);

  const openRoutine = () => {
    router.push(`/plans/${planId}/routines/${routine.id}`);
  };

  const variant = isNext ? "default" : "secondary";

  const renderSlot = (slot: ThumbnailSlot) => {
    if (slot.kind === "blank") {
      return (
        <View className="size-(--routine-card-thumbnail)" key={slot.key} />
      );
    }

    if (slot.kind === "more") {
      return (
        <View
          className="bg-secondary size-(--routine-card-thumbnail) items-center justify-center overflow-hidden rounded-(--routine-card-thumbnail-radius)"
          key={slot.key}
          testID={`routine-card-more-${routine.id}`}
        >
          <View
            accessibilityElementsHidden
            className="absolute inset-0 opacity-20"
            importantForAccessibility="no-hide-descendants"
          >
            <ExerciseImage
              exercise={
                shownBySlug[slot.behind.exercise_slug] ??
                shownExercise(slot.behind.exercise_slug, null)
              }
              radius={THUMBNAIL_RADIUS}
              size={THUMBNAIL_SIZE}
            />
          </View>
          <Text className="text-subhead-emphasized">
            {t("home.card.moreExercises", { count: slot.count })}
          </Text>
        </View>
      );
    }

    return (
      <ExerciseImage
        exercise={
          shownBySlug[slot.exercise.exercise_slug] ??
          shownExercise(slot.exercise.exercise_slug, null)
        }
        key={slot.key}
        radius={THUMBNAIL_RADIUS}
        size={THUMBNAIL_SIZE}
      />
    );
  };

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
        icon="play.fill"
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

  const slots = thumbnailSlotsOf(exercises);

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
            ...(badges.length > 0
              ? [
                  t("home.card.muscleGroups", {
                    muscleGroups: badges.map(({ name }) => name).join(", "),
                  }),
                ]
              : []),
          ].join(", ")}
          accessibilityRole="button"
          className={cn(
            "gap-sm active:opacity-70",
            // At an accessibility text size the header column beside the grid
            // can no longer hold its words, so the grid sits above it.
            stacked ? "flex-col" : "flex-row items-start"
          )}
          onPress={openRoutine}
          testID={`routine-card-open-${routine.id}`}
        >
          <ScopedVariables
            variables={{
              "--routine-card-grid": 2 * THUMBNAIL_SIZE + THUMBNAIL_GAP,
              "--routine-card-thumbnail": THUMBNAIL_SIZE,
              "--routine-card-thumbnail-radius": THUMBNAIL_RADIUS,
            }}
          >
            <View
              className="gap-xs w-(--routine-card-grid) flex-row flex-wrap"
              testID={`routine-card-thumbnails-${routine.id}`}
            >
              {slots.map(renderSlot)}
            </View>
          </ScopedVariables>
          <View className={cn("gap-xs", !stacked && "flex-1")}>
            <Text
              className="text-title-3-emphasized"
              numberOfLines={2}
              testID={`routine-card-name-${routine.id}`}
            >
              {routine.name}
            </Text>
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
            <MuscleBadges
              badges={badges}
              testID={`routine-card-muscles-${routine.id}`}
            />
          </View>
        </Pressable>
        {renderAction()}
      </View>
    </Card>
  );
};

export default RoutineCarouselCard;
