import { thisWeek, weeklyGoalOverview } from "@fitme/core";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { ThisWeekMusclesCard } from "~/components/home/this-week-muscles-card";
import { ThisWeekTimeCard } from "~/components/home/this-week-time-card";
import { ThisWeekVolumeCard } from "~/components/home/this-week-volume-card";
import { ThisWeekWorkoutsCard } from "~/components/home/this-week-workouts-card";
import { H3 } from "~/components/ui/typography";
import type { FullPlan } from "~/hooks/queries/plans";
import { WEEKLY_GOALS_QUERY_KEY } from "~/hooks/queries/weekly-goals";
import type { WeeklyGoals } from "~/hooks/queries/weekly-goals";
import type { WorkoutSessionHistory } from "~/hooks/queries/workout-sessions";
import { useStackedLayout } from "~/hooks/stacked-layout";
import { useNow } from "~/hooks/use-now";

export const THIS_WEEK_SECTION = "this-week-section";

/** How often the week is worked out again, so Monday and today roll over. */
const CLOCK_INTERVAL_MS = 60_000;

/** What This Week reads, each `undefined` while it's unread (or failed). */
export interface ThisWeekReads {
  history: WorkoutSessionHistory | undefined;
  weeklyGoals: WeeklyGoals | undefined;
}

interface ThisWeekSectionProps extends ThisWeekReads {
  /** The active Plan, whose frequency stands in for an unrecorded goal. */
  plan: FullPlan;
}

/**
 * This Week on the Workout tab, under the carousel: the Workouts card, then
 * the Volume and Time cards side by side (one under another at the largest
 * text sizes), then the Muscles Trained card. Monday–Sunday on the device's
 * clock, from the finished Workout Session summaries through `@fitme/core`'s
 * `thisWeek`, the goal and the Weekly streak from the Weekly goals. A value
 * whose read hasn't landed (loading, or failed with nothing read) shows "—";
 * a failed refresh keeps what was read. The screen shows it only with an active Plan.
 */
export const ThisWeekSection = ({
  history,
  plan,
  weeklyGoals,
}: ThisWeekSectionProps) => {
  const { t } = useTranslation();
  const stacked = useStackedLayout();
  const now = new Date(useNow(true, CLOCK_INTERVAL_MS));
  const week = thisWeek(history?.sessions ?? [], now);
  const queryClient = useQueryClient();
  const weekStart = week.days[0].date.getTime();
  const shownWeekStart = useRef(weekStart);

  // The Weekly goals don't poll, but the streak is worked out on the server
  // over whole weeks: once the clock crosses into a new week, read it again,
  // so a week that ended short of its goal breaks the streak on screen too.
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

  // This week's goal as History shows it; the active Plan's frequency when
  // no change of it has been recorded yet.
  const goal = weeklyGoals
    ? (weeklyGoalOverview(weeklyGoals.changes, history?.sessions ?? [], now)
        ?.goal ?? plan.frequency)
    : null;

  return (
    <View className="gap-sm pt-xs" testID={THIS_WEEK_SECTION}>
      <H3>{t("home.thisWeek.title")}</H3>
      <ThisWeekWorkoutsCard
        days={week.days}
        done={history ? week.totals.count : null}
        goal={goal}
        now={now}
        streak={weeklyGoals ? weeklyGoals.streak : null}
      />
      <View className={stacked ? "gap-sm" : "gap-sm flex-row"}>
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
      <ThisWeekMusclesCard trainedExercises={trainedExercises} />
    </View>
  );
};
