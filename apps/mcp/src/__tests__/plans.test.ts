import type { Cover } from "@fitme/library-sdk";
import type { NewPlanWithRoutines } from "@fitme/services/plans";
import { describe, expect, it, vi } from "vitest";

import type { UserServices } from "../services.js";
import {
  BENCH,
  call,
  connectWithServices,
  exerciseNote,
  ignoreReports,
  INDEX_OUTAGE,
  LIBRARY_OUTAGE,
  noted,
  PLAN_ID,
  recordingReporter,
  servicesPlan,
  SQUAT,
  testIndex,
  testLibrary,
} from "./harness.js";

/** An Exercise uuid, as tools took Exercises before slugs. */
const BENCH_ID = "55555555-5555-4555-8555-555555555555";

const UNAVAILABLE = "Library unavailable, try again.";

/** A Library whose bundle can't load, reporting it through `reportError`. */
const downLibrary = (reportError = ignoreReports) =>
  testLibrary({ loads: "fail", reportError });

const metadata = {
  description: "Upper/lower split",
  experience_level: "intermediate",
  frequency: 3,
  goal: "muscle-gain",
  name: "My plan",
  note: "Keep it",
  place: "gym",
  workout_duration: 60,
};

const routinesInput = [
  {
    description: "Chest and legs",
    exercises: [
      {
        exercise_slug: BENCH.slug,
        sets: [
          { reps_recommended: 8, rest_recommended: 90, weight_recommended: 60 },
        ],
      },
      {
        exercise_slug: SQUAT.slug,
        sets: [
          {
            reps_recommended: 5,
            rest_recommended: 120,
            weight_recommended: 100,
          },
        ],
      },
    ],
    name: "Day A",
  },
];

/** The Routines as the tools pass them on: with no Covers, each `cover: null`. */
const uncovered = <W extends object>(routines: W[]) =>
  routines.map((routine) => ({ ...routine, cover: null }));

const planSummary = {
  ...metadata,
  created_at: "2026-10-01T10:00:00+00:00",
  id: PLAN_ID,
  is_active: true,
  updated_at: "2026-10-02T10:00:00+00:00",
  routines: [
    { cover: null, exercise_count: 2, id: "w1", name: "Day A", order: 1 },
    { cover: null, exercise_count: 0, id: "w2", name: "Day B", order: 2 },
  ],
};

const planSet = {
  id: "set-1",
  order: 1,
  reps_recommended: 8,
  rest_recommended: 90,
  weight_recommended: 60,
};

/** A Plan in full, each Exercise by its slug only. */
const routinePlanWith = (slug: string) => ({
  ...planSummary,
  routines: [
    {
      cover: null,
      description: "Chest",
      exercises: [
        {
          exercise_slug: slug,
          id: "we1",
          order: 1,
          sets: [planSet],
        },
      ],
      id: "w1",
      name: "Day A",
      order: 1,
    },
  ],
});

/**
 * The Plan as the tools return it: the Exercise by slug, named by the
 * library, with the User's Exercise note (none unless given).
 */
const toolPlanWith = (exercise: {
  exercise_note?: string | null;
  exercise_slug: string;
  muscle_groups: string[];
  name: string;
}) => ({
  ...planSummary,
  routines: [
    {
      cover: null,
      description: "Chest",
      exercises: [
        {
          exercise_note: null,
          ...exercise,
          id: "we1",
          order: 1,
          sets: [planSet],
        },
      ],
      id: "w1",
      name: "Day A",
      order: 1,
    },
  ],
});

/**
 * A Plan as the services answer it: its Routines under the old `workouts`,
 * with their `routines` twin (ADR 0029).
 */
const servicePlanWith = (slug: string) => servicesPlan(routinePlanWith(slug));

const servicePlan = servicePlanWith(BENCH.slug);

/**
 * The four details a Plan built by hand leaves unset (ADR 0017): the services
 * answer each as `null`, and the tools pass them through.
 */
const UNSET_DETAILS = {
  experience_level: null,
  goal: null,
  place: null,
  workout_duration: null,
} as const;

const toolPlan = toolPlanWith({
  exercise_slug: BENCH.slug,
  muscle_groups: BENCH.muscle_groups,
  name: BENCH.locales.en.name,
});

const unknownToolPlan = toolPlanWith({
  exercise_slug: "cable-fly-legacy",
  muscle_groups: [],
  name: "Cable fly legacy",
});

/** A database failure as Drizzle reports it: the SQL, with pg's error as cause. */
const failedQuery = (message: string) =>
  new Error('Failed query: select "id" from "plans"\nparams: user_1', {
    cause: Object.assign(new Error(message), { code: "57014" }),
  });

const cover = (id: string, muscleGroups: Cover["muscle_groups"]): Cover => ({
  id,
  image_url: `https://media.test/covers/${id}.jpg`,
  muscle_groups: muscleGroups,
});

/** A Library index over BENCH and SQUAT with `covers`. */
const indexWith = (covers: Cover[]) => testIndex({ covers });

