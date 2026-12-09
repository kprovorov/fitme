import { ApiError } from "@fitme/api-client";
/**
 * The fake Public API's Plan writes, through the real client, as the Plan
 * builder's saves will reach them: `PUT /v1/plans/{id}` with the services'
 * semantics (ADR 0016) over its in-memory rows, and `POST /v1/plans` taking
 * the four optional details (ADR 0017). Both speak only the Routine name
 * (ADR 0029): a Plan is answered with `routines` and no `workouts`, and a body
 * sending `workouts` is refused, so a screen still on the old name fails.
 */
import { beforeEach, describe, expect, it } from "@jest/globals";

import { publicApi } from "~/lib/public-api";
import { fakeExercise, serveExercises } from "~/test-utils/fake-exercises";
import { backend, fakePublicApi } from "~/test-utils/fake-public-api";

const COVER = "5b1e7c2a-8d4f-4a6b-9c3e-1f2a3b4c5d6e";

const set = (weight: number) => ({
  reps_recommended: 8,
  rest_recommended: 90,
  weight_recommended: weight,
});

const details = {
  experience_level: "beginner",
  frequency: 4,
  goal: "muscle-gain",
  name: "Edited",
  place: "home",
  workout_duration: 45,
} as const;

beforeEach(() => {
  serveExercises([fakeExercise("squat"), fakeExercise("bench-press")]);
  backend.seedPlan({
    id: "plan-1",
    is_active: true,
    name: "Full body",
    routines: [
      {
        cover: COVER,
        exercises: [
          { sets: [set(60), set(65)], slug: "squat" },
          { sets: 1, slug: "bench-press" },
        ],
        id: "routine-a",
        name: "Day A",
      },
      {
        exercises: [{ sets: 1, slug: "squat" }],
        id: "routine-b",
        name: "Day B",
      },
    ],
  });
});

const save = (body: unknown, id = "plan-1") =>
  publicApi().PUT("/v1/plans/{id}", {
    body: body as never,
    params: { path: { id } },
  });

describe("the fake's PUT /v1/plans/{id}", () => {
  it("keeps the rows sent with their ids, creates the rest, drops the ones left out, and answers the Plan in full", async () => {
    const { data: answer } = await save({
      ...details,
      routines: [
        {
          exercises: [
            {
              exercise_slug: "squat",
              id: "routine-a-e1",
              sets: [{ ...set(70), id: "routine-a-e1-s2" }, set(75)],
            },
          ],
          id: "routine-a",
          name: "Legs",
        },
        {
          exercises: [{ exercise_slug: "bench-press", sets: [set(40)] }],
          name: "Day C",
        },
      ],
    });

    const data = answer?.data;

    if (!data) {
      throw new Error("The save answered no Plan");
    }

    expect(data).toMatchObject({
      ...details,
      description: null,
      id: "plan-1",
      is_active: true,
    });
    const [legs, dayC] = data.routines;
    expect(legs).toMatchObject({ cover: COVER, id: "routine-a", name: "Legs" });
    expect(legs.exercises).toHaveLength(1);
    expect(
      legs.exercises[0].sets.map((s) => [s.id, s.weight_recommended])
    ).toEqual([
      ["routine-a-e1-s2", 70],
      [expect.any(String), 75],
    ]);
    expect(dayC).toMatchObject({ cover: null, name: "Day C", order: 2 });
    expect(data.routines.map((w) => w.id)).not.toContain("routine-b");

    const read = await publicApi().GET("/v1/plans/{id}", {
      params: { path: { id: "plan-1" } },
    });

    expect(read.data).toEqual(answer);
    expect(fakePublicApi.count("PUT /v1/plans/{id}")).toBe(1);
  });

  it.each([
    ["an id under another parent", "routine-b-e1"],
    ["an id that isn't the Plan's", "routine-z-e1"],
  ])("answers 400 invalid_request for %s, changing nothing", async (_, id) => {
    const before = backend.nestedPlan(backend.plans[0]);

    const failure = await save({
      ...details,
      routines: [
        {
          exercises: [{ exercise_slug: "squat", id, sets: [set(60)] }],
          id: "routine-a",
          name: "Day A",
        },
      ],
    }).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(ApiError);
    expect((failure as ApiError).status).toBe(400);
    expect((failure as ApiError).code).toBe("invalid_request");
    expect(backend.nestedPlan(backend.plans[0])).toEqual(before);
  });

  // ADR 0017: the four details are optional, and the save clears the ones it
  // isn't sent, as the whole-Plan save does.
  it("saves a Plan whose four details are left out, answering each as null", async () => {
    const { data: answer } = await save({
      frequency: 4,
      name: "Only a name",
      routines: [
        {
          exercises: [
            { exercise_slug: "squat", id: "routine-a-e1", sets: [set(60)] },
          ],
          id: "routine-a",
          name: "Day A",
        },
      ],
    });

    expect(answer?.data).toMatchObject({
      experience_level: null,
      frequency: 4,
      goal: null,
      name: "Only a name",
      place: null,
      workout_duration: null,
    });

    // The rows really hold them unset: a later read answers the same.
    const read = await publicApi().GET("/v1/plans/{id}", {
      params: { path: { id: "plan-1" } },
    });

    expect(read.data).toEqual(answer);
  });

  it("answers 400 unknown_exercises and 404 not_found as the API does", async () => {
    const unknown = await save({
      ...details,
      routines: [
        {
          exercises: [{ exercise_slug: "made-up", sets: [set(1)] }],
          name: "X",
        },
      ],
    }).catch((error: unknown) => error);

    const missing = await save(
      {
        ...details,
        routines: [
          {
            exercises: [{ exercise_slug: "squat", sets: [set(1)] }],
            name: "X",
          },
        ],
      },
      "plan-404"
    ).catch((error: unknown) => error);

    expect((unknown as ApiError).code).toBe("unknown_exercises");
    expect((missing as ApiError).status).toBe(404);
  });
});

