import type { PlanRoutineInput } from "@fitme/services/plans";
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
 * A valid body: two Routines over the Exercises the test library knows. The
 * route keeps `workouts` until the contract of ADR 0029 removes it.
 */
const body = () => ({
  workouts: [
    {
      description: "Squats",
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
      ],
      name: "Day C",
    },
    {
      description: "Deadlifts",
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
      name: "Day D",
    },
  ],
});

/** The replaced Plan's own columns. */
const replacedColumns = {
  created_at: "2026-10-20T09:00:00+00:00",
  description: "Three full-body days",
  experience_level: "intermediate",
  frequency: 3,
  goal: "muscle-gain",
  id: planId,
  is_active: false,
  name: "Full body",
  note: null,
  place: "gym",
  updated_at: "2026-10-24T09:00:00+00:00",
  workout_duration: 60,
};

/** The Plan's new Routines. */
const replacedRoutines = [
  {
    cover: null,
    description: "Squats",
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
    name: "Day C",
    order: 1,
  },
];

/**
 * The Plan after the replacement, as the contract shows it, without its
 * `weight_unit`: its Routines under both names.
 */
const replaced = {
  ...replacedColumns,
  routines: replacedRoutines,
  workouts: replacedRoutines,
};

/** The replaced Plan as the facade answers it: `routines` alone, with internal fields. */
const servicesReplaced = {
  ...replacedColumns,
  deleted_at: null,
  routines: replacedRoutines.map((routine) => ({
    ...routine,
    exercises: routine.exercises.map((exercise) => ({
      ...exercise,
      request_key: null,
    })),
  })),
  user_id: "user_alice",
};

/**
 * Services whose `replaceRoutines` records what it was asked and answers
 * `servicesReplaced`, or `null` (no such Plan for the User) with `found: false`.
 */
const recordingServices = ({
  found = true,
  weightUnit = "kg",
}: {
  found?: boolean;
  weightUnit?: "kg" | "lbs";
} = {}) => {
  const calls: { planId: string; routines: PlanRoutineInput[] }[] = [];

  const services = fakeServices({
    replaceRoutines: (id, routines) => {
      calls.push({ planId: id, routines });

      return Promise.resolve(
        found ? { value: servicesReplaced, weightUnit } : null
      );
    },
  });

  return { calls, services };
};

const put = (
  app: ReturnType<typeof testApp>["app"],
  payload: string,
  {
    headers = signedInAs("user_alice"),
    id = planId,
  }: { headers?: Record<string, string>; id?: string } = {}
) =>
  app.request(`/v1/plans/${id}/workouts`, {
    body: payload,
    headers: { ...headers, "content-type": "application/json" },
    method: "PUT",
  });

