import type {
  CreatePlanOptions,
  NewPlanWithRoutines,
} from "@fitme/services/plans";
import { describe, expect, it } from "vitest";

import { fakeServices, signedInAs, testApp } from "../test/harness.js";

const planId = "6f0c1d7e-3b1a-4d7e-9a43-2f6b0c1e5a10";

/** A stale Cover a fake hands in for a Routine (ADR 0030): never shown. */
const STORED_COVER = "5b1e7c2a-8d4f-4a6b-9c3e-1f2a3b4c5d6e";

/** A field of the services' answer the contract never shows. */
const LEGACY_OR_INTERNAL_FIELD =
  /"(?<field>cover|exercise_id|exercise|deleted_at|request_key|user_id)"/u;

/** A valid body: two Routines over the Exercises the test library knows. */
const body = () => ({
  description: "Three full-body days",
  experience_level: "intermediate",
  frequency: 3,
  goal: "muscle-gain",
  name: "Full body",
  place: "gym",
  routines: [
    {
      description: "Squats then deadlifts",
      exercises: [
        {
          exercise_slug: "barbell-back-squat",
          sets: [
            {
              reps_recommended: 8,
              rest_recommended: 120,
              weight_recommended: 80.5,
            },
          ],
        },
        {
          exercise_slug: "barbell-deadlift",
          sets: [
            {
              reps_recommended: 5,
              rest_recommended: 180,
              weight_recommended: 120,
            },
          ],
        },
      ],
      name: "Day A",
    },
    {
      description: "Deadlifts only",
      exercises: [
        {
          exercise_slug: "barbell-deadlift",
          sets: [
            {
              reps_recommended: 5,
              rest_recommended: 180,
              weight_recommended: 0,
            },
          ],
        },
      ],
      name: "Day B",
    },
  ],
  workout_duration: 60,
});

/** The created Plan's own columns. */
const createdColumns = {
  created_at: "2026-10-24T09:00:00+00:00",
  description: "Three full-body days",
  experience_level: "intermediate",
  frequency: 3,
  goal: "muscle-gain",
  id: planId,
  is_active: true,
  name: "Full body",
  note: null,
  place: "gym",
  updated_at: "2026-10-24T09:00:00+00:00",
  workout_duration: 60,
};

/** The created Plan's Routines. */
const createdRoutines = [
  {
    description: "Squats then deadlifts",
    exercises: [
      {
        exercise_slug: "barbell-back-squat",
        id: "c3f8e2d4-9a51-4b2c-9e3f-5d7a9c1e3f40",
        order: 1,
        sets: [
          {
            id: "d4a9f3e5-0b62-4c3d-8f4a-6e8b0d2f4a50",
            order: 1,
            reps_recommended: 8,
            rest_recommended: 120,
            weight_recommended: 80.5,
          },
        ],
      },
    ],
    id: "a1d6c0b2-7e3f-4f0a-9c1d-3b5e7a9c1d20",
    name: "Day A",
    order: 1,
  },
];

/** The created Plan as the contract shows it, without its `weight_unit`. */
const created = { ...createdColumns, routines: createdRoutines };

/**
 * The created Plan as the facade answers it: `routines` alone, with internal
 * fields and the Cover the services still hold.
 */
const servicesCreated = {
  ...createdColumns,
  deleted_at: null,
  routines: createdRoutines.map((routine) => ({
    ...routine,
    cover: STORED_COVER,
    exercises: routine.exercises.map((exercise) => ({
      ...exercise,
      request_key: null,
    })),
  })),
  user_id: "user_alice",
};

/** Services whose `createPlan` records what it was asked and answers `servicesCreated`. */
const recordingServices = (weightUnit: "kg" | "lbs" = "kg") => {
  const calls: { options: CreatePlanOptions; plan: NewPlanWithRoutines }[] = [];

  const services = fakeServices({
    createPlan: (plan, options) => {
      calls.push({ options, plan });

      return Promise.resolve({ value: servicesCreated, weightUnit });
    },
  });

  return { calls, services };
};

type TestPlanPayload = Partial<ReturnType<typeof body>> & {
  activate?: boolean | string;
  note?: string | null;
};