describe("list_plans", () => {
  it("returns the User's plans from the service", async () => {
    const client = await connectWithServices({
      listPlans: () => Promise.resolve([servicesPlan(planSummary)]),
    });

    const result = await call(client, "list_plans");

    expect(result.isError).toBeFalsy();
    expect(JSON.parse(result.text)).toStrictEqual([planSummary]);
  });

  it("returns an empty list for a User without plans", async () => {
    const client = await connectWithServices({
      listPlans: () => Promise.resolve([]),
    });

    const result = await call(client, "list_plans");

    expect(JSON.parse(result.text)).toStrictEqual([]);
  });

  it("passes a Plan's unset details through as null", async () => {
    const unset = { ...planSummary, ...UNSET_DETAILS };

    const client = await connectWithServices({
      listPlans: () => Promise.resolve([servicesPlan(unset)]),
    });

    const result = await call(client, "list_plans");

    expect(result.isError).toBeFalsy();
    expect(JSON.parse(result.text)).toStrictEqual([unset]);
  });

  it("reports a database failure as a tool error without the SQL", async () => {
    const client = await connectWithServices({
      listPlans: () => Promise.reject(failedQuery("canceling statement")),
    });

    const result = await call(client, "list_plans");

    expect(result.isError).toBeTruthy();
    expect(result.text).toBe("canceling statement");
  });
});

describe("get_plan", () => {
  it("returns the plan in full, each Exercise by slug with its library name", async () => {
    const getPlan = vi.fn<UserServices["getPlan"]>(() =>
      Promise.resolve(noted(servicePlan))
    );

    const client = await connectWithServices({ getPlan });

    const result = await call(client, "get_plan", { planId: PLAN_ID });

    expect(result.isError).toBeFalsy();
    expect(result.json).toStrictEqual(toolPlan);
    expect(getPlan).toHaveBeenCalledWith(PLAN_ID);
  });

  it("names an Exercise the library doesn't know from its slug", async () => {
    const client = await connectWithServices({
      getPlan: () =>
        Promise.resolve(noted(servicePlanWith("cable-fly-legacy"))),
    });

    const result = await call(client, "get_plan", { planId: PLAN_ID });

    expect(result.isError).toBeFalsy();
    expect(result.json).toStrictEqual(unknownToolPlan);
  });

  it("names an old slug after the Exercise replacing it, keeping the stored slug", async () => {
    const client = await connectWithServices(
      {
        getPlan: () =>
          Promise.resolve(noted(servicePlanWith("flat-bench-press"))),
      },
      ignoreReports,
      testLibrary({ replacedSlugs: { "flat-bench-press": BENCH.slug } })
    );

    const result = await call(client, "get_plan", { planId: PLAN_ID });

    expect(result.isError).toBeFalsy();
    expect(result.json).toStrictEqual(
      toolPlanWith({
        exercise_slug: "flat-bench-press",
        muscle_groups: BENCH.muscle_groups,
        name: BENCH.locales.en.name,
      })
    );
  });

  it("still answers, with slug-derived names, when the library fails, and reports it", async () => {
    const { reportError, reported } = recordingReporter();

    const client = await connectWithServices(
      { getPlan: () => Promise.resolve(noted(servicePlan)) },
      reportError,
      downLibrary(reportError)
    );

    const result = await call(client, "get_plan", { planId: PLAN_ID });

    expect(result.isError).toBeFalsy();
    expect(result.json).toStrictEqual(
      toolPlanWith({
        exercise_slug: BENCH.slug,
        muscle_groups: [],
        name: "Bench press",
      })
    );
    expect(reported).toStrictEqual([LIBRARY_OUTAGE]);
  });

  it("passes a Plan's unset details through as null", async () => {
    const client = await connectWithServices({
      getPlan: () =>
        Promise.resolve(
          noted(
            servicesPlan({ ...routinePlanWith(BENCH.slug), ...UNSET_DETAILS })
          )
        ),
    });

    const result = await call(client, "get_plan", { planId: PLAN_ID });

    expect(result.isError).toBeFalsy();
    expect(result.json).toStrictEqual({ ...toolPlan, ...UNSET_DETAILS });
  });

  it("shows the User's Exercise note beside each Exercise, read with the Plan", async () => {
    const getPlan = vi.fn<UserServices["getPlan"]>(() =>
      Promise.resolve(
        noted(servicePlan, [
          exerciseNote(SQUAT.slug, "Heels on plates"),
          exerciseNote(BENCH.slug, "Seat on hole 4"),
        ])
      )
    );

    const client = await connectWithServices({ getPlan });

    const result = await call(client, "get_plan", { planId: PLAN_ID });

    expect(result.json).toStrictEqual(
      toolPlanWith({
        exercise_note: "Seat on hole 4",
        exercise_slug: BENCH.slug,
        muscle_groups: BENCH.muscle_groups,
        name: BENCH.locales.en.name,
      })
    );
    expect(getPlan).toHaveBeenCalledOnce();
  });

  it("shows an old slug with the note of the Exercise replacing it", async () => {
    const client = await connectWithServices(
      {
        getPlan: () =>
          Promise.resolve(
            noted(servicePlanWith("flat-bench-press"), [
              exerciseNote(BENCH.slug, "Seat on hole 4"),
            ])
          ),
      },
      ignoreReports,
      testLibrary({ replacedSlugs: { "flat-bench-press": BENCH.slug } })
    );

    const result = await call(client, "get_plan", { planId: PLAN_ID });

    expect(result.json).toMatchObject({
      routines: [
        {
          exercises: [
            {
              exercise_note: "Seat on hole 4",
              exercise_slug: "flat-bench-press",
            },
          ],
        },
      ],
    });
  });

  it("still shows the note under the stored slug when the Library can't load", async () => {
    const { reportError } = recordingReporter();

    const client = await connectWithServices(
      {
        getPlan: () =>
          Promise.resolve(
            noted(servicePlan, [exerciseNote(BENCH.slug, "Seat on hole 4")])
          ),
      },
      reportError,
      downLibrary(reportError)
    );

    const result = await call(client, "get_plan", { planId: PLAN_ID });

    expect(result.isError).toBeFalsy();
    expect(result.json).toStrictEqual(
      toolPlanWith({
        exercise_note: "Seat on hole 4",
        exercise_slug: BENCH.slug,
        muscle_groups: [],
        name: "Bench press",
      })
    );
  });

  it("does not return soft-deleted or foreign plans", async () => {
    const client = await connectWithServices({
      getPlan: () => Promise.resolve(noted(null)),
    });

    const result = await call(client, "get_plan", { planId: PLAN_ID });
    expect(result.isError).toBeTruthy();
    expect(result.text).toBe(
      `Plan ${PLAN_ID} not found (it may have been deleted or belong to another user).`
    );
  });

  it("rejects a plan id that isn't a uuid", async () => {
    const getPlan = vi.fn<UserServices["getPlan"]>(() =>
      Promise.resolve(noted(servicePlan))
    );

    const client = await connectWithServices({ getPlan });

    const result = await call(client, "get_plan", { planId: "plan-1" });

    expect(result.isError).toBeTruthy();
    expect(getPlan).not.toHaveBeenCalled();
  });
});