describe("the fake's POST /v1/plans", () => {
  // ADR 0017: a Plan built by hand carries only a name and a frequency.
  it("creates a Plan without the four details, answering each as null", async () => {
    const { data: answer } = await publicApi().POST("/v1/plans", {
      body: {
        description: "",
        frequency: 2,
        name: "Built by hand",
        routines: [
          {
            description: "",
            exercises: [{ exercise_slug: "squat", sets: [set(60)] }],
            name: "Routine A",
          },
        ],
      } as never,
    });

    const created = answer?.data;

    if (!created) {
      throw new Error("The create answered no Plan");
    }

    expect(created).toMatchObject({
      experience_level: null,
      frequency: 2,
      goal: null,
      is_active: true,
      name: "Built by hand",
      place: null,
      workout_duration: null,
    });

    const read = await publicApi().GET("/v1/plans/{id}", {
      params: { path: { id: created.id } },
    });

    expect(read.data?.data).toEqual(created);
  });

  it("still stores the four details a create does send", async () => {
    const { data: answer } = await publicApi().POST("/v1/plans", {
      body: {
        ...details,
        description: "",
        routines: [
          {
            description: "",
            exercises: [{ exercise_slug: "squat", sets: [set(60)] }],
            name: "Routine A",
          },
        ],
      } as never,
    });

    expect(answer?.data).toMatchObject({
      experience_level: "beginner",
      goal: "muscle-gain",
      place: "home",
      workout_duration: 45,
    });
  });
});

// ADR 0029: the app reads and sends `routines` only, so the fake answers no
// `workouts` and refuses a body sending them, as the API has since the old
// name was dropped.
describe("the fake's Plans under the Routine name", () => {
  it("answers every Plan read with routines and no workouts", async () => {
    const list = await publicApi().GET("/v1/plans");
    const active = await publicApi().GET("/v1/plans/active");

    const plan = await publicApi().GET("/v1/plans/{id}", {
      params: { path: { id: "plan-1" } },
    });

    for (const answered of [
      list.data?.data[0],
      active.data?.data,
      plan.data?.data,
    ]) {
      expect(answered).toHaveProperty("routines");
      expect(answered).not.toHaveProperty("workouts");
    }

    expect(list.data?.data[0].routines.map(({ id }) => id)).toEqual([
      "routine-a",
      "routine-b",
    ]);
  });

  it.each([
    [
      "POST /v1/plans",
      () =>
        publicApi().POST("/v1/plans", {
          body: {
            description: "",
            frequency: 2,
            name: "Old name",
            workouts: [
              {
                description: "",
                exercises: [{ exercise_slug: "squat", sets: [set(60)] }],
                name: "Day A",
              },
            ],
          } as never,
        }),
    ],
    [
      "PUT /v1/plans/{id}",
      () =>
        save({
          ...details,
          workouts: [
            {
              exercises: [{ exercise_slug: "squat", sets: [set(60)] }],
              name: "Day A",
            },
          ],
        }),
    ],
  ])(
    "refuses %s sent under workouts, writing nothing",
    async (_route, send) => {
      const before = backend.plans.map((plan) => backend.nestedPlan(plan));

      const failure = await send().catch((error: unknown) => error);

      expect((failure as ApiError).status).toBe(400);
      expect((failure as ApiError).code).toBe("invalid_request");
      expect(backend.plans.map((plan) => backend.nestedPlan(plan))).toEqual(
        before
      );
    }
  );
});
