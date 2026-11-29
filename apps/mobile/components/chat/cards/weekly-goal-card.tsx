import type { GoalWeek } from "@fitme/core";
import { formatCount, formatDate } from "@fitme/i18n";
import type { Translator } from "@fitme/i18n";
import { useRouter } from "expo-router";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";

import type { ArnoldCardProps } from "~/components/chat/cards/types";
import {
  RECENT_WEEK_ROWS,
  WEEKLY_GOAL_CARD,
  WEEKLY_GOAL_PIP,
  WEEKLY_GOAL_PROGRESS,
  WEEKLY_GOAL_STREAK,
  WEEKLY_GOAL_WEEK,
  goalWeeksOf,
  shownWeeklyGoal,
} from "~/components/chat/cards/weekly-goal-card-result";
import type { ShownWeeklyGoal } from "~/components/chat/cards/weekly-goal-card-result";
import { Badge } from "~/components/ui/badge";
import { Card } from "~/components/ui/card";
import { Text } from "~/components/ui/text";
import { weekLabel } from "~/components/views/weekly-goal-week-label";
import { useI18n } from "~/lib/i18n";
import { cn } from "~/lib/utils";

/** A count past the goal, as History's chart writes it (`+1`), or nothing. */
const extraOf = (t: TFunction, count: number, goal: number) =>
  count > goal ? t("history.weeklyGoal.extra", { count: count - goal }) : null;

/** A past week's result: `2 of 3`, `4 of 3 +1`, or `2 workouts` before tracking. */
const weekResult = (t: TFunction, i18n: Translator, week: GoalWeek) => {
  if (week.goal === null) {
    return formatCount(i18n, "workouts", week.count);
  }

  const result = t("arnold.cards.weeklyGoal.weekResult", {
    done: Math.min(week.count, week.goal),
    goal: week.goal,
  });

  const extra = extraOf(t, week.count, week.goal);

  return extra ? `${result} ${extra}` : result;
};

/**
 * The card itself (Figma's `Card / Weekly goal`): this week against the goal
 * with the Weekly streak beside it, a pip per workout of the goal, then the
 * last completed weeks, newest first. One button opening History, VoiceOver
 * reading each week as History's chart reads it.
 */
const WeeklyGoalCardBody = ({
  weeklyGoal,
}: {
  weeklyGoal: ShownWeeklyGoal;
}) => {
  const router = useRouter();
  const { t } = useTranslation();
  const i18n = useI18n();
  const weeks = goalWeeksOf(weeklyGoal);
  const { streak } = weeklyGoal;

  // The week the card says and the week VoiceOver reads are one: the current
  // week Arnold counted, or, should an answer lack one, its `this_week`.
  const thisWeek: GoalWeek = weeks.find((week) => week.current) ?? {
    count: weeklyGoal.this_week.count,
    current: true,
    goal: weeklyGoal.this_week.goal,
    hit: weeklyGoal.this_week.count >= weeklyGoal.this_week.goal,
    kind: "tracked",
    // Unread: `weekLabel` names the current week "This week".
    start: new Date(0),
  };

  const { count } = thisWeek;
  const target = thisWeek.goal ?? weeklyGoal.this_week.goal;

  const recent = weeks
    .filter((week) => !week.current)
    .slice(-RECENT_WEEK_ROWS)
    .toReversed();

  const progress = t("history.weeklyGoal.progress", {
    count: target,
    done: Math.min(count, target),
  });

  const extra = extraOf(t, count, target);
  const filled = Math.min(count, target);

  const spoken = [
    t("arnold.cards.weeklyGoal.label"),
    weekLabel(t, i18n, thisWeek),
    // A week begun without a Plan keeps "no goal recorded", but the card
    // still shows it against the Plan's goal, so VoiceOver hears that too.
    thisWeek.goal === null ? progress : null,
    streak > 0 ? t("history.streak.spoken", { count: streak }) : null,
    ...recent.map((week) => weekLabel(t, i18n, week)),
  ]
    .filter(Boolean)
    .join(". ");

  return (
    <Pressable
      accessibilityLabel={spoken}
      accessibilityRole="button"
      accessible
      className="active:opacity-80"
      onPress={() => router.navigate("/history")}
      // Sentry's touch breadcrumbs would otherwise take the label, which
      // holds the User's numbers.
      sentry-label="arnold-weekly-goal-card"
      testID={WEEKLY_GOAL_CARD}
    >
      <Card>
        <View className="gap-md">
          <View
            // Wrapping, so the streak moves under the progress at the
            // largest text sizes rather than being squeezed out.
            className="gap-x-sm flex-row flex-wrap items-center justify-between gap-y-1"
          >
            <Text
              className="text-body-emphasized shrink"
              testID={WEEKLY_GOAL_PROGRESS}
            >
              {extra ? `${progress} ${extra}` : progress}
            </Text>
            {streak > 0 ? (
              <Badge
                className="max-w-full"
                icon="flame.fill"
                testID={WEEKLY_GOAL_STREAK}
                variant="secondary"
              >
                <Text className="shrink">
                  {t("history.streak.badge", { count: streak })}
                </Text>
              </Badge>
            ) : null}
          </View>
          <View className="flex-row gap-2">
            {Array.from({ length: target }, (_, index) => index).map(
              (index) => (
                <View
                  className={cn(
                    "h-2 flex-1 rounded-full",
                    index < filled ? "bg-primary" : "bg-secondary"
                  )}
                  key={index}
                  testID={WEEKLY_GOAL_PIP}
                />
              )
            )}
          </View>
          {recent.length > 0 ? (
            <View className="gap-sm">
              <Text className="text-footnote-emphasized text-muted-foreground">
                {t("arnold.cards.weeklyGoal.recentWeeks")}
              </Text>
              {recent.map((week) => (
                <View
                  className="gap-x-sm flex-row flex-wrap items-center justify-between"
                  key={week.start.toISOString()}
                  testID={WEEKLY_GOAL_WEEK}
                >
                  <Text className="text-footnote text-muted-foreground">
                    {formatDate(i18n, week.start, "shortDayMonth")}
                  </Text>
                  <Text className="text-mono-footnote text-right">
                    {weekResult(t, i18n, week)}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}
        </View>
      </Card>
    </Pressable>
  );
};

/**
 * Arnold's Weekly goal card (ADR 0027), drawn from a `show_weekly_goal`
 * result: like the Exercise history card it reads none of its numbers,
 * drawing exactly the weeks Arnold counted, in the time zone he counted them
 * in, so his text and the card never disagree. A result this build can't
 * read draws nothing.
 */
export const WeeklyGoalCard = ({ result }: ArnoldCardProps) => {
  const weeklyGoal = shownWeeklyGoal(result);

  return weeklyGoal ? <WeeklyGoalCardBody weeklyGoal={weeklyGoal} /> : null;
};
