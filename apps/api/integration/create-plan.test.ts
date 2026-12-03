import { randomBytes } from "node:crypto";

import { asUser, plans, profiles, withService } from "@fitme/db";
import { deleteTestUsers } from "@fitme/services/delete-test-users";
import { createPlan } from "@fitme/services/plans";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../src/create-app.js";
import { createServicesFromEnv } from "../src/services.js";
import {
  clerk,
  libraryCover,
  libraryExercise,
  signedInAs,
  switchableLibraryIndex,
} from "../src/test/harness.js";

/** A Cover for leg days and one for hinge days, so each Workout's pick is certain. */
const LEGS_COVER = "5b1e7c2a-8d4f-4a6b-9c3e-1f2a3b4c5d6e";
const HINGE_COVER = "9e8d7c6b-5a4f-4e3d-8c2b-1a0f9e8d7c6b";

/**
 * POST /v1/plans with the real services facade, through `asUser` on the local
 * stack's pooler, and a Library index in memory.
 */
const reported: unknown[] = [];

/** Records what the app and its Library index report. */
const report = (error: unknown) => {
  reported.push(error);

  return Promise.resolve();
};

const library = switchableLibraryIndex(
  [
    libraryExercise("barbell-back-squat", ["quadriceps"]),
    libraryExercise("barbell-deadlift", ["hamstrings"]),
  ],
  {
    covers: [
      libraryCover(LEGS_COVER, ["quadriceps"]),
      libraryCover(HINGE_COVER, ["hamstrings"]),
    ],
    reportError: report,
  }
);

const app = createApp({
  clerkJwtKey: clerk.jwtKey,
  createServices: createServicesFromEnv,
  exerciseLibrary: library.exerciseLibrary,
  identifyUser: () => {},
  libraryIndex: library.index,
  reportError: report,
});

/** A made-up id in Clerk's `user_…` format, unique per run. */
const testUserId = (label: string) =>
  `user_${label}${randomBytes(16).toString("hex")}`;

const creator = testUserId("creator");
const keeper = testUserId("keeper");
const refused = testUserId("refused");
const routinesCreator = testUserId("routines");
const users = [creator, keeper, refused, routinesCreator];

