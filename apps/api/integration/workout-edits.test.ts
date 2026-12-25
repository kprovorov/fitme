/// <reference lib="es2023.array" />

import { randomBytes, randomUUID } from "node:crypto";

import { deleteTestUsers } from "@fitme/services/delete-test-users";
import { afterAll, assert, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../src/create-app.js";
import { Id } from "../src/schemas.js";
import { createServicesFromEnv } from "../src/services.js";
import {
  clerk,
  libraryExercise,
  signedInAs,
  switchableLibrary,
} from "../src/test/harness.js";
import { workoutPaths } from "../src/test/workout-paths.js";
import { WORKOUT_FAMILY } from "../src/workout-families.js";

/**
 * Editing an open Workout's Exercises and sets through the Public API with the
 * real services facade, through `asUser` on the local stack's pooler, once per
 * family of paths.
 */
/** Nothing these tests check is reported. */
const report = () => Promise.resolve();

const library = switchableLibrary(
  ["barbell-back-squat", "barbell-deadlift", "walking-lunge"].map((slug) =>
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
 * A fresh owner and intruder per test: a User has at most one open
 * Workout, so a test's open one would refuse the next test's start.
 */
const users: string[] = [];
let owner = "";
let intruder = "";

const onePlan = {
  description: "One day",
  experience_level: "intermediate",
  frequency: 1,
  goal: "muscle-gain",
  name: "Workout edits",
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

/** Includes the deliberately unknown field sent to exercise request validation. */
interface WorkoutSetBody {
  reps_completed: number;
  reps_recommended?: number;
  weight_completed: number;
}

type WorkoutEditBody =
  | typeof onePlan
  | { routine_id: string }
  | { exercise_slug: string }
  | { note: string }
  | WorkoutSetBody;

const request = async (
  userId: string,
  method: string,
  path: string,
  body?: WorkoutEditBody
) => {
  const headers: ReturnType<typeof signedInAs> & { "content-type"?: string } = {
    ...signedInAs(userId),
  };

  if (body !== undefined) {
    headers["content-type"] = "application/json";
  }

  const response = await app.request(path, {
    body: body === undefined ? undefined : JSON.stringify(body),
    headers,
    method,
  });

  const text = await response.text();

  return {
    body: text ? JSON.parse(text) : null,
    status: response.status,
  };
};

describe.each(workoutPaths)(
  "workout edits through $base",
  ({ base, exercises, finished, sets: setsPath }) => {
    /** A Workout started through the API on a new Plan's Routine: 2 Exercises. */
    const startWorkout = async (userId: string) => {
      const created = await request(userId, "POST", "/v1/plans", onePlan);

      if (created.status !== 201) {
        throw new Error(`Creating a Plan answered ${created.status}`);
      }

      const started = await request(userId, "POST", base, {
        routine_id: created.body.data.routines[0].id,
      });

      if (started.status !== 201) {
        throw new Error(`Starting a Workout answered ${started.status}`);
      }

      return Id.parse(started.body.data.id);
    };

    const addLunge = (userId: string, workoutId: string) =>
      request(userId, "POST", `${base}/${workoutId}/exercises`, {
        exercise_slug: "walking-lunge",
      });

    const exerciseOrders = async (workoutId: string) => {
      const { body } = await request(owner, "GET", `${base}/${workoutId}`);

      return body.data.exercises.map(
        ({
          exercise_slug,
          order,
        }: {
          exercise_slug: string;
          order: number;
        }) => ({
          exercise_slug,
          order,
        })
      );
    };

    /** The Workout's Exercises in full, as the API reads them. */
    const exercisesOf = async (workoutId: string) => {
      const { body } = await request(owner, "GET", `${base}/${workoutId}`);

      return WORKOUT_FAMILY.WorkoutExercise.array().parse(body.data.exercises);
    };

    const addSet = (
      userId: string,
      workoutExerciseId: string,
      body?: WorkoutSetBody
    ) =>
      request(
        userId,
        "POST",
        `${exercises}/${workoutExerciseId}/sets`,
        body ?? { reps_completed: 6, weight_completed: 102.5 }
      );

    beforeEach(() => {
      owner = testUserId("workoutEditOwner");
      intruder = testUserId("workoutEditIntruder");
      users.push(owner, intruder);
    });

    afterAll(async () => {
      await deleteTestUsers(users);
    });

    describe(`pOST ${base}/:id/exercises`, () => {
      it("appends the Exercise with no sets and answers it with the weight unit", async () => {
        const workoutId = await startWorkout(owner);

        const added = await addLunge(owner, workoutId);

        expect(added.status).toBe(201);
        expect(added.body).toStrictEqual({
          data: {
            exercise_slug: "walking-lunge",
            id: expect.any(String),
            order: 3,
            sets: [],
            weight_unit: "kg",
          },
        });
        await expect(exerciseOrders(workoutId)).resolves.toStrictEqual([
          { exercise_slug: "barbell-back-squat", order: 1 },
          { exercise_slug: "barbell-deadlift", order: 2 },
          { exercise_slug: "walking-lunge", order: 3 },
        ]);
      });

      it("gives concurrent adds distinct, consecutive orders", async () => {
        const workoutId = await startWorkout(owner);

        const added = await Promise.all(
          Array.from({ length: 4 }, () => addLunge(owner, workoutId))
        );

        expect(added.map(({ status }) => status)).toStrictEqual([
          201, 201, 201, 201,
        ]);
        expect(
          added.map(({ body }) => body.data.order).toSorted((a, b) => a - b)
        ).toStrictEqual([3, 4, 5, 6]);
        const orders = await exerciseOrders(workoutId);
        expect(
          orders.map(({ order }: { order: number }) => order)
        ).toStrictEqual([1, 2, 3, 4, 5, 6]);
      });

      it("refuses a finished Workout with 409, writing nothing", async () => {
        const workoutId = await startWorkout(owner);
        await request(owner, "POST", `${base}/${workoutId}/finish`);

        const refused = await addLunge(owner, workoutId);

        expect(refused.status).toBe(409);
        expect(refused.body.error.code).toBe(finished);
        await expect(exerciseOrders(workoutId)).resolves.toHaveLength(2);
      });

      it("answers 404 for another User's Workout, writing nothing", async () => {
        const workoutId = await startWorkout(owner);

        const refused = await addLunge(intruder, workoutId);

        expect(refused.status).toBe(404);
        await expect(exerciseOrders(workoutId)).resolves.toHaveLength(2);
      });
    });

    describe(`dELETE ${exercises}/:id`, () => {
      it("removes the Exercise and its sets, leaving a gap that a later add keeps", async () => {
        const workoutId = await startWorkout(owner);
        const [squat] = await exercisesOf(workoutId);

        const removed = await request(
          owner,
          "DELETE",
          `${exercises}/${squat?.id}`
        );

        expect(removed.status).toBe(204);
        await expect(exerciseOrders(workoutId)).resolves.toStrictEqual([
          { exercise_slug: "barbell-deadlift", order: 2 },
        ]);
        await addLunge(owner, workoutId);
        await expect(exerciseOrders(workoutId)).resolves.toStrictEqual([
          { exercise_slug: "barbell-deadlift", order: 2 },
          { exercise_slug: "walking-lunge", order: 3 },
        ]);
      });

      it("answers 204 for a repeat and for another User's, which stays untouched", async () => {
        const workoutId = await startWorkout(owner);
        const [squat, deadlift] = await exercisesOf(workoutId);
        const path = `${exercises}/${squat?.id}`;
        await request(owner, "DELETE", path);

        const repeat = await request(owner, "DELETE", path);

        const intruding = await request(
          intruder,
          "DELETE",
          `${exercises}/${deadlift?.id}`
        );

        expect(repeat.status).toBe(204);
        expect(intruding.status).toBe(204);
        await expect(exerciseOrders(workoutId)).resolves.toStrictEqual([
          { exercise_slug: "barbell-deadlift", order: 2 },
        ]);
      });

      it("refuses an Exercise of a finished Workout with 409, removing nothing", async () => {
        const workoutId = await startWorkout(owner);
        const [squat] = await exercisesOf(workoutId);
        await request(owner, "POST", `${base}/${workoutId}/finish`);

        const refused = await request(
          owner,
          "DELETE",
          `${exercises}/${squat?.id}`
        );

        expect(refused.status).toBe(409);
        expect(refused.body.error.code).toBe(finished);
        await expect(exerciseOrders(workoutId)).resolves.toHaveLength(2);
      });
    });

    describe(`pUT ${exercises}/:id`, () => {
      it("swaps the slug and zeroes every set's targets in place, keeping the logged values", async () => {
        const workoutId = await startWorkout(owner);
        const [squat] = await exercisesOf(workoutId);
        const [squatSet] = squat?.sets ?? [];
        await request(owner, "PATCH", `${setsPath}/${squatSet?.id}`, {
          reps_completed: 7,
          weight_completed: 95,
        });

        const replaced = await request(
          owner,
          "PUT",
          `${exercises}/${squat?.id}`,
          { exercise_slug: "walking-lunge" }
        );

        expect(replaced.status).toBe(200);
        expect(replaced.body.data).toMatchObject({
          exercise_slug: "walking-lunge",
          id: squat?.id,
          order: 1,
          sets: [
            {
              id: squatSet?.id,
              reps_completed: 7,
              reps_recommended: 0,
              rest_recommended: 120,
              weight_completed: 95,
              weight_recommended: 0,
            },
          ],
          weight_unit: "kg",
        });
        const [updatedSquat] = await exercisesOf(workoutId);
        expect(updatedSquat).toStrictEqual({
          exercise_slug: "walking-lunge",
          id: squat?.id,
          order: 1,
          sets: replaced.body.data.sets,
        });
      });

      it("refuses a finished Workout with 409, changing nothing", async () => {
        const workoutId = await startWorkout(owner);
        const [squat] = await exercisesOf(workoutId);
        await request(owner, "POST", `${base}/${workoutId}/finish`);

        const refused = await request(
          owner,
          "PUT",
          `${exercises}/${squat?.id}`,
          { exercise_slug: "walking-lunge" }
        );

        expect(refused.status).toBe(409);
        expect(refused.body.error.code).toBe(finished);
        const [unchangedSquat] = await exercisesOf(workoutId);
        expect(unchangedSquat).toStrictEqual(squat);
      });

      it("answers 404 for another User's and 400 for an unknown slug, changing nothing", async () => {
        const workoutId = await startWorkout(owner);
        const [squat] = await exercisesOf(workoutId);
        const path = `${exercises}/${squat?.id}`;

        const intruding = await request(intruder, "PUT", path, {
          exercise_slug: "walking-lunge",
        });

        const unknown = await request(owner, "PUT", path, {
          exercise_slug: "made-up-press",
        });

        expect(intruding.status).toBe(404);
        expect(unknown.status).toBe(400);
        expect(unknown.body.error.code).toBe("unknown_exercises");
        const [unchangedSquat] = await exercisesOf(workoutId);
        expect(unchangedSquat).toStrictEqual(squat);
      });
    });

    describe(`pOST ${exercises}/:id/sets`, () => {
      it("appends a logged set with the server's time and no targets", async () => {
        const workoutId = await startWorkout(owner);
        const [squat] = await exercisesOf(workoutId);
        assert.isDefined(squat);
        const before = Date.now();

        const added = await addSet(owner, squat.id);

        expect(added.status).toBe(201);
        expect(added.body).toStrictEqual({
          data: {
            id: expect.any(String),
            logged_at: expect.any(String),
            note: null,
            order: 2,
            reps_completed: 6,
            reps_recommended: null,
            rest_recommended: null,
            weight_completed: 102.5,
            weight_recommended: null,
            weight_unit: "kg",
          },
        });
        expect(Date.parse(added.body.data.logged_at)).toBeGreaterThan(
          before - 60_000
        );
        const { weight_unit: _unit, ...shown } = added.body.data;
        const [updatedSquat] = await exercisesOf(workoutId);
        expect(updatedSquat?.sets.at(-1)).toStrictEqual(shown);
      });

      it("gives concurrent adds distinct, consecutive orders", async () => {
        const workoutId = await startWorkout(owner);
        const [squat] = await exercisesOf(workoutId);
        assert.isDefined(squat);

        const added = await Promise.all(
          Array.from({ length: 4 }, () => addSet(owner, squat.id))
        );

        expect(added.map(({ status }) => status)).toStrictEqual([
          201, 201, 201, 201,
        ]);
        const [updatedSquat] = await exercisesOf(workoutId);
        expect(updatedSquat?.sets.map(({ order }) => order)).toStrictEqual([
          1, 2, 3, 4, 5,
        ]);
      });

      it("refuses a finished Workout with 409, writing nothing", async () => {
        const workoutId = await startWorkout(owner);
        const [squat] = await exercisesOf(workoutId);
        assert.isDefined(squat);
        await request(owner, "POST", `${base}/${workoutId}/finish`);

        const refused = await addSet(owner, squat.id);

        expect(refused.status).toBe(409);
        expect(refused.body.error.code).toBe(finished);
        const [unchangedSquat] = await exercisesOf(workoutId);
        expect(unchangedSquat?.sets).toHaveLength(1);
      });

      it("answers 404 for another User's and 400 for an out-of-bounds or unknown field, writing nothing", async () => {
        const workoutId = await startWorkout(owner);
        const [squat] = await exercisesOf(workoutId);
        assert.isDefined(squat);
        const { id } = squat;

        const intruding = await addSet(intruder, id);

        const outOfBounds = await addSet(owner, id, {
          reps_completed: 6,
          weight_completed: 102.555,
        });

        const unknownField = await addSet(owner, id, {
          reps_completed: 6,
          reps_recommended: 6,
          weight_completed: 100,
        });

        expect(intruding.status).toBe(404);
        expect(outOfBounds.status).toBe(400);
        expect(unknownField.status).toBe(400);
        const [unchangedSquat] = await exercisesOf(workoutId);
        expect(unchangedSquat?.sets).toHaveLength(1);
      });
    });

    describe(`dELETE ${setsPath}/:id`, () => {
      /** The squat with three sets: its planned one and two added, logged ones. */
      const startWithThreeSets = async () => {
        const workoutId = await startWorkout(owner);
        const [squat] = await exercisesOf(workoutId);
        assert.isDefined(squat);
        await addSet(owner, squat.id);
        await addSet(owner, squat.id);
        const [{ sets }] = await exercisesOf(workoutId);

        return { workoutId, sets, squatId: squat.id };
      };

      const removeSet = (userId: string, setId?: string) =>
        request(userId, "DELETE", `${setsPath}/${setId}`);

      it("removes the set, leaving a gap that a later add keeps", async () => {
        const { workoutId, sets, squatId } = await startWithThreeSets();

        const removed = await removeSet(owner, sets[1]?.id);

        expect(removed).toStrictEqual({ body: null, status: 204 });
        const [squat] = await exercisesOf(workoutId);
        expect(squat?.sets).toStrictEqual([sets[0], sets[2]]);
        await addSet(owner, squatId);
        const [added] = await exercisesOf(workoutId);
        expect(added?.sets.map(({ order }) => order)).toStrictEqual([1, 3, 4]);
      });

      it("keeps an Exercise whose last set is removed", async () => {
        const workoutId = await startWorkout(owner);
        const [squat] = await exercisesOf(workoutId);

        const removed = await removeSet(owner, squat?.sets[0]?.id);

        expect(removed.status).toBe(204);
        const [emptied] = await exercisesOf(workoutId);
        expect(emptied).toStrictEqual({ ...squat, sets: [] });
      });

      it("answers 204 for a repeat, an unknown id and another User's, which stays untouched", async () => {
        const { workoutId, sets } = await startWithThreeSets();
        await removeSet(owner, sets[0]?.id);

        const repeat = await removeSet(owner, sets[0]?.id);
        const unknown = await removeSet(owner, randomUUID());
        const intruding = await removeSet(intruder, sets[1]?.id);

        expect([repeat, unknown, intruding]).toStrictEqual([
          { body: null, status: 204 },
          { body: null, status: 204 },
          { body: null, status: 204 },
        ]);
        const [squat] = await exercisesOf(workoutId);
        expect(squat?.sets).toStrictEqual([sets[1], sets[2]]);
      });

      it("refuses a set of a finished Workout with 409, removing nothing", async () => {
        const { workoutId, sets } = await startWithThreeSets();
        await request(owner, "POST", `${base}/${workoutId}/finish`);

        const refused = await removeSet(owner, sets[0]?.id);

        expect(refused.status).toBe(409);
        expect(refused.body.error.code).toBe(finished);
        const [squat] = await exercisesOf(workoutId);
        expect(squat?.sets).toStrictEqual(sets);
      });
    });

    describe(`pUT ${setsPath}/:id/note`, () => {
      const NOTE = "Left shoulder clicked on rep 6";

      const setNote = (
        userId: string,
        setId: string | undefined,
        note: string
      ) =>
        request(userId, "PUT", `${setsPath}/${setId}/note`, {
          note,
        });

      /** A Workout whose squat has its planned set logged. */
      const startWithLoggedSet = async () => {
        const workoutId = await startWorkout(owner);
        const [squat] = await exercisesOf(workoutId);
        const setId = squat?.sets[0]?.id;

        const logged = await request(owner, "PATCH", `${setsPath}/${setId}`, {
          reps_completed: 8,
          weight_completed: 100,
        });

        assert.strictEqual(logged.status, 200);

        return {
          logged: logged.body.data,
          workoutId,
          setId,
          squatId: squat?.id,
        };
      };

      it("saves the note, changing nothing else, and reads it back with the set", async () => {
        const { logged, workoutId, setId } = await startWithLoggedSet();

        const saved = await setNote(owner, setId, `  ${NOTE}\nfeet high  `);

        expect(saved).toStrictEqual({
          body: { data: { ...logged, note: `${NOTE}\nfeet high` } },
          status: 200,
        });
        const { weight_unit: _unit, ...loggedSet } = logged;
        const [squat] = await exercisesOf(workoutId);
        expect(squat?.sets[0]).toStrictEqual({
          ...loggedSet,
          note: `${NOTE}\nfeet high`,
        });
      });

      it("answers the same for a repeat, and clears for blank text", async () => {
        const { setId } = await startWithLoggedSet();

        const first = await setNote(owner, setId, NOTE);
        const repeat = await setNote(owner, setId, NOTE);
        const cleared = await setNote(owner, setId, "   ");

        expect(repeat).toStrictEqual(first);
        expect(cleared.status).toBe(200);
        expect(cleared.body.data.note).toBeNull();
      });

      it("keeps the note through a reps edit and an Exercise replacement", async () => {
        const { workoutId, setId, squatId } = await startWithLoggedSet();
        await setNote(owner, setId, NOTE);

        await request(owner, "PATCH", `${setsPath}/${setId}`, {
          reps_completed: 10,
          weight_completed: 95,
        });
        await request(owner, "PUT", `${exercises}/${squatId}`, {
          exercise_slug: "walking-lunge",
        });

        const [lunge] = await exercisesOf(workoutId);
        expect(lunge?.exercise_slug).toBe("walking-lunge");
        expect(lunge?.sets[0]).toMatchObject({
          note: NOTE,
          reps_completed: 10,
          weight_completed: 95,
        });
      });

      it("works on a finished Workout, its finish time unchanged", async () => {
        const { workoutId, setId } = await startWithLoggedSet();

        const finish = await request(
          owner,
          "POST",
          `${base}/${workoutId}/finish`
        );

        const saved = await setNote(owner, setId, NOTE);

        expect(saved.status).toBe(200);

        const { body } = await request(owner, "GET", `${base}/${workoutId}`);

        expect(body.data.finished_at).toBe(finish.body.data.finished_at);
        expect(body.data.exercises[0].sets[0].note).toBe(NOTE);
      });

      it("refuses an unlogged set with 409 and another User's with 404, writing nothing", async () => {
        const { workoutId, setId } = await startWithLoggedSet();
        const [, deadlift] = await exercisesOf(workoutId);

        const unlogged = await setNote(owner, deadlift?.sets[0]?.id, NOTE);
        const intruding = await setNote(intruder, setId, NOTE);
        const unknown = await setNote(owner, randomUUID(), NOTE);

        expect(unlogged.status).toBe(409);
        expect(unlogged.body.error.code).toBe("set_not_logged");
        expect([intruding.status, unknown.status]).toStrictEqual([404, 404]);
        const unchanged = await exercisesOf(workoutId);
        expect(
          unchanged.flatMap(({ sets }) => sets.map(({ note }) => note))
        ).toStrictEqual([null, null]);
      });

      it("refuses a note over the limit with 400, writing nothing", async () => {
        const { workoutId, setId } = await startWithLoggedSet();

        const refused = await setNote(owner, setId, "a".repeat(501));

        expect(refused.status).toBe(400);
        expect(refused.body.error.code).toBe("invalid_request");
        const [squat] = await exercisesOf(workoutId);
        expect(squat?.sets[0]?.note).toBeNull();
      });
    });
  }
);
