import type {
  CreatePlanOptions,
  NewPlanWithRoutines,
} from "@fitme/services/plans";
import { describe, expect, it } from "vitest";

import {
  fakeServices,
  libraryCover,
  libraryExercise,
  signedInAs,
  testApp,
} from "../test/harness.js";

const planId = "6f0c1d7e-3b1a-4d7e-9a43-2f6b0c1e5a10";

/** The test Library's Exercises, a squat and a hinge. */
const exercises = [
  libraryExercise("barbell-back-squat", ["quadriceps"]),
  libraryExercise("barbell-deadlift", ["hamstrings"]),
];

const LEGS_COVER = "5b1e7c2a-8d4f-4a6b-9c3e-1f2a3b4c5d6e";
const HINGE_COVER = "9e8d7c6b-5a4f-4e3d-8c2b-1a0f9e8d7c6b";
const CHEST_COVER = "3c4d5e6f-7a8b-4c9d-8e0f-1a2b3c4d5e6f";

/** A field of the services' answer the contract never shows. */
const LEGACY_OR_INTERNAL_FIELD =
  /"(?<field>exercise_id|exercise|deleted_at|request_key|user_id)"/u;

/**
 * A valid body: two Routines over the Exercises the test library knows, under
 * `workouts`, their old name (ADR 0029): the old-name cases the contract
 * deletes.
 */
