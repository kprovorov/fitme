import { describe, expect, it } from "vitest";

import type {
  ListedWorkoutSessions,
  UserServices,
  Weighed,
  WorkoutSessionInFull,
} from "../services.js";
import { fakeServices, signedInAs, testApp } from "../test/harness.js";

const SESSION_ID = "6f1c0c9e-2b7a-4c1e-9a55-3c2d1e0f4a11";
const WORKOUT_ID = "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f";

const PLAN = { id: "0b9e1a52-7c1d-4f3e-8a2b-5d6c7e8f9a01", name: "Strength" };

/** A Workout Session summary as the facade answers it, its Routine under `routine`. */
type Summary = ListedWorkoutSessions["sessions"][number];

const summary: Summary = {
  completed_rep_count: 8,
  exercise_count: 2,
  finished_at: null,
  id: SESSION_ID,
  logged_set_count: 1,
  personal_records: [],
  plan: PLAN,
  set_count: 5,
  started_at: "2026-10-01T10:00:00.123456+00:00",
  status: "in_progress",
  trained_exercises: [],
  routine: { id: WORKOUT_ID, name: "Push" },
  volume: 644,
};

const finishedSummary: Summary = {
  ...summary,
  finished_at: "2026-09-30T11:00:00+00:00",
  id: "7a8b9c0d-1e2f-4a3b-8c4d-5e6f7a8b9c0d",
  personal_records: [
    {
      exercise_slug: "barbell-bench-press",
      kind: "weight",
      reps: 3,
      weight: 225,
    },
    { exercise_slug: "pull-up", kind: "reps", reps: 12, weight: 0 },
  ],
  plan: null,
  routine: null,
  started_at: "2026-09-30T10:00:00+00:00",
  status: "finished",
  trained_exercises: [
    { exercise_slug: "barbell-bench-press", set_count: 4 },
    { exercise_slug: "Legacy_Squat", set_count: 2 },
  ],
};

/**
 * A summary as the API answers it: its Routine under `routine` and, until the
 * contract of ADR 0029, under `workout` too.
 */
const shownSummary = (listed: Summary) => ({
  ...listed,
  workout: listed.routine,
});

type ListOptions = Parameters<UserServices["listWorkoutSessions"]>[0];

type ListPage = Awaited<
  ReturnType<UserServices["listWorkoutSessions"]>
>["value"];

/**
 * A facade whose list answers `page` in `weightUnit` and records the options
 * it got.
 */
const listing = (
  page: ListPage,
  weightUnit: Weighed<ListPage>["weightUnit"] = "kg"
) => {
  const calls: ListOptions[] = [];

  const services = fakeServices({
    listWorkoutSessions: (options) => {
      calls.push(options);

      return Promise.resolve({ value: page, weightUnit });
    },
  });

  return { calls, services };
};

const get = (app: ReturnType<typeof testApp>["app"], path: string) =>
  app.request(path, { headers: signedInAs("user_alice") });