describe("create_plan", () => {
  const plan = {
    description: "Two-day plan",
    experience_level: "beginner",
    frequency: 2,
    goal: "general-health-fitness",
    name: "Starter",
    place: "gym",
    workout_duration: 45,
    routines: routinesInput,
  };

  it("creates the plan with exercise_slug through the service and returns it named", async () => {
    const createPlan = vi.fn<UserServices["createPlan"]>(() =>
      Promise.resolve(noted(servicePlan))
    );

    const client = await connectWithServices({ createPlan });

    const result = await call(client, "create_plan", plan);

    expect(result.isError).toBeFalsy();
    expect(result.json).toStrictEqual(toolPlan);
    expect(createPlan).toHaveBeenCalledWith({
      ...plan,
      routines: uncovered(routinesInput),
    });
  });

  it("takes no Exercise note: one sent in never reaches the service", async () => {
    const createPlan = vi.fn<UserServices["createPlan"]>(() =>
      Promise.resolve(
        noted(servicePlan, [exerciseNote(BENCH.slug, "Seat on hole 4")])
      )
    );

    const client = await connectWithServices({ createPlan });
    const [routine] = routinesInput;

    const result = await call(client, "create_plan", {
      ...plan,
      routines: [
        {
          ...routine,
          exercises: routine.exercises.map((exercise) => ({
            ...exercise,
            exercise_note: "Written by the client",
            note: "Also written by the client",
          })),
        },
      ],
    });

    expect(result.isError).toBeFalsy();
    expect(createPlan).toHaveBeenCalledWith({
      ...plan,
      routines: uncovered(routinesInput),
    });
    // the answer shows the note the User has, never the one sent
    expect(result.json).toStrictEqual(
      toolPlanWith({
        exercise_note: "Seat on hole 4",
        exercise_slug: BENCH.slug,
        muscle_groups: BENCH.muscle_groups,
        name: BENCH.locales.en.name,
      })
    );
  });

  it("rejects unknown Exercise slugs, naming them, before calling the service", async () => {
    const createPlan = vi.fn<UserServices["createPlan"]>(() =>
      Promise.resolve(noted(servicePlan))
    );

    const { reportError, reported } = recordingReporter();
    const client = await connectWithServices({ createPlan }, reportError);
    const [routine] = routinesInput;

    const result = await call(client, "create_plan", {
      ...plan,
      routines: [
        {
          ...routine,
          exercises: [
            ...routine.exercises,
            { ...routine.exercises[0], exercise_slug: "nope-press" },
            { ...routine.exercises[0], exercise_slug: "nope-curl" },
          ],
        },
      ],
    });

    expect(result.isError).toBeTruthy();
    expect(result.text).toBe(
      "Unknown exercise_slug(s): nope-press, nope-curl. Use list_exercises to look up valid Exercise slugs."
    );
    expect(createPlan).not.toHaveBeenCalled();
    expect(reported).toStrictEqual([]);
  });

  it("accepts an old slug the Library maps to its replacement, storing it as sent", async () => {
    const createPlan = vi.fn<UserServices["createPlan"]>(() =>
      Promise.resolve(noted(servicePlanWith("flat-bench-press")))
    );

    const client = await connectWithServices(
      { createPlan },
      ignoreReports,
      testLibrary({ replacedSlugs: { "flat-bench-press": BENCH.slug } }),
      testIndex({ exercises: [] })
    );

    const [routine] = routinesInput;

    const oldBench = {
      ...routine.exercises[0],
      exercise_slug: "flat-bench-press",
    };

    const result = await call(client, "create_plan", {
      ...plan,
      routines: [{ ...routine, exercises: [oldBench] }],
    });

    expect(result.isError).toBeFalsy();
    expect(createPlan).toHaveBeenCalledWith({
      ...plan,
      routines: uncovered([{ ...routine, exercises: [oldBench] }]),
    });
    expect(result.json).toStrictEqual(
      toolPlanWith({
        exercise_slug: "flat-bench-press",
        muscle_groups: BENCH.muscle_groups,
        name: BENCH.locales.en.name,
      })
    );
  });

  it("accepts a slug only the new Library knows", async () => {
    const createPlan = vi.fn<UserServices["createPlan"]>(() =>
      Promise.resolve(noted(servicePlan))
    );

    const client = await connectWithServices(
      { createPlan },
      ignoreReports,
      testLibrary(),
      testIndex({ exercises: [] })
    );

    const result = await call(client, "create_plan", plan);

    expect(result.isError).toBeFalsy();
    expect(createPlan).toHaveBeenCalledWith({
      ...plan,
      routines: uncovered(routinesInput),
    });
  });

  it("fails when the Library can't load, reports it and writes nothing", async () => {
    const createPlan = vi.fn<UserServices["createPlan"]>(() =>
      Promise.resolve(noted(servicePlan))
    );

    const { reportError, reported } = recordingReporter();

    const client = await connectWithServices(
      { createPlan },
      reportError,
      downLibrary(reportError)
    );

    const result = await call(client, "create_plan", plan);

    expect(result.isError).toBeTruthy();
    expect(result.text).toBe(UNAVAILABLE);
    expect(createPlan).not.toHaveBeenCalled();
    expect(reported).toStrictEqual([LIBRARY_OUTAGE]);
  });

  it("fails when the Library index can't load, reports it and writes nothing", async () => {
    const createPlan = vi.fn<UserServices["createPlan"]>(() =>
      Promise.resolve(noted(servicePlan))
    );

    const { reportError, reported } = recordingReporter();

    const client = await connectWithServices(
      { createPlan },
      reportError,
      testLibrary(),
      testIndex({ loads: "fail", reportError })
    );

    const result = await call(client, "create_plan", plan);

    expect(result.isError).toBeTruthy();
    expect(result.text).toBe(UNAVAILABLE);
    expect(createPlan).not.toHaveBeenCalled();
    expect(reported).toStrictEqual([INDEX_OUTAGE]);
  });

  it("rejects an exercise_id instead of an exercise_slug", async () => {
    const createPlan = vi.fn<UserServices["createPlan"]>(() =>
      Promise.resolve(noted(servicePlan))
    );

    const client = await connectWithServices({ createPlan });
    const [routine] = routinesInput;

    const result = await call(client, "create_plan", {
      ...plan,
      routines: [
        {
          ...routine,
          exercises: [{ exercise_id: BENCH_ID, sets: [planSet] }],
        },
      ],
    });

    expect(result.isError).toBeTruthy();
    expect(createPlan).not.toHaveBeenCalled();
  });

  it("rejects a plan without routines before calling the service", async () => {
    const createPlan = vi.fn<UserServices["createPlan"]>(() =>
      Promise.resolve(noted(servicePlan))
    );

    const client = await connectWithServices({ createPlan });

    const result = await call(client, "create_plan", { ...plan, routines: [] });

    expect(result.isError).toBeTruthy();
    expect(createPlan).not.toHaveBeenCalled();
  });

  it("refuses the old `workouts` as invalid input, alone or beside `routines` (ADR 0029)", async () => {
    const createPlan = vi.fn<UserServices["createPlan"]>(() =>
      Promise.resolve(noted(servicePlan))
    );

    const client = await connectWithServices({ createPlan });
    const { routines, ...metadataOnly } = plan;

    const old = await call(client, "create_plan", {
      ...metadataOnly,
      workouts: routines,
    });

    const both = await call(client, "create_plan", {
      ...plan,
      workouts: routines,
    });

    expect(old.isError).toBeTruthy();
    expect(both.isError).toBeTruthy();
    expect(both.text).toContain("workouts");
    expect(createPlan).not.toHaveBeenCalled();
  });

  // The four are optional in the Public API (ADR 0017), never here: Arnold's
  // Plans always carry every detail.
  it.each(["experience_level", "goal", "place", "workout_duration"])(
    "still rejects a plan without %s before calling the service",
    async (detail) => {
      const createPlan = vi.fn<UserServices["createPlan"]>(() =>
        Promise.resolve(noted(servicePlan))
      );

      const client = await connectWithServices({ createPlan });
      const without: Partial<typeof plan> = { ...plan };

      Reflect.deleteProperty(without, detail);

      const result = await call(client, "create_plan", without);

      expect(result.isError).toBeTruthy();
      expect(createPlan).not.toHaveBeenCalled();
    }
  );

  it("reports a database failure as a tool error without the SQL", async () => {
    const client = await connectWithServices({
      createPlan: () => Promise.reject(failedQuery("deadlock detected")),
    });

    const result = await call(client, "create_plan", plan);

    expect(result.isError).toBeTruthy();
    expect(result.text).toBe("deadlock detected");
  });
});