const newPlan = (name: string) => ({
  description: `${name} description`,
  experience_level: "intermediate",
  frequency: 3,
  goal: "muscle-gain",
  name,
  note: "Deload every fourth week",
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
            {
              reps_recommended: 6,
              rest_recommended: 150,
              weight_recommended: 90,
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

/** `newPlan(name)` with its Routines under `routines`, their new name (ADR 0029). */
const newPlanUnderRoutines = (name: string) => {
  const { workouts, ...rest } = newPlan(name);

  return { ...rest, routines: workouts };
};

/** The fields of an answered Plan that differ between two creates of the same body. */
interface AnsweredPlan {
  created_at: string;
  description: string;
  id: string;
  is_active: boolean;
  name: string;
  updated_at: string;
}

const post = async (userId: string, payload: unknown) => {
  const response = await app.request("/v1/plans", {
    body: JSON.stringify(payload),
    headers: { ...signedInAs(userId), "content-type": "application/json" },
    method: "POST",
  });

  return { body: await response.json(), status: response.status };
};

const get = async (path: string, userId: string) => {
  const response = await app.request(path, { headers: signedInAs(userId) });

  return { body: await response.json(), status: response.status };
};

/** Every Plan row of the User, oldest first, deleted ones included. */
const plansOf = (userId: string) =>
  withService((tx) =>
    tx
      .select({ id: plans.id, isActive: plans.isActive, name: plans.name })
      .from(plans)
      .where(eq(plans.userId, userId))
      .orderBy(plans.createdAt, plans.id)
  );

describe("pOST /v1/plans against the local stack", () => {
  beforeAll(async () => {
    await withService((tx) =>
      tx.insert(profiles).values({
        age: 41,
        gender: "male",
        height: "70",
        measurementSystem: "us",
        userId: creator,
        weight: "180",
      })
    );
  });

  beforeEach(() => {
    library.reset();
    reported.length = 0;
  });

  afterAll(async () => {
    await deleteTestUsers(users);
  });

  it("creates the Plan in full, active, in the User's weight unit, with a Cover per Workout, and reads it back the same", async () => {
    const { body, status } = await post(creator, newPlan("Created"));

    expect({ body, status }).toMatchObject({
      body: {
        data: {
          goal: "muscle-gain",
          is_active: true,
          name: "Created",
          note: "Deload every fourth week",
          weight_unit: "lbs",
        },
      },
      status: 201,
    });
    expect(
      body.data.workouts.map(
        (workout: {
          exercises: {
            exercise_slug: string;
            order: number;
            sets: { order: number; weight_recommended: number }[];
          }[];
          name: string;
          order: number;
        }) => [
          workout.order,
          workout.name,
          workout.exercises.map((exercise) => [
            exercise.order,
            exercise.exercise_slug,
            exercise.sets.map((set) => [set.order, set.weight_recommended]),
          ]),
        ]
      )
    ).toStrictEqual([
      [
        1,
        "Day A",
        [
          [
            1,
            "barbell-back-squat",
            [
              [1, 80.5],
              [2, 90],
            ],
          ],
          [2, "barbell-deadlift", [[1, 120]]],
        ],
      ],
      [2, "Day B", [[1, "barbell-deadlift", [[1, 0]]]]],
    ]);
    // Day A ties quadriceps and hamstrings, so its first-met group wins.
    expect(
      body.data.workouts.map(
        (workout: { cover: string | null }) => workout.cover
      )
    ).toStrictEqual([LEGS_COVER, HINGE_COVER]);
    expect({
      byId: await get(`/v1/plans/${body.data.id}`, creator),
      active: await get("/v1/plans/active", creator),
    }).toStrictEqual({
      byId: { body, status: 200 },
      active: { body, status: 200 },
    });
    expect(reported).toStrictEqual([]);
  });

  it("with activate: false, creates the Plan inactive and keeps the active Plan", async () => {
    const active = await asUser(keeper, (tx) =>
      createPlan(tx, keeper, newPlanUnderRoutines("Active"))
    );

    const { body: created, status } = await post(keeper, {
      ...newPlan("Kept aside"),
      activate: false,
    });

    expect(status).toBe(201);
    expect(created.data.is_active).toBeFalsy();
    const current = await get("/v1/plans/active", keeper);
    expect(current.body.data.id).toBe(active.id);
    await expect(plansOf(keeper)).resolves.toStrictEqual([
      { id: active.id, isActive: true, name: "Active" },
      { id: created.data.id, isActive: false, name: "Kept aside" },
    ]);
  });

  it("refuses unknown slugs with 400 unknown_exercises, writing nothing, unreported", async () => {
    const payload = newPlan("Unknown");
    payload.workouts[1].exercises[0].exercise_slug = "made-up-press";

    const { body: answer, status } = await post(refused, payload);

    expect(status).toBe(400);
    expect(answer.error).toStrictEqual({
      code: "unknown_exercises",
      message: "Unknown exercise_slug(s): made-up-press",
    });
    await expect(plansOf(refused)).resolves.toStrictEqual([]);
    expect(reported).toStrictEqual([]);
  });

  it("creates from a body under `routines` the Plan a body under `workouts` creates, its Routines under both names", async () => {
    const underRoutines = await post(
      routinesCreator,
      newPlanUnderRoutines("Routines")
    );

    const { data } = underRoutines.body;
    const readBack = await get(`/v1/plans/${data.id}`, routinesCreator);
    const underWorkouts = await post(routinesCreator, newPlan("Workouts"));

    expect(underRoutines.status).toBe(201);
    expect(data.routines).toStrictEqual(data.workouts);
    expect(readBack).toStrictEqual({ body: underRoutines.body, status: 200 });

    // The same Plan but for its ids, timestamps, name, description and activation
    const shapeOf = ({
      created_at: _created,
      description: _description,
      id: _id,
      is_active: _active,
      name: _name,
      updated_at: _updated,
      ...rest
    }: AnsweredPlan) =>
      JSON.parse(JSON.stringify(rest).replaceAll(/"id":"[^"]+"/gu, '"id":"…"'));

    expect(shapeOf(data)).toStrictEqual(shapeOf(underWorkouts.body.data));
  });

  it.each([
    [
      "both `routines` and `workouts`",
      { ...newPlan("Both"), routines: newPlan("Both").workouts },
    ],
    [
      "neither `routines` nor `workouts`",
      (({ workouts: _workouts, ...rest }) => rest)(newPlan("Neither")),
    ],
  ])(
    "answers 400 invalid_request for a body with %s, writing nothing, unreported",
    async (_case, payload) => {
      const { body: answer, status } = await post(refused, payload);

      expect(status).toBe(400);
      expect(answer.error.code).toBe("invalid_request");
      expect(answer.error.message).toContain(
        "Send the Plan's Routines under `routines`"
      );
      await expect(plansOf(refused)).resolves.toStrictEqual([]);
      expect(reported).toStrictEqual([]);
    }
  );

  it("answers a reported 503 library_unavailable during an outage, writing nothing", async () => {
    const outage = library.goCold();

    const { body: answer, status } = await post(refused, newPlan("Outage"));

    expect(status).toBe(503);
    expect(answer.error.code).toBe("library_unavailable");
    await expect(plansOf(refused)).resolves.toStrictEqual([]);
    expect(reported).toStrictEqual([outage]);
  });
});
