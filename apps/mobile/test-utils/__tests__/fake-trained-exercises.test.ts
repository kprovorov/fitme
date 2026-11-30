/**
 * The fake Public API's `GET /v1/workout-sessions`, through the real client:
 * each summary's `trained_exercises`, by the services' rule (positive-rep
 * sets only, a slug once with its sets added up, most sets first, ties by
 * slug, `[]` for none), and never another User's Workout Session.
 */
import { beforeEach, describe, expect, it } from "@jest/globals";

import { publicApi } from "~/lib/public-api";
import { backend } from "~/test-utils/fake-public-api";

beforeEach(() => {
  backend.reset();
});

const trained = async () => {
  const { data } = await publicApi().GET("/v1/workout-sessions");

  return Object.fromEntries(
    (data?.data ?? []).map(({ id, trained_exercises }) => [
      id,
      trained_exercises,
    ])
  );
};

describe("GET /v1/workout-sessions trained_exercises", () => {
  it("counts only the sets with positive reps", async () => {
    backend.seed({
      exercises: [
        { name: "Squat", sets: [10, 0, null, 8] },
        { name: "Bench Press", sets: [0, null] },
      ],
      finished: true,
      id: "session",
    });

    await expect(trained()).resolves.toEqual({
      session: [{ exercise_slug: "squat", set_count: 2 }],
    });
  });

  it("adds a repeated slug's sets up, most sets first, ties by slug", async () => {
    backend.seed({
      exercises: [
        { name: "Squat", sets: [10, 10] },
        { name: "Deadlift", sets: [5] },
        { name: "Bench Press", sets: [8] },
        { name: "Squat", sets: [6] },
      ],
      id: "session",
    });

    await expect(trained()).resolves.toEqual({
      session: [
        { exercise_slug: "squat", set_count: 3 },
        { exercise_slug: "bench-press", set_count: 1 },
        { exercise_slug: "deadlift", set_count: 1 },
      ],
    });
  });

  it("answers an empty list for a session with nothing trained", async () => {
    backend.seed({
      exercises: [{ name: "Squat", sets: [null, 0] }],
      id: "empty",
    });
    backend.seed({ exercises: [], id: "bare" });

    await expect(trained()).resolves.toEqual({ bare: [], empty: [] });
  });

  it("never lists another User's Workout Sessions", async () => {
    backend.seed({
      exercises: [{ name: "Squat", sets: [10] }],
      id: "mine",
      startedAt: "2026-10-08T10:00:00.000Z",
    });
    backend.seed({
      exercises: [{ name: "Deadlift", sets: [5] }],
      id: "theirs",
      startedAt: "2026-10-09T10:00:00.000Z",
      userId: "user_someone_else",
    });

    const { data } = await publicApi().GET("/v1/workout-sessions");

    expect(data?.data.map(({ id }) => id)).toEqual(["mine"]);
    expect(data?.total).toBe(1);
    await expect(trained()).resolves.toEqual({
      mine: [{ exercise_slug: "squat", set_count: 1 }],
    });
  });
});
