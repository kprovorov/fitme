import { randomBytes } from "node:crypto";

import { asUser, workoutExercises } from "@fitme/db";
import { deleteTestUsers } from "@fitme/services/delete-test-users";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";

import { createApp } from "../src/create-app.js";
import { createServicesFromEnv } from "../src/services.js";
import {
  clerk,
  libraryExercise,
  signedInAs,
  switchableLibrary,
} from "../src/test/harness.js";
import { workoutPaths } from "../src/test/workout-paths.js";

/**
 * The Plan Update through the Public API with the real services facade,
 * through `asUser` on the local stack's pooler: previewed and applied end to
 * end, applied once however often it's asked.
 */
/** Nothing these tests check is reported. */
const report = () => Promise.resolve();

const library = switchableLibrary(
  ["barbell-back-squat", "barbell-deadlift"].map((slug) =>
    libraryExercise(slug)
  ),
  { reportError: report }
);

const app = createApp({
  clerkJwtKey: clerk.jwtKey,
  createServices: createServicesFromEnv,
  exerciseLibrary: library.exerciseLibrary,
  identifyUser: () => {},
  reportError: report,
});

/** A made-up id in Clerk's `user_…` format, unique per run. */
const testUserId = (label: string) =>
  `user_${label}${randomBytes(16).toString("hex")}`;

/**
 * A fresh owner and intruder per test: a User has at most one open Workout
 *, so a test's open workout would refuse the next test's start.
 */
const users: string[] = [];
let owner = "";
let intruder = "";

/** The family of paths the test goes through. */
let base = "";
let exercisesPath = "";
let setsPath = "";

const onePlan = {
  description: "One day",
  experience_level: "intermediate",
  frequency: 1,
  goal: "muscle-gain",
  name: "Plan Update",
  place: "gym",
  workout_duration: 60,
  routines: [
    {
      description: "Legs",
      exercises: [
        {
          exercise_slug: "barbell-back-squat",
          sets: [
            {
              reps_recommended: 8,
              rest_recommended: 120,
              weight_recommended: 100,
            },
          ],
        },
        {
          exercise_slug: "barbell-deadlift",
          sets: [
            {
              reps_recommended: 5,
              rest_recommended: 180,
              weight_recommended: 140,
            },
          ],
        },
      ],
      name: "Day A",
    },
  ],
};

const request = async (userId: string, method: string, path: string) => {
  const response = await app.request(path, {
    headers: signedInAs(userId),
    method,
  });

  const text = await response.text();

  return {
    body: text ? JSON.parse(text) : null,
    status: response.status,
  };
};

type PlanUpdateSetupBody =
  | typeof onePlan
  | { routine_id: string }
  | { reps_completed: number; weight_completed: number };

const send = (
  userId: string,
  method: string,
  path: string,
  body: PlanUpdateSetupBody
) =>
  app.request(path, {
    body: JSON.stringify(body),
    headers: { ...signedInAs(userId), "content-type": "application/json" },
    method,
  });

const planUpdatePath = (workoutId: string) =>
  `${base}/${workoutId}/plan-update`;

/**
 * A new Plan of `owner` and an open Workout of its Routine, in which
 * the squat (its one set logged at 10×40) has been swapped for a lunge and
 * the deadlift removed: the Plan Update replaces one and removes the other.
 * The swap and removal are written straight to the rows, as installed builds
 * still do (no API route edits a Workout's Exercises in place yet).
 */
const workoutWithChanges = async () => {
  const created = await send(owner, "POST", "/v1/plans", onePlan);
  const createdBody = await created.json();
  const plan = createdBody.data;
  const [routine] = plan.routines;

  const started = await send(owner, "POST", base, {
    routine_id: routine.id,
  });

  const startedBody = await started.json();
  const workout = startedBody.data;
  const [squat, deadlift] = workout.exercises;
  await send(owner, "PATCH", `${setsPath}/${squat.sets[0].id}`, {
    reps_completed: 10,
    weight_completed: 40,
  });
  await asUser(owner, async (tx) => {
    await tx
      .delete(workoutExercises)
      .where(eq(workoutExercises.id, deadlift.id));
    await tx
      .update(workoutExercises)
      .set({ exerciseSlug: "walking-lunge" })
      .where(
        and(
          eq(workoutExercises.id, squat.id),
          eq(workoutExercises.workoutId, workout.id)
        )
      );
  });

  return {
    planId: z.string().parse(plan.id),
    routineId: z.string().parse(routine.id),
    workoutId: z.string().parse(workout.id),
  };
};