describe("gET /v1/workout-sessions", () => {
  it("answers a page of the User's Workout Sessions with their counts", async () => {
    const { calls, services } = listing({
      sessions: [summary, finishedSummary],
      total: 2,
    });

    const { app, servicesFor } = testApp({ services });

    const response = await get(app, "/v1/workout-sessions");

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toStrictEqual({
      data: [shownSummary(summary), shownSummary(finishedSummary)],
      hasMore: false,
      total: 2,
      weight_unit: "kg",
    });
    expect(calls).toStrictEqual([{ limit: 20, offset: 0, status: "all" }]);
    expect(servicesFor).toStrictEqual(["user_alice"]);
  });

  it("answers each Workout Session's Routine under `routine` and `workout` alike, `null` in both once it's gone", async () => {
    const { services } = listing({
      sessions: [summary, finishedSummary],
      total: 2,
    });

    const { app } = testApp({ services });

    const response = await get(app, "/v1/workout-sessions");

    const body = await response.json();
    expect(
      body.data.map(
        ({
          routine,
          workout,
        }: {
          routine: Summary["routine"];
          workout: Summary["routine"];
        }) => ({
          routine,
          workout,
        })
      )
    ).toStrictEqual([
      {
        routine: { id: WORKOUT_ID, name: "Push" },
        workout: { id: WORKOUT_ID, name: "Push" },
      },
      { routine: null, workout: null },
    ]);
  });

  it("passes status, limit and offset through, and says when more follow", async () => {
    const { calls, services } = listing({ sessions: [summary], total: 3 });
    const { app } = testApp({ services });

    const response = await get(
      app,
      "/v1/workout-sessions?status=in_progress&limit=1&offset=1"
    );

    await expect(response.json()).resolves.toStrictEqual({
      data: [shownSummary(summary)],
      hasMore: true,
      total: 3,
      weight_unit: "kg",
    });
    expect(calls).toStrictEqual([
      { limit: 1, offset: 1, status: "in_progress" },
    ]);
  });

  it("returns Personal records with legacy stored Exercise slugs unchanged", async () => {
    const record = {
      exercise_slug: "Legacy_Squat",
      kind: "weight" as const,
      reps: 5,
      weight: 110,
    };

    const session = { ...finishedSummary, personal_records: [record] };
    const { services } = listing({ sessions: [session], total: 1 });
    const { app, reported } = testApp({ services });

    const response = await get(app, "/v1/workout-sessions");

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.data[0].personal_records).toStrictEqual([record]);
    expect(reported).toStrictEqual([]);
  });

  it("answers the Exercises trained in each session as the services give them", async () => {
    const { services } = listing({
      sessions: [summary, finishedSummary],
      total: 2,
    });

    const { app, reported } = testApp({ services });

    const response = await get(app, "/v1/workout-sessions");

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(
      body.data.map((session: Summary) => session.trained_exercises)
    ).toStrictEqual([
      [],
      [
        { exercise_slug: "barbell-bench-press", set_count: 4 },
        { exercise_slug: "Legacy_Squat", set_count: 2 },
      ],
    ]);
    expect(reported).toStrictEqual([]);
  });

  it("answers an empty page with the total past the end", async () => {
    const { services } = listing({ sessions: [], total: 3 });
    const { app } = testApp({ services });

    const response = await get(app, "/v1/workout-sessions?offset=10");

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toStrictEqual({
      data: [],
      hasMore: false,
      total: 3,
      weight_unit: "kg",
    });
  });

  it.each([
    ["limit=0", "limit"],
    ["limit=51", "limit"],
    ["limit=1.5", "limit"],
    ["limit=ten", "limit"],
    ["offset=-1", "offset"],
    ["status=open", "status"],
  ])("answers 400 invalid_request for %s, unreported", async (query, field) => {
    const { app, reported } = testApp();

    const response = await get(app, `/v1/workout-sessions?${query}`);

    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.error.code).toBe("invalid_request");
    expect(body.error.message).toContain(`${field}:`);
    expect(reported).toStrictEqual([]);
  });

  it("never shows fields beyond the contract", async () => {
    const PULL_UP = { exercise_slug: "pull-up", set_count: 3 };

    const withInternals = {
      ...summary,
      plan: { ...PLAN, deleted_at: null },
      trained_exercises: [{ ...PULL_UP, muscle_groups: ["lats"] }],
      routine: { id: WORKOUT_ID, name: "Push", order: 1 },
      user_id: "user_alice",
    };

    // A summary with fields beyond the contract, as a service might add them.
    const { services } = listing({ sessions: [withInternals], total: 1 });

    const { app } = testApp({ services });

    const response = await get(app, "/v1/workout-sessions");

    await expect(response.json()).resolves.toStrictEqual({
      data: [
        {
          ...shownSummary(summary),
          trained_exercises: [PULL_UP],
        },
      ],
      hasMore: false,
      total: 1,
      weight_unit: "kg",
    });
  });

  it("answers each session's volume in the User's weight unit", async () => {
    const { services } = listing({ sessions: [summary], total: 1 }, "lbs");
    const { app } = testApp({ services });

    const response = await get(app, "/v1/workout-sessions?status=finished");

    await expect(response.json()).resolves.toStrictEqual({
      data: [expect.objectContaining({ completed_rep_count: 8, volume: 644 })],
      hasMore: false,
      total: 1,
      weight_unit: "lbs",
    });
  });

  it("answers the Personal records each session earned, in the User's weight unit", async () => {
    const { services } = listing(
      { sessions: [summary, finishedSummary], total: 2 },
      "lbs"
    );

    const { app } = testApp({ services });

    const response = await get(app, "/v1/workout-sessions");

    await expect(response.json()).resolves.toStrictEqual({
      data: [
        expect.objectContaining({ id: summary.id, personal_records: [] }),
        expect.objectContaining({
          id: finishedSummary.id,
          personal_records: [
            {
              exercise_slug: "barbell-bench-press",
              kind: "weight",
              reps: 3,
              weight: 225,
            },
            { exercise_slug: "pull-up", kind: "reps", reps: 12, weight: 0 },
          ],
        }),
      ],
      hasMore: false,
      total: 2,
      weight_unit: "lbs",
    });
  });

  it("answers 401 without a token", async () => {
    const { app } = testApp();

    const response = await app.request("/v1/workout-sessions");

    expect(response.status).toBe(401);
  });
});

const set = {
  id: "3e4f5a6b-7c8d-4e9f-8a1b-2c3d4e5f6a7b",
  logged_at: "2026-10-01T10:05:00+00:00",
  note: null,
  order: 1,
  reps_completed: 8,
  reps_recommended: 8,
  rest_recommended: 90,
  weight_completed: 80.5,
  weight_recommended: 80,
};

