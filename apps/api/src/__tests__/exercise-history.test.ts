import { memoryRateLimiter } from "@fitme/rate-limit";
import type { ExerciseHistoryQuery } from "@fitme/services/exercise-history";
import { describe, expect, it } from "vitest";

import type {
  ExerciseHistoryAnswer,
  UserServices,
  Weighed,
} from "../services.js";
import { fakeServices, signedInAs, testApp } from "../test/harness.js";
import { workoutPaths } from "../test/workout-paths.js";

const WORKOUT_ID = "6f1c0c9e-2b7a-4c1e-9a55-3c2d1e0f4a11";
const WORKOUT_EXERCISE_ID = "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
const SET_ID = "3e4f5a6b-7c8d-4e9f-8a1b-2c3d4e5f6a7b";
const BODYWEIGHT_SET_ID = "4f5a6b7c-8d9e-4f0a-9b2c-3d4e5f6a7b8c";

const SLUG = "barbell-back-squat";

/** An entry as the facade answers it: with its Plan and Routine, which the route drops. */
const entry: ExerciseHistoryAnswer["entries"][number] = {
  id: WORKOUT_EXERCISE_ID,
  plan: { id: "0b9e1a52-7c1d-4f3e-8a2b-5d6c7e8f9a01", name: "Strength" },
  routine: { id: "2d3e4f5a-6b7c-4d8e-9f0a-1b2c3d4e5f6a", name: "Legs" },
  sets: [
    {
      id: SET_ID,
      logged_at: "2026-10-01T10:05:00+00:00",
      note: "Left shoulder clicked on rep 6",
      order: 1,
      reps_completed: 8,
      reps_recommended: 8,
      weight_completed: 80.5,
      weight_recommended: 80,
    },
    {
      // a bodyweight set: logged reps, no weight
      id: BODYWEIGHT_SET_ID,
      logged_at: "2026-10-01T10:10:00+00:00",
      note: null,
      order: 2,
      reps_completed: 12,
      reps_recommended: null,
      weight_completed: null,
      weight_recommended: null,
    },
  ],
  workout: {
    finished_at: "2026-10-01T11:00:00+00:00",
    id: WORKOUT_ID,
    started_at: "2026-10-01T10:00:00+00:00",
  },
};

/** The entry's Workout, as both families answer it under their own field. */
const answeredWorkout = {
  finished_at: "2026-10-01T11:00:00+00:00",
  id: WORKOUT_ID,
  started_at: "2026-10-01T10:00:00+00:00",
};

/**
 * The rest of the same entry as the route answers it: no Plan, no Routine, no
 * `logged_at`, each set with its note.
 */
const answeredEntry = {
  id: WORKOUT_EXERCISE_ID,
  sets: [
    {
      id: SET_ID,
      note: "Left shoulder clicked on rep 6",
      order: 1,
      reps_completed: 8,
      reps_recommended: 8,
      weight_completed: 80.5,
      weight_recommended: 80,
    },
    {
      id: BODYWEIGHT_SET_ID,
      note: null,
      order: 2,
      reps_completed: 12,
      reps_recommended: null,
      weight_completed: null,
      weight_recommended: null,
    },
  ],
};

type Page = Awaited<ReturnType<UserServices["getExerciseHistory"]>>["value"];

/**
 * A facade whose Exercise history answers `page` in `weightUnit` and records
 * the queries it got.
 */
const listing = (
  page: Page,
  weightUnit: Weighed<Page>["weightUnit"] = "kg"
) => {
  const calls: ExerciseHistoryQuery[] = [];

  const services = fakeServices({
    getExerciseHistory: (query) => {
      calls.push(query);

      return Promise.resolve({ value: page, weightUnit });
    },
  });

  return { calls, services };
};