const finish = (workoutId: string) =>
  request(owner, "POST", `${base}/${workoutId}/finish`);

/** `onePlan` with three squat sets, told apart by their targets. */
const threeSetPlan = {
  ...onePlan,
  routines: onePlan.routines.map((routine) => ({
    ...routine,
    exercises: routine.exercises.map((exercise, index) =>
      index === 0
        ? {
            ...exercise,
            sets: [
              {
                reps_recommended: 10,
                rest_recommended: 60,
                weight_recommended: 40.25,
              },
              {
                reps_recommended: 8,
                rest_recommended: 120,
                weight_recommended: 100,
              },
              {
                reps_recommended: 6,
                rest_recommended: 180,
                weight_recommended: 110,
              },
            ],
          }
        : exercise
    ),
  })),
};

/**
 * A finished Workout of `threeSetPlan`'s Routine in which only sets
 * changed, through the API: the squat's first set removed and a set added to
 * the deadlift. Both Exercises stay.
 */
const workoutWithSetChangesOnly = async () => {
  const created = await send(owner, "POST", "/v1/plans", threeSetPlan);
  const { data: plan } = await created.json();

  const started = await send(owner, "POST", base, {
    routine_id: plan.routines[0].id,
  });

  const { data: workout } = await started.json();
  const [squat, deadlift] = workout.exercises;

  const removed = await request(
    owner,
    "DELETE",
    `${setsPath}/${squat.sets[0].id}`
  );

  expect(removed.status).toBe(204);

  const added = await send(
    owner,
    "POST",
    `${exercisesPath}/${deadlift.id}/sets`,
    { reps_completed: 5, weight_completed: 140 }
  );

  expect(added.status).toBe(201);

  await finish(workout.id);

  return {
    planId: z.string().parse(plan.id),
    workoutId: z.string().parse(workout.id),
  };
};

/** The Plan's one Routine, its Exercises and sets as targets. */
const routineOf = async (planId: string) => {
  const { body } = await request(owner, "GET", `/v1/plans/${planId}`);

  return body.data.routines[0].exercises.map(
    (exercise: {
      exercise_slug: string;
      order: number;
      sets: Record<string, number>[];
    }) => ({
      exercise_slug: exercise.exercise_slug,
      order: exercise.order,
      sets: exercise.sets.map((set) => ({
        reps: set.reps_recommended,
        rest: set.rest_recommended,
        weight: set.weight_recommended,
      })),
    })
  );
};

const expectedChanges = [
  {
    exercise_slug: "walking-lunge",
    kind: "replace_exercise",
    replaced_exercise_slug: "barbell-back-squat",
    sets: [{ reps: 10, weight: 40 }],
  },
  { exercise_slug: "barbell-deadlift", kind: "remove_exercise" },
];

const updatedRoutine = [
  {
    exercise_slug: "walking-lunge",
    order: 1,
    sets: [{ reps: 10, rest: 120, weight: 40 }],
  },
];