describe("update_plan", () => {
  it("passes only the given metadata fields to the service", async () => {
    const updatePlan = vi.fn<UserServices["updatePlan"]>(() =>
      Promise.resolve(noted(servicePlan))
    );

    const client = await connectWithServices({ updatePlan });

    const result = await call(client, "update_plan", {
      name: "Renamed",
      note: null,
      planId: PLAN_ID,
    });

    expect(result.isError).toBeFalsy();
    expect(result.json).toStrictEqual(toolPlan);
    expect(updatePlan).toHaveBeenCalledWith(PLAN_ID, {
      name: "Renamed",
      note: null,
    });
  });

  it("shows the User's Exercise notes and stores none sent with the routines", async () => {
    const updatePlan = vi.fn<UserServices["updatePlan"]>(() =>
      Promise.resolve(
        noted(servicePlan, [exerciseNote(BENCH.slug, "Seat on hole 4")])
      )
    );

    const client = await connectWithServices({ updatePlan });
    const [routine] = routinesInput;

    const result = await call(client, "update_plan", {
      planId: PLAN_ID,
      routines: [
        {
          ...routine,
          exercises: routine.exercises.map((exercise) => ({
            ...exercise,
            exercise_note: "Written by the client",
          })),
        },
      ],
    });

    expect(updatePlan).toHaveBeenCalledWith(PLAN_ID, {
      routines: uncovered(routinesInput),
    });
    expect(result.json).toStrictEqual(
      toolPlanWith({
        exercise_note: "Seat on hole 4",
        exercise_slug: BENCH.slug,
        muscle_groups: BENCH.muscle_groups,
        name: BENCH.locales.en.name,
      })
    );
  });

  it("updates metadata, with slug-derived names, when the library fails", async () => {
    const updatePlan = vi.fn<UserServices["updatePlan"]>(() =>
      Promise.resolve(noted(servicePlan))
    );

    const client = await connectWithServices(
      { updatePlan },
      ignoreReports,
      downLibrary()
    );

    const result = await call(client, "update_plan", {
      name: "Renamed",
      planId: PLAN_ID,
    });

    expect(result.isError).toBeFalsy();
    expect(updatePlan).toHaveBeenCalled();
    expect(result.json).toMatchObject({
      routines: [{ exercises: [{ name: "Bench press" }] }],
    });
  });

  it("passes the routines that replace the plan's", async () => {
    const updatePlan = vi.fn<UserServices["updatePlan"]>(() =>
      Promise.resolve(noted(servicePlan))
    );

    const client = await connectWithServices({ updatePlan });

    const result = await call(client, "update_plan", {
      frequency: 4,
      planId: PLAN_ID,
      routines: routinesInput,
    });

    expect(result.isError).toBeFalsy();
    expect(result.json).toStrictEqual(toolPlan);
    expect(updatePlan).toHaveBeenCalledWith(PLAN_ID, {
      frequency: 4,
      routines: uncovered(routinesInput),
    });
  });

  it("fails replacing routines when the Library can't load, reporting it and writing nothing", async () => {
    const updatePlan = vi.fn<UserServices["updatePlan"]>(() =>
      Promise.resolve(noted(servicePlan))
    );

    const { reportError, reported } = recordingReporter();

    const client = await connectWithServices(
      { updatePlan },
      reportError,
      downLibrary(reportError)
    );

    const result = await call(client, "update_plan", {
      planId: PLAN_ID,
      routines: routinesInput,
    });

    expect(result.isError).toBeTruthy();
    expect(result.text).toBe(UNAVAILABLE);
    expect(updatePlan).not.toHaveBeenCalled();
    expect(reported).toStrictEqual([LIBRARY_OUTAGE]);
  });

  it("replaces routines with an old slug the Library maps", async () => {
    const updatePlan = vi.fn<UserServices["updatePlan"]>(() =>
      Promise.resolve(noted(servicePlan))
    );

    const client = await connectWithServices(
      { updatePlan },
      ignoreReports,
      testLibrary({ replacedSlugs: { "flat-bench-press": BENCH.slug } })
    );

    const [routine] = routinesInput;

    const routines = [
      {
        ...routine,
        exercises: [
          { ...routine.exercises[0], exercise_slug: "flat-bench-press" },
        ],
      },
    ];

    const result = await call(client, "update_plan", {
      planId: PLAN_ID,
      routines,
    });

    expect(result.isError).toBeFalsy();
    expect(updatePlan).toHaveBeenCalledWith(PLAN_ID, {
      routines: uncovered(routines),
    });
  });

  it("fails replacing routines when the Library index can't load, writing nothing", async () => {
    const updatePlan = vi.fn<UserServices["updatePlan"]>(() =>
      Promise.resolve(noted(servicePlan))
    );

    const { reportError, reported } = recordingReporter();

    const client = await connectWithServices(
      { updatePlan },
      reportError,
      testLibrary(),
      testIndex({ loads: "fail", reportError })
    );

    const result = await call(client, "update_plan", {
      planId: PLAN_ID,
      routines: routinesInput,
    });

    expect(result.isError).toBeTruthy();
    expect(result.text).toBe(UNAVAILABLE);
    expect(updatePlan).not.toHaveBeenCalled();
    expect(reported).toStrictEqual([INDEX_OUTAGE]);
  });

  it("errors for a missing, deleted or foreign plan", async () => {
    const client = await connectWithServices({
      updatePlan: () => Promise.resolve(noted(null)),
    });

    const result = await call(client, "update_plan", {
      frequency: 4,
      planId: PLAN_ID,
    });

    expect(result.isError).toBeTruthy();
    expect(result.text).toBe(
      `Plan ${PLAN_ID} not found (it may have been deleted or belong to another user).`
    );
  });

  it("rejects unknown Exercise slugs before calling the service", async () => {
    const updatePlan = vi.fn<UserServices["updatePlan"]>(() =>
      Promise.resolve(noted(servicePlan))
    );

    const client = await connectWithServices(
      { updatePlan },
      ignoreReports,
      testLibrary({ exercises: [BENCH] }),
      testIndex()
    );

    const result = await call(client, "update_plan", {
      planId: PLAN_ID,
      routines: routinesInput,
    });

    expect(result.isError).toBeTruthy();
    expect(result.text).toBe(
      `Unknown exercise_slug(s): ${SQUAT.slug}. Use list_exercises to look up valid Exercise slugs.`
    );
    expect(updatePlan).not.toHaveBeenCalled();
  });

  it("refuses the old `workouts` as invalid input instead of stripping it (ADR 0029)", async () => {
    const updatePlan = vi.fn<UserServices["updatePlan"]>(() =>
      Promise.resolve(noted(servicePlan))
    );

    const client = await connectWithServices({ updatePlan });

    const alone = await call(client, "update_plan", {
      planId: PLAN_ID,
      workouts: routinesInput,
    });

    const withMetadata = await call(client, "update_plan", {
      name: "Renamed",
      planId: PLAN_ID,
      workouts: routinesInput,
    });

    expect(alone.isError).toBeTruthy();
    expect(alone.text).toContain("workouts");
    expect(withMetadata.isError).toBeTruthy();
    expect(updatePlan).not.toHaveBeenCalled();
  });

  it("rejects a call with nothing to update", async () => {
    const updatePlan = vi.fn<UserServices["updatePlan"]>(() =>
      Promise.resolve(noted(servicePlan))
    );

    const client = await connectWithServices({ updatePlan });

    const result = await call(client, "update_plan", { planId: PLAN_ID });

    expect(result.isError).toBeTruthy();
    expect(result.text).toContain("Nothing to update");
    expect(updatePlan).not.toHaveBeenCalled();
  });

  it("reports a database failure as a tool error without the SQL", async () => {
    const client = await connectWithServices({
      updatePlan: () => Promise.reject(failedQuery("deadlock detected")),
    });

    const result = await call(client, "update_plan", {
      name: "Renamed",
      planId: PLAN_ID,
    });

    expect(result.isError).toBeTruthy();
    expect(result.text).toBe("deadlock detected");
  });
});