const post = (
  app: ReturnType<typeof testApp>["app"],
  payload: TestPlanPayload,
  headers: Record<string, string> = signedInAs("user_alice")
) =>
  app.request("/v1/plans", {
    body: JSON.stringify(payload),
    headers: { ...headers, "content-type": "application/json" },
    method: "POST",
  });

describe("pOST /v1/plans", () => {
  it("creates the Plan, active by default, and answers it in full with its weight unit", async () => {
    const { calls, services } = recordingServices();
    const { app, reported, servicesFor } = testApp({ services });

    const response = await post(app, body());

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toStrictEqual({
      data: { ...created, weight_unit: "kg" },
    });
    const { routines, ...metadata } = body();
    expect(calls).toStrictEqual([
      { options: { activate: true }, plan: { ...metadata, routines } },
    ]);
    expect(servicesFor).toStrictEqual(["user_alice"]);
    expect(reported).toStrictEqual([]);
  });

  it("passes activate: false on, to keep the active Plan", async () => {
    const { calls, services } = recordingServices();
    const { app } = testApp({ services });

    const response = await post(app, { ...body(), activate: false });

    expect(response.status).toBe(201);
    expect(calls.map((call) => call.options)).toStrictEqual([
      { activate: false },
    ]);
    expect(calls[0].plan).not.toHaveProperty("activate");
  });

  it("takes an optional note, null included", async () => {
    const { calls, services } = recordingServices();
    const { app } = testApp({ services });

    await post(app, { ...body(), note: "Deload every fourth week" });
    await post(app, { ...body(), note: null });

    expect(calls.map((call) => call.plan.note)).toStrictEqual([
      "Deload every fourth week",
      null,
    ]);
  });

  it("answers the weight unit of the User's Profile", async () => {
    const { services } = recordingServices("lbs");
    const { app } = testApp({ services });

    const response = await post(app, body());

    const answer = await response.json();

    expect(answer.data.weight_unit).toBe("lbs");
  });

  it("answers 400 unknown_exercises naming each unknown slug once, writes nothing, unreported", async () => {
    // createPlan isn't faked: calling it would fail the request with a 500
    const { app, reported } = testApp({ services: fakeServices({}) });
    const payload = body();
    payload.routines[0].exercises[0].exercise_slug = "made-up-press";
    payload.routines[1].exercises.push({
      exercise_slug: "made-up-press",
      sets: [
        { reps_recommended: 5, rest_recommended: 60, weight_recommended: 0 },
      ],
    });
    payload.routines[1].exercises.push({
      exercise_slug: "made-up-row",
      sets: [
        { reps_recommended: 5, rest_recommended: 60, weight_recommended: 0 },
      ],
    });

    const response = await post(app, payload);

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toStrictEqual({
      error: {
        code: "unknown_exercises",
        message: "Unknown exercise_slug(s): made-up-press, made-up-row",
      },
    });
    expect(reported).toStrictEqual([]);
  });

  it("answers a reported 503 library_unavailable when the new Library can't load, writing nothing", async () => {
    const { app, exerciseLibrary, reported } = testApp({
      exerciseLibraryLoads: "fail",
      services: fakeServices({}),
    });

    const response = await post(app, body());

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toStrictEqual({
      error: {
        code: "library_unavailable",
        message:
          "The Library is unavailable, so the Exercises couldn't be checked; try again",
      },
    });
    expect(reported).toStrictEqual([exerciseLibrary.state.outage]);
  });

  it("refuses a slug the Library replaced as unknown_exercises, writing nothing", async () => {
    // createPlan isn't faked: calling it would fail the request with a 500
    const { app, reported } = testApp({ services: fakeServices({}) });

    const payload = body();
    // bench-press was barbell-bench-press's slug before the Library replaced it
    payload.routines[1].exercises[0].exercise_slug = "bench-press";

    const response = await post(app, payload);

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toStrictEqual({
      error: {
        code: "unknown_exercises",
        message: "Unknown exercise_slug(s): bench-press",
      },
    });
    expect(reported).toStrictEqual([]);
  });

  it("never shows fields beyond the contract", async () => {
    const { services } = recordingServices();
    const { app } = testApp({ services });

    const response = await post(app, body());

    expect(JSON.stringify(await response.json())).not.toMatch(
      LEGACY_OR_INTERNAL_FIELD
    );
  });

  /** `body()` with one change made by `edit`. */
  const invalid = (edit: (payload: ReturnType<typeof body>) => void) => {
    const payload = body();
    edit(payload);

    return payload;
  };

  it.each([
    [
      // The four optional details may be left out (ADR 0017); the frequency can't.
      "a missing required field",
      invalid((payload) => {
        Reflect.deleteProperty(payload, "frequency");
      }),
    ],
    [
      "an unknown goal",
      invalid((payload) => {
        payload.goal = "get-huge";
      }),
    ],
    [
      "an empty name",
      invalid((payload) => {
        payload.name = "  ";
      }),
    ],
    [
      "no Routines",
      invalid((payload) => {
        payload.routines = [];
      }),
    ],
    [
      "a Routine without Exercises",
      invalid((payload) => {
        payload.routines[1].exercises = [];
      }),
    ],
    [
      "an Exercise without sets",
      invalid((payload) => {
        payload.routines[0].exercises[0].sets = [];
      }),
    ],
    [
      "reps over the limit",
      invalid((payload) => {
        payload.routines[0].exercises[0].sets[0].reps_recommended = 1001;
      }),
    ],
    [
      "zero reps",
      invalid((payload) => {
        payload.routines[0].exercises[0].sets[0].reps_recommended = 0;
      }),
    ],
    [
      "a weight over the limit",
      invalid((payload) => {
        payload.routines[0].exercises[0].sets[0].weight_recommended = 10_000.5;
      }),
    ],
    [
      "a negative weight",
      invalid((payload) => {
        payload.routines[0].exercises[0].sets[0].weight_recommended = -1;
      }),
    ],
    [
      "a weight with 3 decimals",
      invalid((payload) => {
        payload.routines[0].exercises[0].sets[0].weight_recommended = 80.125;
      }),
    ],
    [
      "a malformed slug",
      invalid((payload) => {
        payload.routines[0].exercises[0].exercise_slug = "Barbell Back Squat";
      }),
    ],
    ["an unknown field on the Plan", { ...body(), is_active: true }],
    [
      "an unknown field on a set",
      invalid((payload) => {
        Object.assign(payload.routines[0].exercises[0].sets[0], { order: 2 });
      }),
    ],
    [
      "a legacy exercise_id",
      invalid((payload) => {
        Object.assign(payload.routines[0].exercises[0], {
          exercise_id: "f6c1b5a7-2d84-4e5f-8b6c-8a0d2f4b6c70",
        });
      }),
    ],
    [
      "a Routine's cover, which /v1 no longer has",
      invalid((payload) => {
        Object.assign(payload.routines[0], {
          cover: "0b6f2a54-3c1d-4e8f-9a7b-2d5c6e1f8a90",
        });
      }),
    ],
    ["a non-boolean activate", { ...body(), activate: "no" }],
  ])("answers 400 invalid_request for %s, unreported", async (_, payload) => {
    const { app, reported } = testApp({ services: fakeServices({}) });

    const response = await post(app, payload);

    expect(response.status).toBe(400);
    const answer = await response.json();

    expect(answer.error.code).toBe("invalid_request");
    expect(reported).toStrictEqual([]);
  });

  it("answers 400 invalid_request for a body with its Routines under `workouts`, their old name, writing nothing, unreported", async () => {
    // createPlan isn't faked: calling it would fail the request with a 500
    const { app, reported } = testApp({ services: fakeServices({}) });
    const { routines, ...metadata } = body();

    const oldNamed = { ...metadata, workouts: routines };

    const response = await post(app, oldNamed);

    expect(response.status).toBe(400);
    const answer = await response.json();

    expect(answer.error.code).toBe("invalid_request");
    expect(answer.error.message).toContain("workouts");
    expect(reported).toStrictEqual([]);
  });

  it("answers 415 for a body that isn't JSON, unreported", async () => {
    const { app, reported } = testApp({ services: fakeServices({}) });

    const response = await app.request("/v1/plans", {
      body: "name=Full+body",
      headers: {
        ...signedInAs("user_alice"),
        "content-type": "application/x-www-form-urlencoded",
      },
      method: "POST",
    });

    expect(response.status).toBe(415);
    expect(reported).toStrictEqual([]);
  });

  it("answers 401 without a session token", async () => {
    const { app } = testApp({ services: fakeServices({}) });

    const response = await post(app, body(), {});

    expect(response.status).toBe(401);
  });
});
