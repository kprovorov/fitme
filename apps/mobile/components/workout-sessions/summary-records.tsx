import { Fragment } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { SymbolImage } from "~/components/symbol-image";
import { Card } from "~/components/ui/card";
import { Separator } from "~/components/ui/separator";
import { Text } from "~/components/ui/text";
import type { WorkoutSession } from "~/hooks/queries/workout-sessions";
import { useStackedLayout } from "~/hooks/stacked-layout";
import { useI18n } from "~/lib/i18n";
import type { PersonalRecord } from "~/lib/personal-records";
import { recordResultText, spokenPersonalRecord } from "~/lib/personal-records";

export const SUMMARY_RECORDS = "summary-records";
export const SUMMARY_RECORD_ROW = "summary-record-row";

/**
 * How many lines a name wraps to, as Figma's Long Names state shows it; at
 * the accessibility text sizes it wraps in full, never cut.
 */
const NAME_LINES = 2;

interface SummaryRecordsProps {
  /** Opened by the app's own Finish: "New Records", else "Records". */
  isCelebration: boolean;
  /** Each record's Exercise name, by its slug. */
  exerciseName: (slug: string) => string;
  /** The session's records, in its Exercise order. */
  records: readonly PersonalRecord[];
  /** The unit the session's weights are in. */
  weightUnit: WorkoutSession["weight_unit"];
}

/**
 * The Workout Summary's records (Figma's Group · New Records, 2189:23841): a
 * heading over one card with a row per Personal record the session earned,
 * its trophy, its Exercise's name and the result. Nothing at all with none.
 * Rows aren't buttons; VoiceOver reads each as its Exercise and its result,
 * the unit spelled out, as History reads a record.
 */
const SummaryRecords = ({
  exerciseName,
  isCelebration,
  records,
  weightUnit,
}: SummaryRecordsProps) => {
  const { t } = useTranslation();
  const i18n = useI18n();
  const stacked = useStackedLayout();

  if (records.length === 0) {
    return null;
  }

  return (
    <View className="gap-xs" testID={SUMMARY_RECORDS}>
      <View className="px-lg">
        <Text
          accessibilityRole="header"
          className="text-title-3-emphasized text-foreground"
        >
          {isCelebration
            ? t("workoutSummary.newRecords")
            : t("workoutSummary.records")}
        </Text>
      </View>
      <View className="px-sm">
        <Card padding="none">
          <View className="py-1">
            {records.map((record, index) => {
              const name = exerciseName(record.exercise_slug);

              return (
                <Fragment key={record.exercise_slug}>
                  {index > 0 && <Separator className="mr-sm ml-15 w-auto" />}
                  <View
                    accessibilityLabel={spokenPersonalRecord({
                      exerciseName: name,
                      i18n,
                      record,
                      weightUnit,
                    })}
                    accessible
                    className="px-sm flex-row items-center gap-3 py-3"
                    testID={SUMMARY_RECORD_ROW}
                  >
                    {/* Figma's Trophy Tile: a `primary` tint at 16% under the lime trophy. */}
                    <View className="size-8 shrink-0 items-center justify-center rounded-full">
                      <View className="bg-primary absolute inset-0 rounded-full opacity-16" />
                      <SymbolImage
                        className="text-subhead text-primary"
                        name="trophy.fill"
                      />
                    </View>
                    <View className="flex-1 gap-0.5">
                      <Text
                        className="text-body text-foreground"
                        numberOfLines={stacked ? undefined : NAME_LINES}
                      >
                        {name}
                      </Text>
                      <Text className="text-mono-subhead text-muted-foreground">
                        {recordResultText(i18n, record, weightUnit)}
                      </Text>
                    </View>
                  </View>
                </Fragment>
              );
            })}
          </View>
        </Card>
      </View>
    </View>
  );
};

export default SummaryRecords;
