import type { TFunction } from "i18next";

/** A count past the goal, as History's chart writes it (`+1`), or nothing. */
export const weeklyGoalExtra = (t: TFunction, count: number, goal: number) =>
  count > goal ? t("history.weeklyGoal.extra", { count: count - goal }) : null;

/** A week's count against its goal (`2 of 3 workouts`), capped at the goal. */
export const weeklyGoalProgress = (t: TFunction, count: number, goal: number) =>
  t("history.weeklyGoal.progress", {
    count: goal,
    done: Math.min(count, goal),
  });
