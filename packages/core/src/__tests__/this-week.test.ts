import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { thisWeek } from "../this-week";
import type { ThisWeekSession } from "../this-week";

const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;

const session = (
  startedAt: string,
  finishedAt: string | null,
  overrides: Partial<ThisWeekSession> = {}
): ThisWeekSession => ({
  completed_rep_count: 10,
  finished_at: finishedAt,
  started_at: startedAt,
  volume: 100,
  ...overrides,
});

describe("this week", () => {
  // Kyiv is UTC+3 in summer and UTC+2 in winter; it moves its clocks back on
  // 25 October 2026 (04:00 → 03:00). Node reads TZ again when it changes.
  beforeAll(() => {
    vi.stubEnv("TZ", "Europe/Kyiv");
  });

  afterAll(() => {
    vi.unstubAllEnvs();
  });

  // Thursday 12 November 2026, 18:00 in Kyiv (UTC+2).
  const now = new Date("2026-11-12T16:00:00Z");

  it("lays out Monday to Sunday with each day's counted sessions and the week's totals", () => {
    const week = thisWeek(
      [
        // Monday 9 November, 08:00–09:00 in Kyiv.
        session("2026-11-09T06:00:00Z", "2026-11-09T07:00:00Z", {
          volume: 1200.5,
        }),
        // Wednesday 11 November, two sessions.
        session("2026-11-11T05:00:00Z", "2026-11-11T05:30:00Z", {
          volume: 300,
        }),
        session("2026-11-11T15:00:00Z", "2026-11-11T16:15:00Z", {
          volume: 450.25,
        }),
        // Sunday 8 November, 23:00 in Kyiv: last week.
        session("2026-11-08T21:00:00Z", "2026-11-08T22:00:00Z"),
      ],
      now
    );

    expect(week.days.map((day) => day.date)).toStrictEqual([
      new Date(2026, 10, 9),
      new Date(2026, 10, 10),
      new Date(2026, 10, 11),
      new Date(2026, 10, 12),
      new Date(2026, 10, 13),
      new Date(2026, 10, 14),
      new Date(2026, 10, 15),
    ]);
    expect(week.days.map((day) => day.trained)).toStrictEqual([
      true,
      false,
      true,
      false,
      false,
      false,
      false,
    ]);
    expect(week.days.map((day) => day.volume)).toStrictEqual([
      1200.5, 0, 750.25, 0, 0, 0, 0,
    ]);
    expect(week.days.map((day) => day.durationMs)).toStrictEqual([
      HOUR_MS,
      0,
      105 * MINUTE_MS,
      0,
      0,
      0,
      0,
    ]);
    expect(week.totals).toStrictEqual({
      count: 3,
      durationMs: 165 * MINUTE_MS,
      volume: 1950.75,
    });
  });

  it("counts a session crossing midnight wholly on the day it started", () => {
    // Tuesday 10 November, 23:30 in Kyiv, to Wednesday 01:00.
    const week = thisWeek(
      [session("2026-11-10T21:30:00Z", "2026-11-10T23:00:00Z")],
      now
    );

    expect(week.days.map((day) => day.trained)).toStrictEqual([
      false,
      true,
      false,
      false,
      false,
      false,
      false,
    ]);
    expect(week.days[1].durationMs).toBe(90 * MINUTE_MS);
    expect(week.days[2].durationMs).toBe(0);
  });

  it("starts a new week at Monday 00:00 on the device's clock", () => {
    const sessions = [
      // Sunday 15 November, 23:59 in Kyiv.
      session("2026-11-15T21:59:00Z", "2026-11-15T22:30:00Z"),
      // Monday 16 November, 00:00 in Kyiv.
      session("2026-11-15T22:00:00Z", "2026-11-15T22:45:00Z", { volume: 50 }),
    ];

    const sunday = thisWeek(sessions, new Date("2026-11-15T21:59:30Z"));
    const monday = thisWeek(sessions, new Date("2026-11-15T22:00:30Z"));

    expect({
      count: sunday.totals.count,
      monday: sunday.days[0].date,
      sundayTrained: sunday.days[6].trained,
    }).toStrictEqual({
      count: 1,
      monday: new Date(2026, 10, 9),
      sundayTrained: true,
    });
    expect(monday.days[0].date).toStrictEqual(new Date(2026, 10, 16));
    expect(monday.days.map((day) => day.trained)).toStrictEqual([
      true,
      false,
      false,
      false,
      false,
      false,
      false,
    ]);
    expect(monday.totals).toStrictEqual({
      count: 1,
      durationMs: 45 * MINUTE_MS,
      volume: 50,
    });
  });

  it("keeps each day on midnight through a daylight-saving change", () => {
    // The week of Sunday 25 October 2026, when Kyiv moves from UTC+3 to UTC+2.
    const week = thisWeek(
      [
        // Monday 19 October, 00:30 in Kyiv (UTC+3).
        session("2026-10-18T21:30:00Z", "2026-10-18T22:30:00Z"),
        // Sunday 25 October, 03:30 in Kyiv, after the change (UTC+2), for an
        // hour by the clock that it shows as an hour.
        session("2026-10-25T01:30:00Z", "2026-10-25T02:30:00Z"),
        // Sunday 25 October, 23:30 in Kyiv (UTC+2).
        session("2026-10-25T21:30:00Z", "2026-10-25T22:00:00Z"),
        // Monday 26 October, 00:30 in Kyiv (UTC+2): next week.
        session("2026-10-25T22:30:00Z", "2026-10-25T23:00:00Z"),
      ],
      new Date("2026-10-25T20:00:00Z")
    );

    // Midnight in Kyiv: UTC+3 before the change, UTC+3 still at Sunday 00:00.
    expect(week.days.map((day) => day.date.toISOString())).toStrictEqual([
      "2026-10-18T21:00:00.000Z",
      "2026-10-19T21:00:00.000Z",
      "2026-10-20T21:00:00.000Z",
      "2026-10-21T21:00:00.000Z",
      "2026-10-22T21:00:00.000Z",
      "2026-10-23T21:00:00.000Z",
      "2026-10-24T21:00:00.000Z",
    ]);
    expect(week.days.map((day) => day.trained)).toStrictEqual([
      true,
      false,
      false,
      false,
      false,
      false,
      true,
    ]);
    expect(week.days[6].durationMs).toBe(90 * MINUTE_MS);
    expect(week.totals.count).toBe(3);
  });

  describe("time against last week", () => {
    // Last week up to Thursday 5 November, 18:00 in Kyiv.
    const thisWeeks = [
      // Monday 9 November, 2 hours.
      session("2026-11-09T06:00:00Z", "2026-11-09T08:00:00Z"),
    ];

    it("compares with last week up to the same weekday and time of day", () => {
      const week = thisWeek(
        [
          ...thisWeeks,
          // Monday 2 November, 45 minutes: counted.
          session("2026-11-02T06:00:00Z", "2026-11-02T06:45:00Z"),
          // Thursday 5 November, 17:00 in Kyiv, 30 minutes: counted.
          session("2026-11-05T15:00:00Z", "2026-11-05T15:30:00Z"),
          // Thursday 5 November, 19:00 in Kyiv: after the same point.
          session("2026-11-05T17:00:00Z", "2026-11-05T18:00:00Z"),
          // Saturday 7 November: after the same point.
          session("2026-11-07T08:00:00Z", "2026-11-07T10:00:00Z"),
          // Sunday 1 November: the week before last.
          session("2026-11-01T08:00:00Z", "2026-11-01T10:00:00Z"),
          // Wednesday 4 November with no positive reps: doesn't count.
          session("2026-11-04T08:00:00Z", "2026-11-04T10:00:00Z", {
            completed_rep_count: 0,
          }),
        ],
        now
      );

      expect(week.durationDeltaMs).toBe(45 * MINUTE_MS);
    });

    it("is negative when this week trained less by now", () => {
      const week = thisWeek(
        [
          ...thisWeeks,
          // Tuesday 3 November, 3 hours.
          session("2026-11-03T06:00:00Z", "2026-11-03T09:00:00Z"),
        ],
        now
      );

      expect(week.durationDeltaMs).toBe(-HOUR_MS);
    });

    it("has no delta when last week had no counted session by then", () => {
      const week = thisWeek(
        [
          ...thisWeeks,
          // Friday 6 November: after the same point.
          session("2026-11-06T06:00:00Z", "2026-11-06T09:00:00Z"),
          // Monday 2 November, unfinished.
          session("2026-11-02T06:00:00Z", null),
        ],
        now
      );

      expect(week.durationDeltaMs).toBeNull();
    });

    it("compares a week with nothing yet against last week's time", () => {
      const week = thisWeek(
        [session("2026-11-02T06:00:00Z", "2026-11-02T07:00:00Z")],
        now
      );

      expect(week.durationDeltaMs).toBe(-HOUR_MS);
    });
  });

  describe("Exercises trained", () => {
    it("adds up each slug's sets across this week's sessions, highest first and ties by slug", () => {
      const week = thisWeek(
        [
          session("2026-11-09T06:00:00Z", "2026-11-09T07:00:00Z", {
            trained_exercises: [
              { exercise_slug: "squat", set_count: 3 },
              { exercise_slug: "bench-press", set_count: 4 },
            ],
          }),
          session("2026-11-11T06:00:00Z", "2026-11-11T07:00:00Z", {
            trained_exercises: [
              { exercise_slug: "squat", set_count: 2 },
              { exercise_slug: "deadlift", set_count: 5 },
              { exercise_slug: "row", set_count: 1 },
            ],
          }),
          // Last week, unfinished and with no positive reps: none counts.
          session("2026-11-04T06:00:00Z", "2026-11-04T07:00:00Z", {
            trained_exercises: [{ exercise_slug: "row", set_count: 9 }],
          }),
          session("2026-11-12T06:00:00Z", null, {
            trained_exercises: [{ exercise_slug: "row", set_count: 9 }],
          }),
          session("2026-11-10T06:00:00Z", "2026-11-10T07:00:00Z", {
            completed_rep_count: 0,
            trained_exercises: [],
          }),
        ],
        now
      );

      expect(week.trainedExercises).toStrictEqual([
        { exercise_slug: "deadlift", set_count: 5 },
        { exercise_slug: "squat", set_count: 5 },
        { exercise_slug: "bench-press", set_count: 4 },
        { exercise_slug: "row", set_count: 1 },
      ]);
    });

    it("counts a summary without `trained_exercises` as having none", () => {
      const week = thisWeek(
        [
          session("2026-11-09T06:00:00Z", "2026-11-09T07:00:00Z"),
          session("2026-11-10T06:00:00Z", "2026-11-10T07:00:00Z", {
            trained_exercises: [{ exercise_slug: "squat", set_count: 3 }],
          }),
        ],
        now
      );

      expect({
        count: week.totals.count,
        trainedExercises: week.trainedExercises,
      }).toStrictEqual({
        count: 2,
        trainedExercises: [{ exercise_slug: "squat", set_count: 3 }],
      });
    });

    it("is empty for a week with nothing counted", () => {
      expect(thisWeek([], now).trainedExercises).toStrictEqual([]);
    });
  });

  it("leaves out sessions that don't count: unfinished, or with no positive reps", () => {
    const week = thisWeek(
      [
        session("2026-11-10T06:00:00Z", null),
        session("2026-11-11T06:00:00Z", "2026-11-11T07:00:00Z", {
          completed_rep_count: 0,
          volume: 0,
        }),
      ],
      now
    );

    expect(week.days.every((day) => !day.trained)).toBeTruthy();
    expect(week.totals).toStrictEqual({ count: 0, durationMs: 0, volume: 0 });
  });
});
