import type { GoalWeek } from "@fitme/core";
import { formatCount, formatDate } from "@fitme/i18n";
import type { Translator } from "@fitme/i18n";
import type { TFunction } from "i18next";

/** How a week's goal stands, said in words (the chart's colors aren't enough). */
const status = (t: TFunction, week: GoalWeek): string => {
  if (week.hit) {
    return t("history.weeklyGoal.goalMet");
  }

  if (week.current) {
    return t("history.weeklyGoal.inProgress");
  }

  // A first partial week's miss is never held against the User
  return week.kind === "firstPartial"
    ? t("history.weeklyGoal.firstWeek")
    : t("history.weeklyGoal.goalMissed");
};

/**
 * What VoiceOver reads for a week: its count, goal, extras and status. Arnold's
 * Weekly goal card reads its weeks through it too, so both read alike.
 */
export const weekLabel = (t: TFunction, i18n: Translator, week: GoalWeek) => {
  const name = week.current
    ? t("history.weeklyGoal.thisWeek")
    : t("history.weeklyGoal.weekOf", {
        date: formatDate(i18n, week.start, "dayMonth"),
      });

  const details =
    week.goal === null
      ? [
          formatCount(i18n, "workouts", week.count),
          t("history.weeklyGoal.noGoal"),
        ]
      : [
          t("history.weeklyGoal.progress", {
            count: week.goal,
            done: Math.min(week.count, week.goal),
          }),
          ...(week.count > week.goal
            ? [
                t("history.weeklyGoal.overGoal", {
                  count: week.count - week.goal,
                }),
              ]
            : []),
          status(t, week),
        ];

  return t("history.weeklyGoal.weekLabel", {
    details: details.join(", "),
    week: name,
  });
};
