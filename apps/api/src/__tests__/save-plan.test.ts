import { memoryRateLimiter } from "@fitme/rate-limit";
import type { SavedPlanWithRoutines } from "@fitme/services/plans";
import { describe, expect, it } from "vitest";

import type { SavedPlanAnswer } from "../services.js";
import {
  fakeServices,
  libraryCover,
  libraryExercise,
  signedInAs,
  testApp,
} from "../test/harness.js";

const planId = "6f0c1d7e-3b1a-4d7e-9a43-2f6b0c1e5a10";
const KEPT_WORKOUT = "a1d6c0b2-7e3f-4f0a-9c1d-3b5e7a9c1d20";
const KEPT_EXERCISE = "c3f8e2d4-9a51-4b2c-9e3f-5d7a9c1e3f40";
const KEPT_SET = "d4a9f3e5-0b62-4c3d-8f4a-6e8b0d2f4a50";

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
 * A valid body: a kept Routine (with a kept Exercise and set) and a new one,
 * under `workouts`, their old name (ADR 0029): the old-name cases the
 * contract deletes.
 */
const body = () => ({
  experience_level: "intermediate",
  frequency: 3,
  goal: "muscle-gain",
  name: "Full body",
  place: "gym",
  workout_duration: 60,
  workouts: [
    {
      exercises: [
        {
          exercise_slug: "barbell-back-squat",
          id: KEPT_EXERCISE,
          sets: [
            {
              id: KEPT_SET,
              reps_recommended: 8,
              rest_recommended: 120,
              weight_recommended: 80.5,
            },
            {
              reps_recommended: 6,
              rest_recommended: 120,
              weight_recommended: 85,
            },
          ],
        },
      ],
      id: KEPT_WORKOUT,
      name: "Day A",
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
      name: "Day B",
    },
  ],
});

/** The same body with its Routines under `routines`. */
const routinesBody = () => {
  const { workouts, ...rest } = body();

  return { ...rest, routines: workouts };
};

