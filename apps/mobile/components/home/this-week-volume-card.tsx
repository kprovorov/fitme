import type { ThisWeekDay } from "@fitme/core";
import {
  formatCompactVolume,
  formatDate,
  spokenCompactVolume,
} from "@fitme/i18n";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import {
  DAY_INITIAL_MAX_FONT_SCALE,
  ThisWeekCardTitle,
  UNAVAILABLE,
} from "~/components/home/this-week-card-title";
import { Card } from "~/components/ui/card";
import { Text } from "~/components/ui/text";
import type { WorkoutSessionHistory } from "~/hooks/queries/workout-sessions";
import { useI18n } from "~/lib/i18n";
import { cn } from "~/lib/utils";

export const THIS_WEEK_VOLUME_CARD = "this-week-volume-card";
export const THIS_WEEK_VOLUME = "this-week-volume";
export const THIS_WEEK_VOLUME_BAR = "this-week-volume-bar";

/** A bar's track: Figma's 44 pt, the tallest a day's bar gets. */
const TRACK_HEIGHT = 44;

/** The stub a day without a bar shows, and the shortest a trained day's is. */
const MIN_BAR_HEIGHT = 4;

/** A day's bar, scaled to the week's biggest day; a stub on a day off. */
const barHeightOf = (day: ThisWeekDay, maxVolume: number) =>
  day.trained && maxVolume > 0
    ? Math.max(
        MIN_BAR_HEIGHT,
        Math.round((TRACK_HEIGHT * day.volume) / maxVolume)
      )
    : MIN_BAR_HEIGHT;

interface ThisWeekVolumeCardProps {
  /** This week's days, from the This Week helper. */
  days: ThisWeekDay[];
  /** This week's volume; `null` while History is unread. */
  volume: number | null;
  weightUnit: WorkoutSessionHistory["weightUnit"] | null;
}

/**
 * The Volume card: this week's volume in its compact form (`14.2 t`), in the
 * summaries' unit, over a bar for each day Monday–Sunday scaled to the week's
 * biggest day (lime on a trained day, a grey stub otherwise). Unread, the
 * value is "—" and every bar a stub. Read by VoiceOver as one element, the
 * volume spelled out; the bars are drawing only.
 */
export const ThisWeekVolumeCard = ({
  days,
  volume,
  weightUnit,
}: ThisWeekVolumeCardProps) => {
  const { t } = useTranslation();
  const i18n = useI18n();
  const known = volume !== null && weightUnit !== null;
  const maxVolume = Math.max(0, ...days.map((day) => day.volume));

  return (
    <Card className="min-h-38 flex-1 justify-between">
      <View
        accessibilityLabel={t("home.thisWeek.volume.label", {
          volume: known
            ? spokenCompactVolume(i18n, volume, weightUnit)
            : t("profile.totals.unavailable"),
        })}
        accessible
        className="gap-sm flex-1 justify-between"
        testID={THIS_WEEK_VOLUME_CARD}
      >
        <View className="gap-1">
          <ThisWeekCardTitle
            icon="dumbbell.fill"
            title={t("history.stats.volume")}
          />
          <Text
            adjustsFontSizeToFit
            className="text-mono-title-2-semibold"
            numberOfLines={1}
            testID={THIS_WEEK_VOLUME}
          >
            {known
              ? formatCompactVolume(i18n, volume, weightUnit)
              : UNAVAILABLE}
          </Text>
        </View>
        <View
          accessibilityElementsHidden
          className="flex-row items-end"
          importantForAccessibility="no-hide-descendants"
        >
          {days.map((day) => {
            const trained = known && day.trained;

            return (
              <View
                className="min-w-4 flex-1 items-center gap-1"
                key={day.date.toISOString()}
              >
                <View className="h-11 items-center justify-end">
                  <View
                    className={cn(
                      "w-3 rounded-full",
                      trained ? "bg-primary" : "bg-secondary"
                    )}
                    style={{
                      height: trained
                        ? barHeightOf(day, maxVolume)
                        : MIN_BAR_HEIGHT,
                    }}
                    testID={THIS_WEEK_VOLUME_BAR}
                  />
                </View>
                <Text
                  className="text-caption-2 text-muted-foreground"
                  maxFontSizeMultiplier={DAY_INITIAL_MAX_FONT_SCALE}
                >
                  {formatDate(i18n, day.date, "narrowWeekday")}
                </Text>
              </View>
            );
          })}
        </View>
      </View>
    </Card>
  );
};