describe("delete_plan", () => {
  it("soft-deletes a live plan", async () => {
    const deletePlan = vi.fn<UserServices["deletePlan"]>(() =>
      Promise.resolve({
        alreadyDeleted: false,
        deleted: true as const,
        plan: { id: PLAN_ID, name: "My plan" },
      })
    );

    const client = await connectWithServices({ deletePlan });

    const result = await call(client, "delete_plan", { planId: PLAN_ID });

    expect(result.json).toStrictEqual({
      alreadyDeleted: false,
      deleted: true,
      plan: { id: PLAN_ID, name: "My plan" },
    });
    expect(deletePlan).toHaveBeenCalledWith(PLAN_ID);
  });

  it("is a no-op for an already deleted plan", async () => {
    const client = await connectWithServices({
      deletePlan: () =>
        Promise.resolve({
          alreadyDeleted: true,
          deleted: true as const,
          plan: { id: PLAN_ID, name: "Old" },
        }),
    });

    const result = await call(client, "delete_plan", { planId: PLAN_ID });

    expect(result.isError).toBeFalsy();
    expect(result.json).toStrictEqual({
      alreadyDeleted: true,
      deleted: true,
      plan: { id: PLAN_ID, name: "Old" },
    });
  });

  it("errors for an unknown plan", async () => {
    const client = await connectWithServices({
      deletePlan: () => Promise.resolve(null),
    });

    const result = await call(client, "delete_plan", { planId: PLAN_ID });
    expect(result.isError).toBeTruthy();
    expect(result.text).toContain(`Plan ${PLAN_ID} not found`);
  });

  it("reports a database failure as a tool error without the SQL", async () => {
    const client = await connectWithServices({
      deletePlan: () => Promise.reject(failedQuery("deadlock detected")),
    });

    const result = await call(client, "delete_plan", { planId: PLAN_ID });

    expect(result.isError).toBeTruthy();
    expect(result.text).toBe("deadlock detected");
  });
});

