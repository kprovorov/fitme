import type { ApiError } from "@fitme/api-client";
/**
 * The fake Public API's Workout Sessions under the Routine name (ADR 0029),
 * through the real client: every Workout Session read and the Plan Update name
 * their Routine under `routine` and never under the old `workout`, and a start
 * takes `routine_id` and refuses `workout_id`, so a screen still on the old
 * names fails its test.
 */
import { beforeEach, describe, expect, it } from "@jest/globals";

import { publicApi } from "~/lib/public-api";
import { fakeExercise, serveExercises } from "~/test-utils/fake-exercises";
import { backend } from "~/test-utils/fake-public-api";

const DAY_A = { id: "day-a", name: "Day A" };

beforeEach(() => {
  backend.reset();
  serveExercises([fakeExercise("squat")]);
  backend.seedPlan({
    id: "plan-1",
    name: "Full body",
    routines: [
      { exercises: [{ sets: 1, slug: "squat" }], ...DAY_A },
      { exercises: [{ sets: 1, slug: "squat" }], id: "day-b", name: "Day B" },
    ],
  });
});

const start = (body: unknown) =>
  publicApi().POST("/v1/workout-sessions", { body: body as never });

const failure = async (pending: Promise<unknown>) => {
  try {
    await pending;
  } catch (error) {
    return error as ApiError;
  }

  return null;
};

describe("the fake's Workout Sessions under the Routine name", () => {
  it("starts from routine_id and names the Routine under routine alone", async () => {
    const started = await start({ routine_id: "day-a" });

    expect(started.response.status).toBe(201);
    expect(started.data?.data.routine).toEqual(DAY_A);
    expect(started.data?.data).not.toHaveProperty("workout");
    expect(backend.sessions.map(({ routine_id }) => routine_id)).toEqual([
      "day-a",
    ]);
  });

  it.each([
    ["workout_id alone", { workout_id: "day-a" }],
    ["both names", { routine_id: "day-a", workout_id: "day-a" }],
    ["neither name", {}],
  ])("refuses a start sending %s, starting nothing", async (_, body) => {
    const refused = await failure(start(body));

    expect(refused?.status).toBe(400);
    expect(refused?.code).toBe("invalid_request");
    expect(backend.sessions).toEqual([]);
  });

  it("answers every Workout Session read and the Plan Update with routine and no workout", async () => {
    const started = await start({ routine_id: "day-a" });
    const id = started.data?.data.id ?? "";
    const params = { params: { path: { id } } };

    const read = await publicApi().GET("/v1/workout-sessions/{id}", params);
    const list = await publicApi().GET("/v1/workout-sessions");

    const open = await publicApi().GET("/v1/workout-sessions", {
      params: { query: { limit: 1, status: "in_progress" } },
    });

    const finished = await publicApi().POST(
      "/v1/workout-sessions/{id}/finish",
      params
    );

    const preview = await publicApi().GET(
      "/v1/workout-sessions/{id}/plan-update",
      params
    );

    const applied = await publicApi().POST(
      "/v1/workout-sessions/{id}/plan-update",
      params
    );

    for (const answered of [
      read.data?.data,
      list.data?.data[0],
      open.data?.data[0],
      finished.data?.data,
    ]) {
      expect(answered?.routine).toEqual(DAY_A);
      expect(answered).not.toHaveProperty("workout");
    }

    for (const answered of [preview.data?.data, applied.data?.data]) {
      expect(answered?.routine).toEqual({ cover: null, ...DAY_A });
      expect(answered).not.toHaveProperty("workout");
    }
  });

  it("names a gone Routine null under routine alone", async () => {
    backend.seed({ exercises: [], finished: true, id: "s1", routineId: null });

    const read = await publicApi().GET("/v1/workout-sessions/{id}", {
      params: { path: { id: "s1" } },
    });

    const preview = await publicApi().GET(
      "/v1/workout-sessions/{id}/plan-update",
      { params: { path: { id: "s1" } } }
    );

    for (const answered of [read.data?.data, preview.data?.data]) {
      expect(answered?.routine).toBeNull();
      expect(answered).not.toHaveProperty("workout");
    }
  });
});