const body = () => ({
  description: "Three full-body days",
  experience_level: "intermediate",
  frequency: 3,
  goal: "muscle-gain",
  name: "Full body",
  place: "gym",
  workout_duration: 60,
  workouts: [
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
});

/** The same body with its Routines under `routines`. */
const routinesBody = () => {
  const { workouts, ...rest } = body();

  return { ...rest, routines: workouts };
};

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
    cover: null,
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

/**
 * The created Plan as the contract shows it, without its `weight_unit`: its
 * Routines under both names.
 */
const created = {
  ...createdColumns,
  routines: createdRoutines,
  workouts: createdRoutines,
};

/** The created Plan as the facade answers it: `routines` alone, with internal fields. */
const servicesCreated = {
  ...createdColumns,
  deleted_at: null,
  routines: createdRoutines.map((routine) => ({
    ...routine,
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
  routines?: ReturnType<typeof body>["workouts"];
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
  it("creates the Plan, active by default, with no Covers from a Library without any, and answers it in full with its weight unit", async () => {
    const { calls, services } = recordingServices();
    const { app, reported, servicesFor } = testApp({ services });

    const response = await post(app, body());

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toStrictEqual({
      data: { ...created, weight_unit: "kg" },
    });
    const { workouts, ...metadata } = body();
    expect(calls).toStrictEqual([
      {
        options: { activate: true },
        // The Library has no Covers, so no Routine gets one.
        plan: {
          ...metadata,
          routines: workouts.map((routine) => ({ ...routine, cover: null })),
        },
      },
    ]);
    expect(servicesFor).toStrictEqual(["user_alice"]);
    expect(reported).toStrictEqual([]);
  });

  it("gives each Routine the Cover of the muscle group it trains most", async () => {
    const { calls, services } = recordingServices();

    const { app, reported } = testApp({
      covers: [
        libraryCover(CHEST_COVER, ["chest"]),
        libraryCover(HINGE_COVER, ["hamstrings"]),
        libraryCover(LEGS_COVER, ["quadriceps"]),
      ],
      exercises,
      services,
    });

    const response = await post(app, body());

    expect(response.status).toBe(201);
    // Day A ties quadriceps and hamstrings, so its first-met group wins.
    expect(
      calls[0].plan.routines.map((routine) => routine.cover)
    ).toStrictEqual([LEGS_COVER, HINGE_COVER]);
    expect(reported).toStrictEqual([]);
  });

  it("gives no two Routines the same Cover while the Library has enough", async () => {
    const { calls, services } = recordingServices();

    const { app } = testApp({
      covers: [
        libraryCover(LEGS_COVER, ["quadriceps"]),
        libraryCover(CHEST_COVER, ["chest"]),
      ],
      exercises,
      services,
    });

    const payload = body();
    // Both Routines train quadriceps most, and only one Cover suits them.
    payload.workouts[1].exercises[0].exercise_slug = "barbell-back-squat";

    await post(app, payload);

    expect(
      calls[0].plan.routines.map((routine) => routine.cover)
    ).toStrictEqual([LEGS_COVER, CHEST_COVER]);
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
    payload.workouts[0].exercises[0].exercise_slug = "made-up-press";
    payload.workouts[1].exercises.push({
      exercise_slug: "made-up-press",
      sets: [
        { reps_recommended: 5, rest_recommended: 60, weight_recommended: 0 },
      ],
    });
    payload.workouts[1].exercises.push({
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

  it("answers a reported 503 library_unavailable when the Legacy Library's index, which holds the Covers, can't load, writing nothing", async () => {
    const { app, libraryIndex, reported } = testApp({
      indexLoads: "fail",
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
    expect(reported).toStrictEqual([libraryIndex.state.outage]);
  });

  it("loads the Library index once, on the first write, so a warm instance checks with no call", async () => {
    const { services } = recordingServices();
    const { app, libraryIndex } = testApp({ services });

    expect(libraryIndex.state.loads).toBe(0);

    await post(app, body());
    await post(app, body());

    expect(libraryIndex.state.loads).toBe(1);
  });

  it("tries the load again on the next write after a failed first load", async () => {
    const { services } = recordingServices();
    const { app, libraryIndex } = testApp({ indexLoads: "fail", services });

    await post(app, body());
    await post(app, body());

    expect(libraryIndex.state.loads).toBe(2);
  });

  it("checks slugs against the new Library alone: an unknown one never loads the index", async () => {
    const { app, libraryIndex, reported } = testApp({
      services: fakeServices({}),
    });

    const payload = body();
    payload.workouts[0].exercises[0].exercise_slug = "made-up-press";

    const response = await post(app, payload);

    expect(response.status).toBe(400);
    expect(libraryIndex.state.loads).toBe(0);
    expect(reported).toStrictEqual([]);
  });

  it("answers a reported 503 library_unavailable when the new Library can't load, writing nothing", async () => {
    const { app, exerciseLibrary, libraryIndex, reported } = testApp({
      exerciseLibraryLoads: "fail",
      services: fakeServices({}),
    });

    const response = await post(app, body());

    expect(response.status).toBe(503);
    const answer = await response.json();
    expect(answer.error.code).toBe("library_unavailable");
    expect(libraryIndex.state.loads).toBe(0);
    expect(reported).toStrictEqual([exerciseLibrary.state.outage]);
  });

  it("stores an old slug the new Library's map still resolves as sent, its Cover picked from the replacement's muscle groups", async () => {
    const { calls, services } = recordingServices();

    const { app, reported } = testApp({
      covers: [
        libraryCover(LEGS_COVER, ["quadriceps"]),
        libraryCover(CHEST_COVER, ["chest"]),
      ],
      exercises,
      services,
    });

    const payload = body();
    // bench-press is barbell-bench-press's old slug, a chest Exercise
    payload.workouts[1].exercises[0].exercise_slug = "bench-press";

    const response = await post(app, payload);

    expect(response.status).toBe(201);
    expect(
      calls[0].plan.routines[1].exercises.map(
        (exercise) => exercise.exercise_slug
      )
    ).toStrictEqual(["bench-press"]);
    expect(
      calls[0].plan.routines.map((routine) => routine.cover)
    ).toStrictEqual([LEGS_COVER, CHEST_COVER]);
    expect(reported).toStrictEqual([]);
  });

  it("falls back to any Cover for a muscle group the legacy list doesn't share", async () => {
    const { calls, services } = recordingServices();

    // The plank trains core, which no legacy Cover is tagged with.
    const { app } = testApp({
      covers: [libraryCover(CHEST_COVER, ["chest"])],
      services,
    });

    const payload = body();
    payload.workouts = [
      {
        ...payload.workouts[0],
        exercises: [
          { ...payload.workouts[0].exercises[0], exercise_slug: "plank" },
        ],
      },
    ];

    const response = await post(app, payload);

    expect(response.status).toBe(201);
    expect(
      calls[0].plan.routines.map((routine) => routine.cover)
    ).toStrictEqual([CHEST_COVER]);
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
        payload.workouts = [];
      }),
    ],
    [
      "a Routine without Exercises",
      invalid((payload) => {
        payload.workouts[1].exercises = [];
      }),
    ],
    [
      "an Exercise without sets",
      invalid((payload) => {
        payload.workouts[0].exercises[0].sets = [];
      }),
    ],
    [
      "reps over the limit",
      invalid((payload) => {
        payload.workouts[0].exercises[0].sets[0].reps_recommended = 1001;
      }),
    ],
    [
      "zero reps",
      invalid((payload) => {
        payload.workouts[0].exercises[0].sets[0].reps_recommended = 0;
      }),
    ],
    [
      "a weight over the limit",
      invalid((payload) => {
        payload.workouts[0].exercises[0].sets[0].weight_recommended = 10_000.5;
      }),
    ],
    [
      "a negative weight",
      invalid((payload) => {
        payload.workouts[0].exercises[0].sets[0].weight_recommended = -1;
      }),
    ],
    [
      "a weight with 3 decimals",
      invalid((payload) => {
        payload.workouts[0].exercises[0].sets[0].weight_recommended = 80.125;
      }),
    ],
    [
      "a malformed slug",
      invalid((payload) => {
        payload.workouts[0].exercises[0].exercise_slug = "Barbell Back Squat";
      }),
    ],
    ["an unknown field on the Plan", { ...body(), is_active: true }],
    [
      "an unknown field on a set",
      invalid((payload) => {
        Object.assign(payload.workouts[0].exercises[0].sets[0], { order: 2 });
      }),
    ],
    [
      "a legacy exercise_id",
      invalid((payload) => {
        Object.assign(payload.workouts[0].exercises[0], {
          exercise_id: "f6c1b5a7-2d84-4e5f-8b6c-8a0d2f4b6c70",
        });
      }),
    ],
    [
      "a Routine's cover (the server assigns it)",
      invalid((payload) => {
        Object.assign(payload.workouts[0], {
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

  it("creates from a body under `routines` exactly what the same body under `workouts` creates", async () => {
    const { calls, services } = recordingServices();

    const { app, reported } = testApp({
      covers: [
        libraryCover(HINGE_COVER, ["hamstrings"]),
        libraryCover(LEGS_COVER, ["quadriceps"]),
      ],
      exercises,
      services,
    });

    const underRoutines = await post(app, routinesBody());
    const underWorkouts = await post(app, body());

    const answer = await underRoutines.json();
    expect({ answer, status: underRoutines.status }).toStrictEqual({
      answer: { data: { ...created, weight_unit: "kg" } },
      status: 201,
    });
    await expect(underWorkouts.json()).resolves.toStrictEqual(answer);
    // Two calls, asked the very same thing
    expect(calls).toStrictEqual([calls[1], calls[1]]);
    expect(
      calls[0].plan.routines.map((routine) => routine.cover)
    ).toStrictEqual([LEGS_COVER, HINGE_COVER]);
    expect(reported).toStrictEqual([]);
  });

  it("checks a body under `routines` as it checks one under `workouts`", async () => {
    // createPlan isn't faked: calling it would fail the request with a 500
    const { app, reported } = testApp({ services: fakeServices({}) });

    const empty = await post(app, { ...routinesBody(), routines: [] });
    const unknownSlug = routinesBody();
    unknownSlug.routines[0].exercises[0].exercise_slug = "made-up-press";
    const unknown = await post(app, unknownSlug);

    expect(empty.status).toBe(400);
    await expect(empty.json()).resolves.toMatchObject({
      error: { code: "invalid_request" },
    });
    expect({
      answer: await unknown.json(),
      status: unknown.status,
    }).toStrictEqual({
      answer: {
        error: {
          code: "unknown_exercises",
          message: "Unknown exercise_slug(s): made-up-press",
        },
      },
      status: 400,
    });
    expect(reported).toStrictEqual([]);
  });

  it.each([
    [
      "both `routines` and `workouts`",
      { ...body(), routines: body().workouts },
      "routines: Send the Plan's Routines under `routines` or `workouts`, not both",
    ],
    [
      "neither `routines` nor `workouts`",
      (({ workouts: _workouts, ...rest }) => rest)(body()),
      "routines: Send the Plan's Routines under `routines` (or `workouts`, their old name)",
    ],
  ] as const)(
    "answers 400 invalid_request for a body with %s, writing nothing, unreported",
    async (_case, payload, message) => {
      // createPlan isn't faked: calling it would fail the request with a 500
      const { app, reported } = testApp({ services: fakeServices({}) });

      const response = await post(app, payload);

      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toStrictEqual({
        error: { code: "invalid_request", message },
      });
      expect(reported).toStrictEqual([]);
    }
  );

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