describe("activate_plan", () => {
  it("activates the plan and returns its summary", async () => {
    const activatePlan = vi.fn<UserServices["activatePlan"]>(() =>
      Promise.resolve(servicesPlan({ ...planSummary, is_active: true }))
    );

    const client = await connectWithServices({ activatePlan });

    const result = await call(client, "activate_plan", { planId: PLAN_ID });

    expect(result.isError).toBeFalsy();
    expect(result.json).toStrictEqual({
      activated: true,
      plan: { ...planSummary, is_active: true },
    });
    expect(activatePlan).toHaveBeenCalledWith(PLAN_ID);
  });

  it("errors for a missing, deleted or foreign plan", async () => {
    const client = await connectWithServices({
      activatePlan: () => Promise.resolve(null),
    });

    const result = await call(client, "activate_plan", { planId: PLAN_ID });

    expect(result.isError).toBeTruthy();
    expect(result.text).toBe(
      `Plan ${PLAN_ID} not found (it may have been deleted or belong to another user).`
    );
  });

  it("rejects a plan id that isn't a uuid", async () => {
    const activatePlan = vi.fn<UserServices["activatePlan"]>();
    const client = await connectWithServices({ activatePlan });

    const result = await call(client, "activate_plan", { planId: "nope" });

    expect(result.isError).toBeTruthy();
    expect(activatePlan).not.toHaveBeenCalled();
  });

  it("reports a database failure as a tool error without the SQL", async () => {
    const client = await connectWithServices({
      activatePlan: () => Promise.reject(failedQuery("deadlock detected")),
    });

    const result = await call(client, "activate_plan", { planId: PLAN_ID });

    expect(result.isError).toBeTruthy();
    expect(result.text).toBe("deadlock detected");
  });
});