const unloggedSet = {
  id: "4f5a6b7c-8d9e-4f0a-9b2c-3d4e5f6a7b8c",
  logged_at: null,
  note: null,
  order: 2,
  reps_completed: null,
  reps_recommended: 8,
  rest_recommended: null,
  weight_completed: null,
  weight_recommended: null,
};

const exercise = {
  exercise_slug: "barbell-bench-press",
  id: "2d3e4f5a-6b7c-4d8e-9f0a-1b2c3d4e5f6a",
  order: 1,
  previous_sets: [
    { number: 1, reps_completed: 8, weight_completed: 75 },
    { number: 3, reps_completed: 12, weight_completed: null },
  ],
  sets: [set, unloggedSet],
};

const sessionFields = {
  finished_at: null,
  id: SESSION_ID,
  plan: summary.plan,
  routine: summary.routine,
  started_at: summary.started_at,
  status: "in_progress",
} as const;

/** The Workout Session as the facade answers it. */
const fromServices: Weighed<WorkoutSessionInFull> = {
  value: { ...sessionFields, exercises: [exercise], personal_records: [] },
  weightUnit: "lbs",
};

/** The same Workout Session as the API answers it. */
const shown = {
  ...sessionFields,
  exercises: [exercise],
  personal_records: [],
  weight_unit: "lbs",
  workout: sessionFields.routine,
};

describe("gET /v1/workout-sessions/:id", () => {
  it("answers the Workout Session in full with its weight unit, Exercises by slug only, each with its Previous sets", async () => {
    const asked: string[] = [];

    const { app, servicesFor } = testApp({
      services: fakeServices({
        getWorkoutSession: (id) => {
          asked.push(id);

          return Promise.resolve(fromServices);
        },
      }),
    });

    const response = await get(app, `/v1/workout-sessions/${SESSION_ID}`);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toStrictEqual({ data: shown });
    expect(asked).toStrictEqual([SESSION_ID]);
    expect(servicesFor).toStrictEqual(["user_alice"]);
  });

  it("answers the Personal records a finished Workout Session earned, in its weight unit", async () => {
    const personalRecords: WorkoutSessionInFull["personal_records"] = [
      {
        exercise_slug: "barbell-bench-press",
        kind: "weight",
        reps: 6,
        weight: 185,
      },
      { exercise_slug: "pull-up", kind: "reps", reps: 12, weight: 0 },
    ];

    const finished = {
      finished_at: "2026-10-01T11:00:00+00:00",
      personal_records: personalRecords,
      status: "finished",
    } as const;

    const { app } = testApp({
      services: fakeServices({
        getWorkoutSession: () =>
          Promise.resolve({
            ...fromServices,
            value: { ...fromServices.value, ...finished },
          }),
      }),
    });

    const response = await get(app, `/v1/workout-sessions/${SESSION_ID}`);

    await expect(response.json()).resolves.toStrictEqual({
      data: { ...shown, ...finished },
    });
  });

  it("answers `null` under `routine` and `workout` once its Routine is gone", async () => {
    const { app } = testApp({
      services: fakeServices({
        getWorkoutSession: () =>
          Promise.resolve({
            ...fromServices,
            value: { ...fromServices.value, routine: null },
          }),
      }),
    });

    const response = await get(app, `/v1/workout-sessions/${SESSION_ID}`);

    await expect(response.json()).resolves.toStrictEqual({
      data: { ...shown, routine: null, workout: null },
    });
  });

  it("answers 404 not_found when the User has no such Workout Session, unreported", async () => {
    const { app, reported } = testApp({
      services: fakeServices({
        getWorkoutSession: () => Promise.resolve(null),
      }),
    });

    const response = await get(app, `/v1/workout-sessions/${SESSION_ID}`);

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toStrictEqual({
      error: { code: "not_found", message: "Workout Session not found" },
    });
    expect(reported).toStrictEqual([]);
  });

  it("answers 400 invalid_request for an id that isn't a uuid, unreported", async () => {
    const { app, reported } = testApp();

    const response = await get(app, "/v1/workout-sessions/not-a-uuid");

    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.error.code).toBe("invalid_request");
    expect(reported).toStrictEqual([]);
  });

  it("never shows internal fields", async () => {
    const [storedExercise] = fromServices.value.exercises;

    const withInternals = {
      ...fromServices,
      value: {
        ...fromServices.value,
        exercises: [
          {
            ...storedExercise,
            sets: [{ ...set, workout_session_exercise_id: exercise.id }],
          },
        ],
        user_id: "user_alice",
        workout_id: WORKOUT_ID,
      },
    };

    const { app } = testApp({
      services: fakeServices({
        getWorkoutSession: () => Promise.resolve(withInternals),
      }),
    });

    const response = await get(app, `/v1/workout-sessions/${SESSION_ID}`);

    await expect(response.json()).resolves.toStrictEqual({
      data: { ...shown, exercises: [{ ...exercise, sets: [set] }] },
    });
  });
});
