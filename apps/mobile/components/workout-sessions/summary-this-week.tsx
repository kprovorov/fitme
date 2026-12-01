import { weeklyGoalOverview } from "@fitme/core";
import { useCalendars } from "expo-localization";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { SymbolImage } from "~/components/symbol-image";
import { Card } from "~/components/ui/card";
import { Text } from "~/components/ui/text";
import { WeeklyGoalProgress } from "~/components/weekly-goal-progress";
import {
  useWeeklyGoalsQuery,
  WEEKLY_GOALS_QUERY_KEY,
} from "~/hooks/queries/weekly-goals";
import type { WeeklyGoals } from "~/hooks/queries/weekly-goals";
import {
  useWorkoutSessionHistoryQuery,
  WORKOUT_SESSION_HISTORY_QUERY_KEY,
} from "~/hooks/queries/workout-sessions";
import type { WorkoutSessionHistory } from "~/hooks/queries/workout-sessions";
import { useReadSinceFinish } from "~/hooks/read-since-finish";
import { useNow } from "~/hooks/use-now";
import { weeklyGoalProgress } from "~/lib/weekly-goal-progress";

export const SUMMARY_THIS_WEEK = "summary-this-week";
export const SUMMARY_THIS_WEEK_PIP = "summary-this-week-pip";
export const SUMMARY_THIS_WEEK_PROGRESS = "summary-this-week-progress";
export const SUMMARY_THIS_WEEK_REACHED = "summary-this-week-reached";
export const SUMMARY_THIS_WEEK_STREAK = "summary-this-week-streak";

/** How often the week is worked out again, so Monday rolls over. */
const CLOCK_INTERVAL_MS = 60_000;

interface SummaryThisWeekProps {
  /** The Workout Session just finished, which the week must count. */
  sessionId: string;
}

/**
 * The celebration's This Week (Figma's This Week Block, 2235:18176): this
 * week against the Weekly goal, counting the Workout Session just finished,
 * with the Weekly streak, through the shared `WeeklyGoalProgress`. At or past
 * the goal the card takes the reached look: a lime stroke and "Weekly Goal
 * Reached". The week is `@fitme/core`'s `weeklyGoalOverview` over the Weekly
 * goals and History's read, on the device's clock, as Home's This Week works
 * it out; a session with nothing logged doesn't count, by its rule.
 *
 * It shows only once both reads have landed since the finish
 * (`useReadSinceFinish`) and History's holds this session, so a count from
 * before the finish never shows. Pending, failed, or with no active Plan (no
 * overview) it's left out: no placeholder and no error, since it sits below
 * the fold. One element for VoiceOver, and not a button.
 */
const SummaryThisWeek = ({ sessionId }: SummaryThisWeekProps) => {
  const { t } = useTranslation();
  const calendars = useCalendars();
  const timeZone = calendars[0]?.timeZone ?? "UTC";
  const variables = { timeZone };
  // The week rolls over on a minute clock, as Home's This Week does.
  const now = useNow(true, CLOCK_INTERVAL_MS);

  // The observers fetch; the card reads only what landed since the finish.
  // History is every page of finished Workout Sessions, so it's read only
  // with a goal to count them against: never without an active Plan.
  useWeeklyGoalsQuery({ variables });

  // react-query-kit's key: the query's own, then its variables.
  const weeklyGoals = useReadSinceFinish<WeeklyGoals>([
    ...WEEKLY_GOALS_QUERY_KEY,
    variables,
  ]);

  const hasGoal = (weeklyGoals?.changes.at(-1)?.target ?? null) !== null;
  useWorkoutSessionHistoryQuery({ enabled: hasGoal });

  const history = useReadSinceFinish<WorkoutSessionHistory>(
    WORKOUT_SESSION_HISTORY_QUERY_KEY
  );

  if (
    !history ||
    !weeklyGoals ||
    !history.sessions.some(({ id }) => id === sessionId)
  ) {
    return null;
  }

  const overview = weeklyGoalOverview(
    weeklyGoals.changes,
    history.sessions,
    new Date(now)
  );

  const week = overview?.weeks.at(-1);

  if (!overview || !week) {
    return null;
  }

  const { count } = week;
  const { goal } = overview;
  const { streak } = weeklyGoals;
  const isReached = count >= goal;

  const spoken = [
    weeklyGoalProgress(t, count, goal),
    count > goal
      ? t("history.weeklyGoal.overGoal", { count: count - goal })
      : null,
    isReached ? t("workoutSummary.weeklyGoalReached") : null,
    streak > 0 ? t("history.streak.spoken", { count: streak }) : null,
  ]
    .filter(Boolean)
    .join(". ");

  return (
    <View className="gap-xs">
      <View className="px-lg">
        <Text
          accessibilityRole="header"
          className="text-title-3-emphasized text-foreground"
        >
          {t("home.thisWeek.title")}
        </Text>
      </View>
      <View className="px-sm">
        <Card
          accessibilityLabel={spoken}
          accessible
          testID={SUMMARY_THIS_WEEK}
          variant={isReached ? "highlighted" : "default"}
        >
          <View className="gap-3">
            <WeeklyGoalProgress
              count={count}
              goal={goal}
              streak={streak}
              testIDs={{
                pip: SUMMARY_THIS_WEEK_PIP,
                progress: SUMMARY_THIS_WEEK_PROGRESS,
                streak: SUMMARY_THIS_WEEK_STREAK,
              }}
            />
            {isReached ? (
              <View
                className="flex-row items-center gap-2"
                testID={SUMMARY_THIS_WEEK_REACHED}
              >
                <SymbolImage
                  className="text-primary"
                  name="checkmark.circle.fill"
                  size={20}
                />
                <Text className="text-callout-emphasized text-primary shrink">
                  {t("workoutSummary.weeklyGoalReached")}
                </Text>
              </View>
            ) : null}
          </View>
        </Card>
      </View>
    </View>
  );
};

export default SummaryThisWeek;
