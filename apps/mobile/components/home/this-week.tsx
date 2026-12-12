import { thisWeek } from "@fitme/core";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { ThisWeekMusclesCard } from "~/components/home/this-week-muscles-card";
import { ThisWeekTimeCard } from "~/components/home/this-week-time-card";
import { ThisWeekVolumeCard } from "~/components/home/this-week-volume-card";
import { H3 } from "~/components/ui/typography";
import { WEEKLY_GOALS_QUERY_KEY } from "~/hooks/queries/weekly-goals";
import type { WeeklyGoals } from "~/hooks/queries/weekly-goals";
import type { WorkoutSessionHistory } from "~/hooks/queries/workout-sessions";
import { useStackedLayout } from "~/hooks/stacked-layout";
import { useNow } from "~/hooks/use-now";

export const THIS_WEEK_SECTION = "this-week-section";

/** The row holding the Volume and Time cards, a column at the largest text sizes. */
export const THIS_WEEK_VOLUME_AND_TIME = "this-week-volume-and-time";

/** How often the week is worked out again, so Monday and today roll over. */
const CLOCK_INTERVAL_MS = 60_000;

/** What the Workout tab reads for its week, each `undefined` while it's unread (or failed). */
export interface ThisWeekReads {
  history: WorkoutSessionHistory | undefined;
  weeklyGoals: WeeklyGoals | undefined;
}

interface ThisWeekSectionProps {
  history: WorkoutSessionHistory | undefined;
}

/**
 * This Week on the Workout tab, under the carousel: the Muscles Trained card
 * at full width, then the Volume and Time cards side by side (one under
 * another at the accessibility text sizes). None of them is a button.
 * Monday–Sunday on the device's clock, from the finished Workout Session
 * summaries through `@fitme/core`'s `thisWeek`. A value whose read hasn't
 * landed (loading, or failed with nothing read) shows "—"; a failed refresh
 * keeps what was read. The screen shows it only with an active Plan.
 */
export const ThisWeekSection = ({ history }: ThisWeekSectionProps) => {
  const { t } = useTranslation();
  const stacked = useStackedLayout();
  const now = new Date(useNow(true, CLOCK_INTERVAL_MS));
  const week = thisWeek(history?.sessions ?? [], now);
  const queryClient = useQueryClient();
  const weekStart = week.days[0].date.getTime();
  const shownWeekStart = useRef(weekStart);

  // The Weekly goals don't poll, but the Weekly streak (which the Workout
  // tab shows outside This Week) is worked out on the server over whole
  // weeks: once the clock crosses into a new week, read it again, so a week
  // that ended short of its goal breaks the streak on screen too.
  useEffect(() => {
    if (shownWeekStart.current === weekStart) {
      return;
    }

    shownWeekStart.current = weekStart;
    void queryClient.invalidateQueries({ queryKey: WEEKLY_GOALS_QUERY_KEY });
  }, [queryClient, shownWeekStart, weekStart]);

  // A counted session always trained an Exercise, so a week with sessions
  // but none trained is an answer without `trained_exercises`: unread.
  const trainedExercises =
    history && (week.trainedExercises.length > 0 || week.totals.count === 0)
      ? week.trainedExercises
      : null;

  return (
    <View className="gap-sm pt-xs" testID={THIS_WEEK_SECTION}>
      <H3>{t("home.thisWeek.title")}</H3>
      <ThisWeekMusclesCard trainedExercises={trainedExercises} />
      <View
        className={stacked ? "gap-sm" : "gap-sm flex-row"}
        testID={THIS_WEEK_VOLUME_AND_TIME}
      >
        <ThisWeekVolumeCard
          days={week.days}
          volume={history ? week.totals.volume : null}
          weightUnit={history ? history.weightUnit : null}
        />
        <ThisWeekTimeCard
          deltaMs={history ? week.durationDeltaMs : null}
          durationMs={history ? week.totals.durationMs : null}
        />
      </View>
    </View>
  );
};