describe.each(workoutPaths)("gET $exercises", ({ exercises, historyField }) => {
  const answered = { ...answeredEntry, [historyField]: answeredWorkout };

  const get = (app: ReturnType<typeof testApp>["app"], query: string) =>
    app.request(`${exercises}?${query}`, {
      headers: signedInAs("user_alice"),
    });

  it("answers a page of the User's entries for the Exercise, with its bodyweight set", async () => {
    const { calls, services } = listing({ entries: [entry], total: 1 });
    const { app, servicesFor } = testApp({ services });

    const response = await get(app, `exercise_slug=${SLUG}`);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toStrictEqual({
      data: [answered],
      hasMore: false,
      total: 1,
      weight_unit: "kg",
    });
    expect(calls).toStrictEqual([{ exerciseSlug: SLUG, limit: 20, offset: 0 }]);
    expect(servicesFor).toStrictEqual(["user_alice"]);
  });

  it("passes limit and offset through, and says when more follow", async () => {
    const { calls, services } = listing({ entries: [entry], total: 5 });
    const { app } = testApp({ services });

    const response = await get(app, `exercise_slug=${SLUG}&limit=1&offset=1`);

    await expect(response.json()).resolves.toMatchObject({
      hasMore: true,
      total: 5,
    });
    expect(calls).toStrictEqual([{ exerciseSlug: SLUG, limit: 1, offset: 1 }]);
  });

  it("answers an empty page past the end, with the total", async () => {
    const { services } = listing({ entries: [], total: 3 });
    const { app } = testApp({ services });

    const response = await get(app, `exercise_slug=${SLUG}&offset=10`);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toStrictEqual({
      data: [],
      hasMore: false,
      total: 3,
      weight_unit: "kg",
    });
  });

  it("answers an empty page for an Exercise the User never did", async () => {
    const { services } = listing({ entries: [], total: 0 });
    const { app, reported } = testApp({ services });

    const response = await get(app, "exercise_slug=never-done-this");

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toStrictEqual({
      data: [],
      hasMore: false,
      total: 0,
      weight_unit: "kg",
    });
    expect(reported).toStrictEqual([]);
  });

  it("answers the weights in the User's weight unit", async () => {
    const { services } = listing({ entries: [entry], total: 1 }, "lbs");
    const { app } = testApp({ services });

    const response = await get(app, `exercise_slug=${SLUG}`);

    await expect(response.json()).resolves.toMatchObject({
      weight_unit: "lbs",
    });
  });

  it("never shows fields beyond the contract", async () => {
    const entryWithExtraFields = {
      ...entry,
      sets: [{ ...entry.sets[0], rest_recommended: 90 }],
      user_id: "user_alice",
    };

    const { services } = listing({
      entries: [entryWithExtraFields],
      total: 1,
    });

    const { app } = testApp({ services });

    const response = await get(app, `exercise_slug=${SLUG}`);

    await expect(response.json()).resolves.toStrictEqual({
      data: [{ ...answered, sets: [answeredEntry.sets[0]] }],
      hasMore: false,
      total: 1,
      weight_unit: "kg",
    });
  });

  it.each([
    ["", "exercise_slug"],
    ["exercise_slug=", "exercise_slug"],
    ["exercise_slug=Barbell_Squat", "exercise_slug"],
    [`exercise_slug=${SLUG}&limit=0`, "limit"],
    [`exercise_slug=${SLUG}&limit=51`, "limit"],
    [`exercise_slug=${SLUG}&limit=1.5`, "limit"],
    [`exercise_slug=${SLUG}&limit=ten`, "limit"],
    [`exercise_slug=${SLUG}&offset=-1`, "offset"],
  ])("answers 400 invalid_request for %s, unreported", async (query, field) => {
    const { app, reported } = testApp();

    const response = await get(app, query);

    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.error.code).toBe("invalid_request");
    expect(body.error.message).toContain(`${field}:`);
    expect(reported).toStrictEqual([]);
  });

  it("answers 401 without a token", async () => {
    const { app } = testApp();

    const response = await app.request(`${exercises}?exercise_slug=${SLUG}`);

    expect(response.status).toBe(401);
  });

  it("answers 429 with Retry-After once the User is over their limit", async () => {
    const { services } = listing({ entries: [], total: 0 });

    const { app, reported } = testApp({
      rateLimiter: memoryRateLimiter({ limit: 1, windowMs: 60_000 }),
      services,
    });

    const first = await get(app, `exercise_slug=${SLUG}`);
    const second = await get(app, `exercise_slug=${SLUG}`);

    expect(first.status).toBe(200);
    expect(second.status).toBe(429);
    const body = await second.json();
    expect(body.error.code).toBe("rate_limited");
    expect(Number(second.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect(reported).toStrictEqual([]);
  });
});