describe("pUT /v1/plans/{id}/workouts", () => {
  it("replaces the Plan's Routines with the sent ones, with no Covers from a Library without any, and answers the Plan in full with its weight unit", async () => {
    const { calls, services } = recordingServices();
    const { app, reported, servicesFor } = testApp({ services });

    const response = await put(app, JSON.stringify(body()));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toStrictEqual({
      data: { ...replaced, weight_unit: "kg" },
    });
    // The Library has no Covers, so no Routine gets one.
    expect(calls).toStrictEqual([
      {
        planId,
        routines: body().workouts.map((routine) => ({
          ...routine,
          cover: null,
        })),
      },
    ]);
    expect(servicesFor).toStrictEqual(["user_alice"]);
    expect(reported).toStrictEqual([]);
  });

  it("gives each new Workout a fresh Cover for the muscle group it trains most, no two the same", async () => {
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

    const response = await put(app, JSON.stringify(body()));

    expect(response.status).toBe(200);
    expect(calls[0].routines.map((routine) => routine.cover)).toStrictEqual([
      LEGS_COVER,
      HINGE_COVER,
    ]);
    expect(reported).toStrictEqual([]);
  });

  it("answers the weight unit of the User's Profile", async () => {
    const { services } = recordingServices({ weightUnit: "lbs" });
    const { app } = testApp({ services });

    const response = await put(app, JSON.stringify(body()));

    const result = await response.json();

    expect(result.data.weight_unit).toBe("lbs");
  });

  it("answers 404 not_found when the User has no such live Plan, unreported", async () => {
    const { services } = recordingServices({ found: false });
    const { app, reported } = testApp({ services });

    const response = await put(app, JSON.stringify(body()));

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toStrictEqual({
      error: { code: "not_found", message: "Plan not found" },
    });
    expect(reported).toStrictEqual([]);
  });

  it("answers 400 unknown_exercises naming each unknown slug once, writes nothing, unreported", async () => {
    // replaceRoutines isn't faked: calling it would fail the request with a 500
    const { app, reported } = testApp({ services: fakeServices({}) });
    const payload = body();
    payload.workouts[0].exercises[0].exercise_slug = "made-up-press";
    payload.workouts[1].exercises.push(
      {
        exercise_slug: "made-up-press",
        sets: [
          { reps_recommended: 5, rest_recommended: 60, weight_recommended: 0 },
        ],
      },
      {
        exercise_slug: "made-up-row",
        sets: [
          { reps_recommended: 5, rest_recommended: 60, weight_recommended: 0 },
        ],
      }
    );

    const response = await put(app, JSON.stringify(payload));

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

    const response = await put(app, JSON.stringify(body()));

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

  it("answers a reported 503 library_unavailable when the new Library can't load, writing nothing", async () => {
    const { app, exerciseLibrary, libraryIndex, reported } = testApp({
      exerciseLibraryLoads: "fail",
      exercises,
      services: fakeServices({}),
    });

    const response = await put(app, JSON.stringify(body()));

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

    const response = await put(app, JSON.stringify(payload));

    expect(response.status).toBe(200);
    expect(calls[0].routines[1].exercises[0].exercise_slug).toBe("bench-press");
    expect(calls[0].routines.map((routine) => routine.cover)).toStrictEqual([
      LEGS_COVER,
      CHEST_COVER,
    ]);
    expect(reported).toStrictEqual([]);
  });

  it("never shows fields beyond the contract", async () => {
    const { services } = recordingServices();
    const { app } = testApp({ services });

    const response = await put(app, JSON.stringify(body()));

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
    ["an empty body", {}],
    ["a bare list of Workouts", body().workouts],
    ["no Workouts", { workouts: [] }],
    // The route keeps its old field and gets no `routines` twin (ADR 0029)
    ["its Routines under `routines`", { routines: body().workouts }],
    [
      "a Workout without Exercises",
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
      "an empty Workout name",
      invalid((payload) => {
        payload.workouts[0].name = " ";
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
    [
      "a Workout id",
      invalid((payload) => {
        Object.assign(payload.workouts[0], {
          id: "a1d6c0b2-7e3f-4f0a-9c1d-3b5e7a9c1d20",
        });
      }),
    ],
    [
      "a Workout's cover (the server assigns it)",
      invalid((payload) => {
        Object.assign(payload.workouts[0], {
          cover: "0b6f2a54-3c1d-4e8f-9a7b-2d5c6e1f8a90",
        });
      }),
    ],
    ["Plan metadata", { ...body(), name: "Renamed" }],
  ])("answers 400 invalid_request for %s, unreported", async (_, payload) => {
    const { app, reported } = testApp({ services: fakeServices({}) });

    const response = await put(app, JSON.stringify(payload));

    expect(response.status).toBe(400);
    const result = await response.json();

    expect(result.error.code).toBe("invalid_request");
    expect(reported).toStrictEqual([]);
  });

  it("answers 400 invalid_request for a Plan id that isn't a uuid, unreported", async () => {
    const { app, reported } = testApp({ services: fakeServices({}) });

    const response = await put(app, JSON.stringify(body()), {
      id: "not-a-uuid",
    });

    expect(response.status).toBe(400);
    const result = await response.json();

    expect(result.error.code).toBe("invalid_request");
    expect(reported).toStrictEqual([]);
  });

  it("answers 415 for a body that isn't JSON, unreported", async () => {
    const { app, reported } = testApp({ services: fakeServices({}) });

    const response = await app.request(`/v1/plans/${planId}/workouts`, {
      body: "workouts=none",
      headers: {
        ...signedInAs("user_alice"),
        "content-type": "application/x-www-form-urlencoded",
      },
      method: "PUT",
    });

    expect(response.status).toBe(415);
    expect(reported).toStrictEqual([]);
  });

  it("answers 401 without a session token", async () => {
    const { app } = testApp({ services: fakeServices({}) });

    const response = await put(app, JSON.stringify(body()), { headers: {} });

    expect(response.status).toBe(401);
  });
});