describe("routine covers", () => {
  const COVER = "0b3c9a52-6e4f-4f1d-9a7e-2c8d5b1e7f40";

  /** One Routine with a Cover, the other still without one. */
  const coveredSummary = {
    ...planSummary,
    routines: [
      { ...planSummary.routines[0], cover: COVER },
      planSummary.routines[1],
    ],
  };

  const coveredServicePlan = servicesPlan({
    ...routinePlanWith(BENCH.slug),
    routines: [
      { ...servicePlan.routines[0], cover: COVER },
      { ...servicePlan.routines[0], cover: null, id: "w2", order: 2 },
    ],
  });

  const coveredToolPlan = {
    ...toolPlan,
    routines: [
      { ...toolPlan.routines[0], cover: COVER },
      { ...toolPlan.routines[0], cover: null, id: "w2", order: 2 },
    ],
  };

  /** The Routines as a client might send them, a cover on each. */
  const routinesWithCover = routinesInput.map((routine) => ({
    ...routine,
    cover: COVER,
  }));

  it("list_plans shows each Routine's cover, set or null", async () => {
    const client = await connectWithServices({
      listPlans: () => Promise.resolve([servicesPlan(coveredSummary)]),
    });

    const result = await call(client, "list_plans");

    expect(JSON.parse(result.text)).toStrictEqual([coveredSummary]);
  });

  it("get_plan shows each Routine's cover, set or null", async () => {
    const client = await connectWithServices({
      getPlan: () => Promise.resolve(noted(coveredServicePlan)),
    });

    const result = await call(client, "get_plan", { planId: PLAN_ID });

    expect(result.json).toStrictEqual(coveredToolPlan);
  });

  it("create_plan shows each Routine's cover and never passes one on from the input", async () => {
    const createPlan = vi.fn<UserServices["createPlan"]>(() =>
      Promise.resolve(noted(coveredServicePlan))
    );

    const client = await connectWithServices({ createPlan });

    const result = await call(client, "create_plan", {
      ...metadata,
      routines: routinesWithCover,
    });

    expect(result.isError).toBeFalsy();
    expect(result.json).toStrictEqual(coveredToolPlan);
    expect(createPlan).toHaveBeenCalledWith({
      ...metadata,
      routines: uncovered(routinesInput),
    });
  });

  it("update_plan shows each Routine's cover and never passes one on from the input", async () => {
    const updatePlan = vi.fn<UserServices["updatePlan"]>(() =>
      Promise.resolve(noted(coveredServicePlan))
    );

    const client = await connectWithServices({ updatePlan });

    const result = await call(client, "update_plan", {
      planId: PLAN_ID,
      routines: routinesWithCover,
    });

    expect(result.isError).toBeFalsy();
    expect(result.json).toStrictEqual(coveredToolPlan);
    expect(updatePlan).toHaveBeenCalledWith(PLAN_ID, {
      routines: uncovered(routinesInput),
    });
  });

  it("activate_plan shows each Routine's cover, set or null", async () => {
    const client = await connectWithServices({
      activatePlan: () => Promise.resolve(servicesPlan(coveredSummary)),
    });

    const result = await call(client, "activate_plan", { planId: PLAN_ID });

    expect(result.json).toStrictEqual({
      activated: true,
      plan: coveredSummary,
    });
  });
});