describe.each(workoutPaths)("the Plan Update through $base", (paths) => {
  beforeEach(() => {
    ({ base, exercises: exercisesPath, sets: setsPath } = paths);
    owner = testUserId("planUpdateOwner");
    intruder = testUserId("planUpdateIntruder");
    users.push(owner, intruder);
  });

  afterAll(async () => {
    await deleteTestUsers(users);
  });

  it("has no changes while the Workout is open", async () => {
    const { planId, routineId, workoutId } = await workoutWithChanges();

    const preview = await request(owner, "GET", planUpdatePath(workoutId));

    expect(preview).toStrictEqual({
      body: {
        data: {
          changes: [],
          plan: { id: planId, name: "Plan Update" },
          routine: { id: routineId, name: "Day A" },
          set_removals: [],
          weight_unit: "kg",
        },
      },
      status: 200,
    });
  });

  it("previews without writing, applies once, then answers no changes", async () => {
    const { planId, routineId, workoutId } = await workoutWithChanges();
    await finish(workoutId);
    const before = await routineOf(planId);

    const preview = await request(owner, "GET", planUpdatePath(workoutId));
    expect(preview).toStrictEqual({
      body: {
        data: {
          changes: expectedChanges,
          plan: { id: planId, name: "Plan Update" },
          routine: { id: routineId, name: "Day A" },
          set_removals: [],
          weight_unit: "kg",
        },
      },
      status: 200,
    });
    await expect(routineOf(planId)).resolves.toStrictEqual(before);

    const applied = await request(owner, "POST", planUpdatePath(workoutId));
    expect(applied).toStrictEqual(preview);
    await expect(routineOf(planId)).resolves.toStrictEqual(updatedRoutine);

    const previewAgain = await request(owner, "GET", planUpdatePath(workoutId));
    const applyAgain = await request(owner, "POST", planUpdatePath(workoutId));
    expect({
      appliedChanges: applyAgain.body.data.changes,
      previewChanges: previewAgain.body.data.changes,
      routine: await routineOf(planId),
    }).toStrictEqual({
      appliedChanges: [],
      previewChanges: [],
      routine: updatedRoutine,
    });
  });

  it("writes once for concurrent applies", async () => {
    const { planId, workoutId } = await workoutWithChanges();
    await finish(workoutId);

    const applies = await Promise.all(
      Array.from({ length: 3 }, () =>
        request(owner, "POST", planUpdatePath(workoutId))
      )
    );

    expect(applies.map(({ status }) => status)).toStrictEqual([200, 200, 200]);
    expect(
      applies.filter(({ body }) => body.data.changes.length === 0)
    ).toHaveLength(2);
    expect(
      applies.filter(({ body }) => body.data.changes.length === 2)
    ).toHaveLength(1);
    await expect(routineOf(planId)).resolves.toStrictEqual(updatedRoutine);
  });

  it.each(["", "?include_set_removals=false", "?include_set_removals=true"])(
    "has no changes and leaves the Plan alone when only sets changed (%s)",
    async (query) => {
      const { planId, workoutId } = await workoutWithSetChangesOnly();
      const before = await routineOf(planId);
      const path = `${planUpdatePath(workoutId)}${query}`;

      const preview = await request(owner, "GET", path);
      const applied = await request(owner, "POST", path);

      for (const { body, status } of [preview, applied]) {
        expect(status).toBe(200);
        expect(body.data.changes).toStrictEqual([]);
        expect(body.data.set_removals).toStrictEqual([]);
      }

      await expect(routineOf(planId)).resolves.toStrictEqual(before);
    }
  );

  it("removes an Exercise whose every set the User removed, and no other Plan set", async () => {
    const created = await send(owner, "POST", "/v1/plans", threeSetPlan);
    const { data: plan } = await created.json();

    const started = await send(owner, "POST", base, {
      routine_id: plan.routines[0].id,
    });

    const { data: workout } = await started.json();
    const [squat, deadlift] = workout.exercises;

    for (const set of [squat.sets[0], deadlift.sets[0]]) {
      // oxlint-disable-next-line no-await-in-loop -- one edit at a time, as a User makes them
      const removed = await request(owner, "DELETE", `${setsPath}/${set.id}`);

      expect(removed.status).toBe(204);
    }

    await finish(workout.id);
    const [planSquat] = await routineOf(plan.id);

    const applied = await request(owner, "POST", planUpdatePath(workout.id));

    expect(applied.body.data.changes).toStrictEqual([
      { exercise_slug: "barbell-deadlift", kind: "remove_exercise" },
    ]);
    expect(applied.body.data.set_removals).toStrictEqual([]);
    await expect(routineOf(plan.id)).resolves.toStrictEqual([planSquat]);
  });

  it("answers 404 for another User's Workout, writing nothing", async () => {
    const { planId, workoutId } = await workoutWithChanges();
    await finish(workoutId);
    const before = await routineOf(planId);

    const refusedPreview = await request(
      intruder,
      "GET",
      planUpdatePath(workoutId)
    );

    const refusedApply = await request(
      intruder,
      "POST",
      planUpdatePath(workoutId)
    );

    for (const refused of [refusedPreview, refusedApply]) {
      expect(refused.status).toBe(404);
      expect(refused.body.error.code).toBe("not_found");
    }

    await expect(routineOf(planId)).resolves.toStrictEqual(before);
    const own = await request(owner, "GET", planUpdatePath(workoutId));
    expect(own.body.data.changes).toStrictEqual(expectedChanges);
  });

  it("has no Routine once its Plan is deleted", async () => {
    const { planId, workoutId } = await workoutWithChanges();
    await finish(workoutId);
    await request(owner, "DELETE", `/v1/plans/${planId}`);

    const applied = await request(owner, "POST", planUpdatePath(workoutId));

    expect(applied.body.data).toStrictEqual({
      changes: [],
      plan: null,
      routine: null,
      set_removals: [],
      weight_unit: "kg",
    });
  });
});