/** The saved Plan's own columns. */
const savedColumns = {
  created_at: "2026-10-20T09:00:00+00:00",
  description: null,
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

/** The saved Plan's Routines. */
const savedRoutines = [
  {
    cover: LEGS_COVER,
    description: "",
    exercises: [
      {
        exercise_slug: "barbell-back-squat",
        id: KEPT_EXERCISE,
        order: 1,
        sets: [
          {
            id: KEPT_SET,
            order: 1,
            reps_recommended: 8,
            rest_recommended: 120,
            weight_recommended: 80.5,
          },
        ],
      },
    ],
    id: KEPT_WORKOUT,
    name: "Day A",
    order: 1,
  },
];

/**
 * The saved Plan, as the contract shows it, without its `weight_unit`: its
 * Routines under both names.
 */
const saved = {
  ...savedColumns,
  routines: savedRoutines,
  workouts: savedRoutines,
};

/** The saved Plan as the facade answers it: `routines` alone, with internal fields. */
const servicesSaved = {
  ...savedColumns,
  deleted_at: null,
  routines: savedRoutines.map((routine) => ({
    ...routine,
    exercises: routine.exercises.map((exercise) => ({
      ...exercise,
      request_key: null,
    })),
  })),
  user_id: "user_alice",
};

/**
 * Services whose `savePlan` records what it was asked, the Covers its
 * `coverNewRoutines` picks given `usedCoverIds`, and answers `result`.
 */
const recordingServices = ({
  result = { plan: servicesSaved, status: "saved" },
  usedCoverIds = [],
  weightUnit = "kg",
}: {
  result?: SavedPlanAnswer;
  usedCoverIds?: string[];
  weightUnit?: "kg" | "lbs";
} = {}) => {
  const calls: {
    covers: (string | null)[] | undefined;
    plan: SavedPlanWithRoutines;
    planId: string;
  }[] = [];

  const services = fakeServices({
    savePlan: (id, plan, { coverNewRoutines }) => {
      calls.push({
        covers: coverNewRoutines(
          plan.routines.filter((routine) => routine.id === undefined),
          usedCoverIds
        ),
        plan,
        planId: id,
      });

      return Promise.resolve({ value: result, weightUnit });
    },
  });

  return { calls, services };
};

/** `body()` with one change made by `edit`. */
const invalid = (edit: (payload: ReturnType<typeof body>) => void) => {
  const payload = body();
  edit(payload);

  return payload;
};

type TestPlanPayload = Partial<ReturnType<typeof body>> & {
  routines?: ReturnType<typeof body>["workouts"];
};

const put = (
  app: ReturnType<typeof testApp>["app"],
  payload: TestPlanPayload,
  {
    headers = signedInAs("user_alice"),
    id = planId,
  }: { headers?: Record<string, string>; id?: string } = {}
) =>
  app.request(`/v1/plans/${id}`, {
    body: JSON.stringify(payload),
    headers: { ...headers, "content-type": "application/json" },
    method: "PUT",
  });

describe("pUT /v1/plans/{id}", () => {
  it("saves the sent Plan with its ids and answers it in full with its weight unit", async () => {
    const { calls, services } = recordingServices();
    const { app, reported, servicesFor } = testApp({ exercises, services });

    const response = await put(app, body());

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toStrictEqual({
      data: { ...saved, weight_unit: "kg" },
    });
    expect(calls).toStrictEqual([
      { covers: [null], plan: routinesBody(), planId },
    ]);
    expect(servicesFor).toStrictEqual(["user_alice"]);
    expect(reported).toStrictEqual([]);
  });

  it("picks the new Routines' Covers among the ones the kept Routines don't hold", async () => {
    const { calls, services } = recordingServices({
      usedCoverIds: [HINGE_COVER],
    });

    const { app } = testApp({
      covers: [
        libraryCover(HINGE_COVER, ["hamstrings"]),
        libraryCover(LEGS_COVER, ["quadriceps"]),
      ],
      exercises,
      services,
    });

    const response = await put(app, body());

    // Day B trains hamstrings, but a kept Routine holds the hinge Cover
    expect(response.status).toBe(200);
    expect(calls[0].covers).toStrictEqual([LEGS_COVER]);
  });

  it("answers the weight unit of the User's Profile", async () => {
    const { services } = recordingServices({ weightUnit: "lbs" });
    const { app } = testApp({ exercises, services });

    const response = await put(app, body());

    const responseBody = await response.json();
    expect(responseBody.data.weight_unit).toBe("lbs");
  });

  it("answers 404 not_found when the User has no such live Plan, unreported", async () => {
    const { services } = recordingServices({
      result: { status: "not_found" },
    });

    const { app, reported } = testApp({ exercises, services });

    const response = await put(app, body());

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toStrictEqual({
      error: { code: "not_found", message: "Plan not found" },
    });
    expect(reported).toStrictEqual([]);
  });

  it("answers 400 invalid_request naming the ids that aren't the Plan's or sit under another parent, unreported", async () => {
    const { services } = recordingServices({
      result: { ids: [KEPT_EXERCISE, KEPT_SET], status: "invalid_ids" },
    });

    const { app, reported } = testApp({ exercises, services });

    const response = await put(app, body());

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toStrictEqual({
      error: {
        code: "invalid_request",
        message: `Not this Plan's, or not under the parent sent: ${KEPT_EXERCISE}, ${KEPT_SET}`,
      },
    });
    expect(reported).toStrictEqual([]);
  });

  it("answers 400 unknown_exercises naming each unknown slug once, writes nothing, unreported", async () => {
    // savePlan isn't faked: calling it would fail the request with a 500
    const { app, reported } = testApp({
      exercises,
      services: fakeServices({}),
    });

    const payload = body();
    payload.workouts[0].exercises[0].exercise_slug = "made-up-press";
    payload.workouts[1].exercises[0].exercise_slug = "made-up-press";

    const response = await put(app, payload);

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toStrictEqual({
      error: {
        code: "unknown_exercises",
        message: "Unknown exercise_slug(s): made-up-press",
      },
    });
    expect(reported).toStrictEqual([]);
  });

  it("answers a reported 503 library_unavailable when the Legacy Library's index, which holds the Covers, can't load, writing nothing", async () => {
    const { app, libraryIndex, reported } = testApp({
      indexLoads: "fail",
      exercises,
      services: fakeServices({}),
    });

    const response = await put(app, body());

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

    const response = await put(app, body());

    expect(response.status).toBe(503);
    const answer = await response.json();
    expect(answer.error.code).toBe("library_unavailable");
    expect(libraryIndex.state.loads).toBe(0);
    expect(reported).toStrictEqual([exerciseLibrary.state.outage]);
  });

  it("saves an old slug the new Library's map still resolves as sent, a new Routine's Cover picked from the replacement's muscle groups", async () => {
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
    // Day B is new; bench-press is barbell-bench-press's old slug, a chest Exercise
    payload.workouts[1].exercises[0].exercise_slug = "bench-press";

    const response = await put(app, payload);

    expect(response.status).toBe(200);
    expect(calls[0].plan.routines[1].exercises[0].exercise_slug).toBe(
      "bench-press"
    );
    expect(calls[0].covers).toStrictEqual([CHEST_COVER]);
    expect(reported).toStrictEqual([]);
  });

  it("never shows fields beyond the contract", async () => {
    const { services } = recordingServices();
    const { app } = testApp({ exercises, services });

    const response = await put(app, body());

    expect(JSON.stringify(await response.json())).not.toMatch(
      LEGACY_OR_INTERNAL_FIELD
    );
  });

  it.each([
    ["an empty body", {}],
    [
      "no name",
      invalid((payload) => {
        Reflect.deleteProperty(payload, "name");
      }),
    ],
    [
      // The four optional details may be left out (ADR 0017); the name can't.
      "no name",
      invalid((payload) => {
        Reflect.deleteProperty(payload, "name");
      }),
    ],
    [
      "a frequency out of bounds",
      invalid((payload) => {
        payload.frequency = 8;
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
      "an empty Routine name",
      invalid((payload) => {
        payload.workouts[0].name = " ";
      }),
    ],
    [
      "reps out of bounds",
      invalid((payload) => {
        payload.workouts[0].exercises[0].sets[0].reps_recommended = 0;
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
      "an id that isn't a uuid",
      invalid((payload) => {
        payload.workouts[0].id = "day-a";
      }),
    ],
    [
      "a Routine's cover (the server assigns it)",
      invalid((payload) => {
        Object.assign(payload.workouts[0], { cover: LEGS_COVER });
      }),
    ],
    [
      "a set's order (the array gives it)",
      invalid((payload) => {
        Object.assign(payload.workouts[0].exercises[0].sets[0], { order: 2 });
      }),
    ],
    [
      "activate",
      invalid((payload) => {
        Object.assign(payload, { activate: true });
      }),
    ],
  ])("answers 400 invalid_request for %s, unreported", async (_, payload) => {
    const { app, reported } = testApp({
      exercises,
      services: fakeServices({}),
    });

    const response = await put(app, payload);

    expect(response.status).toBe(400);
    const responseBody = await response.json();
    expect(responseBody.error.code).toBe("invalid_request");
    expect(reported).toStrictEqual([]);
  });

  it("answers 400 invalid_request for a Plan id that isn't a uuid, unreported", async () => {
    const { app, reported } = testApp({ services: fakeServices({}) });

    const response = await put(app, body(), { id: "not-a-uuid" });

    expect(response.status).toBe(400);
    const responseBody = await response.json();
    expect(responseBody.error.code).toBe("invalid_request");
    expect(reported).toStrictEqual([]);
  });

  it("saves from a body under `routines` exactly what the same body under `workouts` saves", async () => {
    const { calls, services } = recordingServices({
      usedCoverIds: [HINGE_COVER],
    });

    const { app, reported } = testApp({
      covers: [
        libraryCover(HINGE_COVER, ["hamstrings"]),
        libraryCover(LEGS_COVER, ["quadriceps"]),
      ],
      exercises,
      services,
    });

    const underRoutines = await put(app, routinesBody());
    const underWorkouts = await put(app, body());

    const answer = await underRoutines.json();
    expect({ answer, status: underRoutines.status }).toStrictEqual({
      answer: { data: { ...saved, weight_unit: "kg" } },
      status: 200,
    });
    await expect(underWorkouts.json()).resolves.toStrictEqual(answer);
    expect(calls).toStrictEqual([
      { covers: [LEGS_COVER], plan: routinesBody(), planId },
      { covers: [LEGS_COVER], plan: routinesBody(), planId },
    ]);
    expect(reported).toStrictEqual([]);
  });

  it("checks a body under `routines` as it checks one under `workouts`", async () => {
    // savePlan isn't faked: calling it would fail the request with a 500
    const { app, reported } = testApp({
      exercises,
      services: fakeServices({}),
    });

    const empty = await put(app, { ...routinesBody(), routines: [] });
    const unknownSlug = routinesBody();
    unknownSlug.routines[1].exercises[0].exercise_slug = "made-up-press";
    const unknown = await put(app, unknownSlug);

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
      // savePlan isn't faked: calling it would fail the request with a 500
      const { app, reported } = testApp({
        exercises,
        services: fakeServices({}),
      });

      const response = await put(app, payload);

      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toStrictEqual({
        error: { code: "invalid_request", message },
      });
      expect(reported).toStrictEqual([]);
    }
  );

  it("answers 415 for a body that isn't JSON, unreported", async () => {
    const { app, reported } = testApp({ services: fakeServices({}) });

    const response = await app.request(`/v1/plans/${planId}`, {
      body: "name=Full body",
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

    const response = await put(app, body(), { headers: {} });

    expect(response.status).toBe(401);
  });

  it("answers 429 rate_limited with Retry-After once the User is over the limit, saving nothing", async () => {
    const { calls, services } = recordingServices();

    const { app } = testApp({
      exercises,
      rateLimiter: memoryRateLimiter({ limit: 1, windowMs: 60_000 }),
      services,
    });

    const first = await put(app, body());
    const second = await put(app, body());

    expect(first.status).toBe(200);
    expect(second.status).toBe(429);
    expect(second.headers.get("Retry-After")).toBeTruthy();
    const responseBody = await second.json();
    expect(responseBody.error.code).toBe("rate_limited");
    expect(calls).toHaveLength(1);
  });
});
