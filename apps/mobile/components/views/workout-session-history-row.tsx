import {
  formatCount,
  formatDate,
  formatVolume,
  formatWorkoutDuration,
  spokenVolume,
} from "@fitme/i18n";
import { Link } from "expo-router";
import type { Href } from "expo-router";
import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";

import { SymbolImage } from "~/components/symbol-image";
import { Badge } from "~/components/ui/badge";
import { Text } from "~/components/ui/text";
import { useExercises } from "~/hooks/queries/library";
import type {
  WorkoutSessionHistory,
  WorkoutSessionHistoryEntry,
} from "~/hooks/queries/workout-sessions";
import { useStackedLayout } from "~/hooks/stacked-layout";
import { useI18n } from "~/lib/i18n";
import { spokenPersonalRecords } from "~/lib/personal-records";
import { cn } from "~/lib/utils";

/** The row's disclosure indicator. */
const Chevron = () => (
  <SymbolImage
    className="text-body-emphasized text-primary"
    name="chevron.right"
  />
);

/** What the row reads of a Workout Session's History entry. */
export type WorkoutSessionHistoryRowEntry = Pick<
  WorkoutSessionHistoryEntry,
  | "finished_at"
  | "id"
  | "logged_set_count"
  | "personal_records"
  | "started_at"
  | "volume"
  | "workout"
>;

interface WorkoutSessionHistoryRowProps {
  /** Extra classes for the row's button (a card's padding, so all of it taps). */
  className?: string;
  entry: WorkoutSessionHistoryRowEntry;
  /** Where a tap goes: its Workout Summary unless the caller says otherwise. */
  href?: Href;
  /** The unit the Personal records' weights are in, when not `weightUnit`. */
  recordsWeightUnit?: WorkoutSessionHistory["weightUnit"];
  testID?: string;
  weightUnit: WorkoutSessionHistory["weightUnit"];
}

/**
 * A finished Workout Session in History, after Figma's HistoryEntry: a date
 * tile, the Workout's name with a PR badge when it earned a Personal record,
 * how long it took, its logged sets and volume, opening its Workout Summary.
 * VoiceOver reads each record's Exercise and result after the rest.
 */
const WorkoutSessionHistoryRow = ({
  className,
  entry,
  href,
  recordsWeightUnit,
  testID,
  weightUnit,
}: WorkoutSessionHistoryRowProps) => {
  const i18n = useI18n();
  const { t } = useTranslation();
  const stacked = useStackedLayout();
  const startedAt = new Date(entry.started_at);
  const name = entry.workout?.name ?? t("history.untitledWorkout");

  // History lists finished sessions only; Arnold's card can show an open one.
  const duration = entry.finished_at
    ? formatWorkoutDuration(i18n, entry.started_at, entry.finished_at)
    : t("history.inProgress");

  const sets = formatCount(i18n, "sets", entry.logged_set_count);

  const details = [
    duration,
    sets,
    formatVolume(i18n, entry.volume, weightUnit),
  ];

  const records = entry.personal_records;

  const exercises = useExercises(
    records.map(({ exercise_slug }) => exercise_slug)
  );

  const label = t("history.entry", {
    date: formatDate(i18n, startedAt, "weekdayDayMonth"),
    duration,
    name,
    sets,
    volume: spokenVolume(i18n, entry.volume, weightUnit),
  });

  const dateTile = (
    <View className="border-continuous bg-secondary min-h-11 min-w-11 items-center justify-center rounded-xl px-1">
      <Text variant="muted">{formatDate(i18n, startedAt, "weekday")}</Text>
      <Text variant="large">{formatDate(i18n, startedAt, "dayOfMonth")}</Text>
    </View>
  );

  return (
    <Link asChild href={href ?? `/workout-sessions/${entry.id}/summary`}>
      <Pressable
        accessibilityLabel={
          records.length > 0
            ? t("history.entryWithRecords", {
                entry: label,
                records: spokenPersonalRecords({
                  exerciseName: (slug) => exercises[slug]?.name ?? slug,
                  i18n,
                  records,
                  weightUnit: recordsWeightUnit ?? weightUnit,
                }),
              })
            : label
        }
        accessibilityRole="button"
        className={cn(
          stacked
            ? "gap-xs active:opacity-80"
            : "gap-sm flex-row items-center active:opacity-80",
          className
        )}
        testID={testID}
      >
        {stacked ? (
          <View className="gap-sm flex-row items-center justify-between">
            {dateTile}
            <Chevron />
          </View>
        ) : (
          dateTile
        )}
        <View className={stacked ? "gap-0.5" : "flex-1 gap-0.5"}>
          <View className="gap-xs flex-row flex-wrap items-center">
            <Text className="shrink" variant="large">
              {name}
            </Text>
            {records.length > 0 ? (
              <Badge icon="trophy.fill">
                <Text>{t("history.personalRecord")}</Text>
              </Badge>
            ) : null}
          </View>
          <Text variant="muted">{details.join(" · ")}</Text>
        </View>
        {stacked ? null : <Chevron />}
      </Pressable>
    </Link>
  );
};

export default WorkoutSessionHistoryRow;
