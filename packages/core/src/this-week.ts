import { qualifiesForProgress } from "./training-progress";
import type { ProgressSession } from "./training-progress";

/** An Exercise trained in a Workout Session: its sets with positive reps. */
export interface TrainedExercise {
  exercise_slug: string;
  set_count: number;
}

/**
 * A Workout Session summary as This Week reads it: the progress fields plus,
 * when the summary carries them, the Exercises trained in it (a missing list
 * counts as empty).
 */
export interface ThisWeekSession extends ProgressSession {
  trained_exercises?: TrainedExercise[];
}

/** One day of this week. */
export interface ThisWeekDay {
  /** The day's 00:00 on the device's clock. */
  date: Date;
  /** The start-to-finish time of the sessions counted on it, summed. */
  durationMs: number;
  /** Whether a counted session started on it. */
  trained: boolean;
  /** Weight × reps of the sessions counted on it. */
  volume: number;
}

export interface ThisWeekTotals {
  count: number;
  durationMs: number;
  volume: number;
}

export interface ThisWeek {
  /** Monday to Sunday of the week `now` falls in. */
  days: ThisWeekDay[];
  /**
   * This week's time minus last week's up to the same weekday and time of
   * day; `null` when last week had no counted session by then.
   */
  durationDeltaMs: number | null;
  totals: ThisWeekTotals;
  /**
   * The Exercises trained this week, each slug once with its sets added up
   * across the week's counted sessions, most sets first, ties by slug.
   */
  trainedExercises: TrainedExercise[];
}

const DAYS_PER_WEEK = 7;

const roundVolume = (volume: number): number => Math.round(volume * 100) / 100;

/**
 * The midnights of this week's Monday to next Monday on the device's clock,
 * each built from the calendar date, so a daylight-saving change never moves
 * one off midnight.
 */
const dayStarts = (now: Date): Date[] => {
  const sinceMonday = (now.getDay() + DAYS_PER_WEEK - 1) % DAYS_PER_WEEK;

  return Array.from(
    { length: DAYS_PER_WEEK + 1 },
    (_, day) =>
      new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() - sinceMonday + day
      )
  );
};

/**
 * `now` a week earlier, by the calendar and the clock, so a daylight-saving
 * change in between keeps it on the same weekday and time of day.
 */
const sameTimeLastWeek = (now: Date): Date =>
  new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() - DAYS_PER_WEEK,
    now.getHours(),
    now.getMinutes(),
    now.getSeconds(),
    now.getMilliseconds()
  );

/** A counted session's start-to-finish time; never negative. */
const durationOf = (session: ThisWeekSession): number =>
  session.finished_at === null
    ? 0
    : Math.max(
        0,
        new Date(session.finished_at).getTime() -
          new Date(session.started_at).getTime()
      );

/**
 * This week on the Workout tab, from the finished Workout Session summaries:
 * Monday to Sunday on the device's clock (as `monthlyTotals` reads it), each
 * session counted by `qualifiesForProgress`'s rule, wholly on the day it
 * started, its time measured between its two instants.
 */
export const thisWeek = (
  sessions: ThisWeekSession[],
  now: Date = new Date()
): ThisWeek => {
  const starts = dayStarts(now);

  const days: ThisWeekDay[] = starts
    .slice(0, DAYS_PER_WEEK)
    .map((date) => ({ date, durationMs: 0, trained: false, volume: 0 }));

  const totals: ThisWeekTotals = { count: 0, durationMs: 0, volume: 0 };

  const lastWeekStart = new Date(
    starts[0].getFullYear(),
    starts[0].getMonth(),
    starts[0].getDate() - DAYS_PER_WEEK
  ).getTime();

  const lastWeekCutoff = sameTimeLastWeek(now).getTime();
  let lastWeekCount = 0;
  let lastWeekDurationMs = 0;
  const setCounts = new Map<string, number>();

  for (const session of sessions) {
    if (!qualifiesForProgress(session)) {
      continue;
    }

    const startedAt = new Date(session.started_at).getTime();

    if (startedAt >= lastWeekStart && startedAt <= lastWeekCutoff) {
      lastWeekCount += 1;
      lastWeekDurationMs += durationOf(session);
      continue;
    }

    const index = days.findIndex(
      (_, day) =>
        startedAt >= starts[day].getTime() &&
        startedAt < starts[day + 1].getTime()
    );

    const day = days[index];

    if (day === undefined) {
      continue;
    }

    const durationMs = durationOf(session);

    day.trained = true;
    day.durationMs += durationMs;
    day.volume += session.volume;
    totals.count += 1;
    totals.durationMs += durationMs;
    totals.volume += session.volume;

    for (const { exercise_slug, set_count } of session.trained_exercises ??
      []) {
      setCounts.set(
        exercise_slug,
        (setCounts.get(exercise_slug) ?? 0) + set_count
      );
    }
  }

  for (const day of days) {
    day.volume = roundVolume(day.volume);
  }

  return {
    days,
    durationDeltaMs:
      lastWeekCount === 0 ? null : totals.durationMs - lastWeekDurationMs,
    totals: { ...totals, volume: roundVolume(totals.volume) },
    trainedExercises: [...setCounts]
      .map(([exercise_slug, set_count]) => ({ exercise_slug, set_count }))
      .toSorted(
        (a, b) =>
          b.set_count - a.set_count ||
          (a.exercise_slug < b.exercise_slug ? -1 : 1)
      ),
  };
};
