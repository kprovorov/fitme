import {
  countLoggedSets,
  exerciseProgress,
  formatElapsed,
  workoutVolume,
} from "@fitme/core";
import { formatNumber, formatVolume } from "@fitme/i18n";
import { useIsFocused } from "expo-router";
import { useTranslation } from "react-i18next";
import { useWindowDimensions, View } from "react-native";

import { Text } from "~/components/ui/text";
import { useWithAddedSets, useWithoutRemovedSets } from "~/hooks/added-sets";
import type { Workout } from "~/hooks/queries/workouts";
import { useNow } from "~/hooks/use-now";
import { useI18n } from "~/lib/i18n";
import { cn } from "~/lib/utils";

interface WorkoutStatsProps {
  workout: Workout;
}

/** Lime once an exercise is done, grey until then (started or not). */
const SEGMENT_CLASS = {
  done: "bg-primary",
  "in-progress": "bg-muted-foreground",
  todo: "bg-muted-foreground",
} as const;

/** Past this text scale the three stats don't fit side by side. */
const STACKED_FONT_SCALE = 1.4;

const Stat = ({
  label,
  stacked,
  value,
}: {
  label: string;
  stacked: boolean;
  value: string;
}) => (
  <View accessible className={cn("gap-1", !stacked && "flex-1")}>
    <Text variant="muted">{label}</Text>
    <Text adjustsFontSizeToFit numberOfLines={1} variant="small">
      {value}
    </Text>
  </View>
);

/**
 * Labelled values side by side, stacked once the text is too large: the
 * Workout's stats, and the Routine screen's planned ones.
 */
export const StatRow = ({
  stats,
}: {
  stats: { label: string; value: string }[];
}) => {
  const { fontScale } = useWindowDimensions();
  const stacked = fontScale > STACKED_FONT_SCALE;

  return (
    <View className={stacked ? "gap-3" : "flex-row gap-2"}>
      {stats.map(({ label, value }) => (
        <Stat key={label} label={label} stacked={stacked} value={value} />
      ))}
    </View>
  );
};

/**
 * Duration (ticking while the Workout runs), volume and logged sets, then one
 * progress segment per exercise.
 */
const WorkoutStats = ({ workout: readWorkout }: WorkoutStatsProps) => {
  // A set being removed is no longer counted, whatever a read says meanwhile,
  // and an added set is, as the sets tables show it.
  const workout = useWithoutRemovedSets(useWithAddedSets(readWorkout));
  const { t } = useTranslation();
  const i18n = useI18n();
  const isFinished = !!workout.finished_at;
  // Ticks only while the Workout screen is on top, not under an exercise.
  const isFocused = useIsFocused();
  const now = useNow(!isFinished && isFocused);

  const startedAt = new Date(workout.started_at).getTime();

  const endedAt = workout.finished_at
    ? new Date(workout.finished_at).getTime()
    : now;

  const totalSets = workout.exercises.reduce(
    (total, exercise) => total + exercise.sets.length,
    0
  );

  const volume = workoutVolume(workout.exercises);

  const progress = workout.exercises
    .toSorted((a, b) => a.order - b.order)
    .map((exercise) => ({
      id: exercise.id,
      state: exerciseProgress(exercise.sets).state,
    }));

  const doneCount = progress.filter(({ state }) => state === "done").length;

  return (
    <View className="gap-sm">
      <StatRow
        stats={[
          {
            label: t("workout.stats.duration"),
            value: formatElapsed(endedAt - startedAt),
          },
          {
            label: t("workout.stats.volume"),
            value: formatVolume(i18n, volume, workout.weight_unit),
          },
          {
            label: t("workout.stats.sets"),
            value: `${formatNumber(i18n, countLoggedSets(workout))}/${formatNumber(i18n, totalSets)}`,
          },
        ]}
      />
      {progress.length > 0 && (
        <View className="gap-sm">
          <View
            accessibilityElementsHidden
            className="flex-row gap-2"
            importantForAccessibility="no-hide-descendants"
          >
            {progress.map(({ id, state }) => (
              <View
                className={cn("h-1 flex-1 rounded-full", SEGMENT_CLASS[state])}
                key={id}
              />
            ))}
          </View>
          <Text variant="muted">
            {t("workout.stats.exercisesDone", {
              count: progress.length,
              done: doneCount,
            })}
          </Text>
        </View>
      )}
    </View>
  );
};

export default WorkoutStats;
