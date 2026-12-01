import { formatCount } from "@fitme/i18n";
import { useRouter } from "expo-router";
import type React from "react";
import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";

import ExerciseImage from "~/components/exercises/exercise-image";
import { SymbolImage } from "~/components/symbol-image";
import { Text } from "~/components/ui/text";
import { shownExercise } from "~/hooks/queries/library";
import type { ShownExercise } from "~/hooks/queries/library";
import type {
  WorkoutSessionExercise,
  WorkoutSessionHistory,
  WorkoutSessionHistoryEntry,
} from "~/hooks/queries/workout-sessions";
import { useStackedLayout } from "~/hooks/stacked-layout";
import { useI18n } from "~/lib/i18n";
import { spokenPersonalRecords } from "~/lib/personal-records";

/** The row's thumbnail (Figma's ExerciseThumbnail at the Summary's size). */
const THUMBNAIL_SIZE = 50;
const THUMBNAIL_RADIUS = 10;

/**
 * How many lines a name wraps to, as Figma's Long Names state shows it; at
 * the accessibility text sizes it wraps in full, never cut.
 */
const NAME_LINES = 2;

interface WorkoutSessionSummaryExerciseRowProps {
  /** The Exercise as resolved by `useExercises`. */
  exercise: ShownExercise | undefined;
  /**
   * The Personal record the session earned for this Exercise, as History
   * read it, with the unit History's weights are in; `null` for none.
   */
  personalRecord: {
    record: WorkoutSessionHistoryEntry["personal_records"][number];
    weightUnit: WorkoutSessionHistory["weightUnit"];
  } | null;
  planId: string | null;
  sessionId: string;
  workoutId: string | null;
  workoutSessionExercise: WorkoutSessionExercise;
}

/**
 * One logged Exercise of the Summary's Exercises card (Figma's Summary
 * Exercise Row, 2185:869): its thumbnail, its name (two lines at most, in
 * full at the accessibility text sizes), its logged-set count and the PR
 * badge, and a chevron when it opens the Workout Session Exercise screen. VoiceOver reads it as one element: the
 * name and sets, then its record. A row that can't open (the session's Plan
 * or Workout is gone) isn't a button and has no chevron.
 */
const WorkoutSessionSummaryExerciseRow = ({
  exercise: resolved,
  personalRecord,
  planId,
  workoutId,
  sessionId,
  workoutSessionExercise,
}: WorkoutSessionSummaryExerciseRowProps) => {
  const router = useRouter();
  const i18n = useI18n();
  const { t } = useTranslation();
  const stacked = useStackedLayout();

  const exercise =
    resolved ?? shownExercise(workoutSessionExercise.exercise_slug, null);

  const setsLogged = workoutSessionExercise.sets.filter(
    (set) => set.reps_completed !== null
  ).length;

  const sets = formatCount(i18n, "sets", setsLogged);

  // The Exercise's screen lives under the session's Plan and Workout: none
  // once either is gone.
  const canOpen = Boolean(planId && workoutId);

  const label = t("workoutSummary.exercise", { name: exercise.name, sets });

  // Read after the rest of the row, as History's row reads its records.
  const accessibilityLabel = personalRecord
    ? t("history.entryWithRecords", {
        entry: label,
        records: spokenPersonalRecords({
          exerciseName: () => exercise.name,
          i18n,
          records: [personalRecord.record],
          weightUnit: personalRecord.weightUnit,
        }),
      })
    : label;

  const content: React.ReactNode = (
    <>
      <ExerciseImage
        exercise={exercise}
        radius={THUMBNAIL_RADIUS}
        size={THUMBNAIL_SIZE}
      />
      <View className="flex-1 gap-0.5">
        <Text
          className="text-headline text-foreground"
          numberOfLines={stacked ? undefined : NAME_LINES}
        >
          {exercise.name}
        </Text>
        <View className="flex-row flex-wrap items-center gap-x-2">
          <Text className="text-mono-subhead text-muted-foreground">
            {sets}
          </Text>
          {personalRecord ? (
            <View className="flex-row items-center gap-1">
              <SymbolImage
                className="text-footnote-emphasized text-primary"
                name="trophy.fill"
              />
              <Text className="text-footnote-emphasized text-primary">
                {t("history.personalRecord")}
              </Text>
            </View>
          ) : null}
        </View>
      </View>
      {canOpen ? (
        <SymbolImage
          className="text-footnote-emphasized text-muted-foreground shrink-0"
          name="chevron.right"
        />
      ) : null}
    </>
  );

  const testID = `summary-exercise-row-${workoutSessionExercise.id}`;

  if (!canOpen) {
    return (
      <View
        accessibilityLabel={accessibilityLabel}
        accessible
        className="px-sm min-h-18 flex-row items-center gap-3 py-3"
        testID={testID}
      >
        {content}
      </View>
    );
  }

  const handlePress = () => {
    router.push(
      `/plans/${planId}/workouts/${workoutId}/sessions/${sessionId}/exercises/${workoutSessionExercise.id}`
    );
  };

  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      className="px-sm active:bg-accent min-h-18 flex-row items-center gap-3 py-3"
      onPress={handlePress}
      testID={testID}
    >
      {content}
    </Pressable>
  );
};

export default WorkoutSessionSummaryExerciseRow;