describe("cover assignment", () => {
  const CHEST_A = cover("c0000000-0000-4000-8000-00000000000a", ["chest"]);
  const CHEST_B = cover("c0000000-0000-4000-8000-00000000000b", ["chest"]);

  const LEGS = cover("c0000000-0000-4000-8000-00000000000c", [
    "quadriceps",
    "glutes",
  ]);

  const [dayA] = routinesInput;
  const [benchEntry, squatEntry] = dayA.exercises;
  const chestDay = { ...dayA, exercises: [benchEntry], name: "Chest day" };
  const legDay = { ...dayA, exercises: [squatEntry], name: "Leg day" };

  it("create_plan gives each Routine a Cover of its most-trained muscle group", async () => {
    const createPlan = vi.fn<UserServices["createPlan"]>(() =>
      Promise.resolve(noted(servicePlan))
    );

    const client = await connectWithServices(
      { createPlan },
      ignoreReports,
      testLibrary(),
      indexWith([LEGS, CHEST_A])
    );

    const result = await call(client, "create_plan", {
      ...metadata,
      routines: [chestDay, legDay],
    });

    expect(result.isError).toBeFalsy();
    expect(createPlan).toHaveBeenCalledWith({
      ...metadata,
      routines: [
        { ...chestDay, cover: CHEST_A.id },
        { ...legDay, cover: LEGS.id },
      ],
    });
  });

  it("create_plan keeps the Covers distinct within the Plan", async () => {
    const passed: NewPlanWithRoutines["routines"][number]["cover"][] = [];

    const createPlan = vi.fn<UserServices["createPlan"]>(
      (plan: NewPlanWithRoutines) => {
        passed.push(...plan.routines.map((routine) => routine.cover));

        return Promise.resolve(noted(servicePlan));
      }
    );

    const client = await connectWithServices(
      { createPlan },
      ignoreReports,
      testLibrary(),
      indexWith([CHEST_A, CHEST_B, LEGS])
    );

    await call(client, "create_plan", {
      ...metadata,
      routines: [chestDay, chestDay],
    });

    expect(
      passed.toSorted((a, b) => (a ?? "").localeCompare(b ?? ""))
    ).toStrictEqual([CHEST_A.id, CHEST_B.id].toSorted());
  });

  it("update_plan with routines gives each new Routine a Cover", async () => {
    const updatePlan = vi.fn<UserServices["updatePlan"]>(() =>
      Promise.resolve(noted(servicePlan))
    );

    const client = await connectWithServices(
      { updatePlan },
      ignoreReports,
      testLibrary(),
      indexWith([CHEST_A, LEGS])
    );

    const result = await call(client, "update_plan", {
      planId: PLAN_ID,
      routines: [legDay, chestDay],
    });

    expect(result.isError).toBeFalsy();
    expect(updatePlan).toHaveBeenCalledWith(PLAN_ID, {
      routines: [
        { ...legDay, cover: LEGS.id },
        { ...chestDay, cover: CHEST_A.id },
      ],
    });
  });

  it("a metadata-only update_plan leaves the Covers alone", async () => {
    const updatePlan = vi.fn<UserServices["updatePlan"]>(() =>
      Promise.resolve(noted(servicePlan))
    );

    const index = indexWith([CHEST_A]);
    const lookup = vi.spyOn(index, "lookup");

    const client = await connectWithServices(
      { updatePlan },
      ignoreReports,
      testLibrary(),
      index
    );

    await call(client, "update_plan", { name: "Renamed", planId: PLAN_ID });

    expect(updatePlan).toHaveBeenCalledWith(PLAN_ID, { name: "Renamed" });
    expect(lookup).not.toHaveBeenCalled();
  });

  it("picks Covers by the new Library's muscle groups, from the legacy index's Covers", async () => {
    const createPlan = vi.fn<UserServices["createPlan"]>(() =>
      Promise.resolve(noted(servicePlan))
    );

    const client = await connectWithServices(
      { createPlan },
      ignoreReports,
      testLibrary({
        exercises: [BENCH, { ...SQUAT, muscle_groups: ["chest"] }],
        replacedSlugs: { "old-squat": SQUAT.slug },
      }),
      // the legacy index knows neither slug, only the Covers
      testIndex({ covers: [LEGS, CHEST_A], exercises: [] })
    );

    const oldSquatDay = {
      ...legDay,
      exercises: [{ ...squatEntry, exercise_slug: "old-squat" }],
    };

    await call(client, "create_plan", {
      ...metadata,
      routines: [oldSquatDay],
    });

    expect(createPlan).toHaveBeenCalledWith({
      ...metadata,
      routines: [{ ...oldSquatDay, cover: CHEST_A.id }],
    });
  });

  it("an index without Covers gives every Routine no Cover", async () => {
    const createPlan = vi.fn<UserServices["createPlan"]>(() =>
      Promise.resolve(noted(servicePlan))
    );

    const client = await connectWithServices(
      { createPlan },
      ignoreReports,
      testLibrary(),
      indexWith([])
    );

    await call(client, "create_plan", {
      ...metadata,
      routines: [chestDay, legDay],
    });

    expect(createPlan).toHaveBeenCalledWith({
      ...metadata,
      routines: [
        { ...chestDay, cover: null },
        { ...legDay, cover: null },
      ],
    });
  });
});
