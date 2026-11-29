import type { GoalWeek } from "@fitme/core";
import { calendarOffsetMinutes } from "@fitme/core/weekly-goals";
import { z } from "zod";

export const WEEKLY_GOAL_CARD = "arnold-weekly-goal-card";
export const WEEKLY_GOAL_PROGRESS = "arnold-weekly-goal-progress";
export const WEEKLY_GOAL_STREAK = "arnold-weekly-goal-streak";
export const WEEKLY_GOAL_PIP = "arnold-weekly-goal-pip";
export const WEEKLY_GOAL_WEEK = "arnold-weekly-goal-week";

/** How many completed weeks the card lists under "Recent weeks". */
export const RECENT_WEEK_ROWS = 3;

const count = z.number().int().nonnegative();

const ShownWeek = z.object({
  count,
  current: z.boolean(),
  /** `null` for a week before tracking began, or begun without a Plan. */
  goal: count.nullable(),
  hit: z.boolean(),
  kind: z.enum(["firstPartial", "tracked", "unknown"]),
  // An instant it can't read would throw where the card formats it.
  start: z.string().refine((value) => !Number.isNaN(Date.parse(value))),
});

/**
 * What `show_weekly_goal` answers (`readWeeklyGoal` in `apps/arnold`): this
 * week against the goal, the Weekly streak and the last weeks oldest first,
 * each starting Monday 00:00 in `time_zone`. Fields the card doesn't draw are
 * left out, so a newer Arnold adding one still draws.
 */
const ShownWeeklyGoalSchema = z.object({
  streak: count,
  this_week: z.object({ count, goal: count.min(1) }),
  time_zone: z.string().min(1),
  weeks: z.array(ShownWeek),
});

export type ShownWeeklyGoal = z.infer<typeof ShownWeeklyGoalSchema>;

/**
 * The Weekly goal a `show_weekly_goal` result carries, or `null` when the
 * result isn't one this build can read (a malformed result, or a shape from
 * a newer Arnold), which draws no card.
 */
export const shownWeeklyGoal = (result: unknown): ShownWeeklyGoal | null => {
  const parsed = ShownWeeklyGoalSchema.safeParse(result);

  return parsed.success ? parsed.data : null;
};

const MS_PER_MINUTE = 60_000;

/** The calendar day an instant falls on in `timeZone`, or `null` for a zone `Intl` doesn't know. */
const calendarDayIn = (instant: Date, timeZone: string) => {
  const offset = calendarOffsetMinutes(timeZone);

  if (offset !== null) {
    const shifted = new Date(instant.getTime() + offset * MS_PER_MINUTE);

    return {
      day: shifted.getUTCDate(),
      month: shifted.getUTCMonth() + 1,
      year: shifted.getUTCFullYear(),
    };
  }

  try {
    const parts: Record<string, number> = {};

    for (const part of new Intl.DateTimeFormat("en-US", {
      day: "numeric",
      month: "numeric",
      timeZone,
      year: "numeric",
    }).formatToParts(instant)) {
      if (part.type !== "literal") {
        parts[part.type] = Number(part.value);
      }
    }

    return parts.year && parts.month && parts.day
      ? { day: parts.day, month: parts.month, year: parts.year }
      : null;
  } catch {
    return null;
  }
};

/**
 * A week's Monday as a date on the device's clock: the day it starts on in
 * the answer's time zone, so a week Arnold counted in Kyiv reads as the same
 * Monday on a device in UTC (or a phone that has since travelled). A zone the
 * device doesn't know reads the instant on the device's own clock.
 */
export const weekStartOnDevice = (start: string, timeZone: string): Date => {
  const instant = new Date(start);
  const day = calendarDayIn(instant, timeZone);

  return day ? new Date(day.year, day.month - 1, day.day) : instant;
};

/** The answer's weeks as History's chart takes them, oldest first. */
export const goalWeeksOf = (goal: ShownWeeklyGoal): GoalWeek[] =>
  goal.weeks.map((week) => ({
    ...week,
    start: weekStartOnDevice(week.start, goal.time_zone),
  }));
