import { randomBytes } from "node:crypto";

import {
  plans,
  profiles,
  withService,
  workoutExerciseSets,
  workoutExercises,
  workouts,
  routines,
} from "@fitme/db";
import { deleteTestUsers } from "@fitme/services/delete-test-users";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createApp } from "../src/create-app.js";
import { createServicesFromEnv } from "../src/services.js";
import { clerk, signedInAs } from "../src/test/harness.js";
import { workoutPaths } from "../src/test/workout-paths.js";

/**
 * The Exercise history read with the real services facade, through `asUser` on
 * the local stack's pooler, as made-up Clerk-style User ids with test-signed
 * session tokens, once per family of paths over the same rows.
 */
const app = createApp({
  clerkJwtKey: clerk.jwtKey,
  createServices: createServicesFromEnv,
  identifyUser: () => {},
  reportError: Promise.reject.bind(Promise),
});

const runId = randomBytes(8).toString("hex");
const owner = `user_apiExHistOwner${runId}`;
const intruder = `user_apiExHistIntruder${runId}`;
const pullUpSlug = `test-api-hist-pull-up-${runId}`;
const otherSlug = `test-api-hist-other-${runId}`;

/** One set to seed: its logged reps (`null` = never logged), weight and note. */
interface SeedSet {
  note?: string;
  reps: number | null;
  weight: number | null;
}

interface Seeded {
  /** The Workout Exercise ids, oldest Workout first. */
  bodyweightExerciseId: string;
  bodyweightWorkoutId: string;
  intruderExerciseId: string;
  intruderWorkoutId: string;
  loggedExerciseId: string;
  loggedWorkoutId: string;
  newestExerciseId: string;
  newestWorkoutId: string;
  unloggedWorkoutId: string;
}

/** A Workout of `userId` with one entry of `slug` holding `sets`. */
const seedWorkout = async (
  tx: Parameters<Parameters<typeof withService>[0]>[0],
  {
    planId,
    sets,
    slug,
    startedAt,
    userId,
    routineId,
  }: {
    planId: string | null;
    sets: SeedSet[];
    slug: string;
    startedAt: string;
    userId: string;
    routineId: string | null;
  }
) => {
  const [workout] = await tx
    .insert(workouts)
    .values({
      finishedAt: startedAt,
      planId,
      startedAt,
      userId,
      routineId,
    })
    .returning({ id: workouts.id });

  const [exercise] = await tx
    .insert(workoutExercises)
    .values({ exerciseSlug: slug, order: 1, workoutId: workout.id })
    .returning({ id: workoutExercises.id });

  if (sets.length > 0) {
    // inserted out of order, so the read must sort by `order`
    await tx.insert(workoutExerciseSets).values(
      sets
        .map(({ note, reps, weight }, index) => ({
          loggedAt: reps === null ? null : startedAt,
          note: note ?? null,
          order: index + 1,
          repsCompleted: reps,
          repsRecommended: 10,
          restRecommended: 90,
          weightCompleted: weight === null ? null : String(weight),
          weightRecommended: "45.00",
          workoutExerciseId: exercise.id,
        }))
        .toReversed()
    );
  }

  return { exerciseId: exercise.id, workoutId: workout.id };
};

const seed = (): Promise<Seeded> =>
  withService(async (tx) => {
    // us: the owner's weights are in lbs; the intruder has no Profile.
    await tx.insert(profiles).values({
      age: 41,
      gender: "male",
      height: "70",
      measurementSystem: "us",
      userId: owner,
      weight: "180",
    });

    const [plan] = await tx
      .insert(plans)
      .values({
        frequency: 3,
        goal: "general",
        name: "History plan",
        place: "gym",
        userId: owner,
      })
      .returning({ id: plans.id });

    const [routine] = await tx
      .insert(routines)
      .values({ description: "A", name: "Day A", order: 1, planId: plan.id })
      .returning({ id: routines.id });

    const seedOwner = (startedAt: string, sets: SeedSet[], slug = pullUpSlug) =>
      seedWorkout(tx, {
        planId: plan.id,
        sets,
        slug,
        startedAt,
        userId: owner,
        routineId: routine.id,
      });

    // one logged set with a weight, one never logged
    const logged = await seedOwner("2026-10-01T10:00:00Z", [
      { reps: 8, weight: 45 },
      { reps: null, weight: null },
    ]);

    // bodyweight: logged reps, no weight
    const bodyweight = await seedOwner("2026-10-02T10:00:00Z", [
      { reps: 12, weight: null },
    ]);

    const newest = await seedOwner("2026-10-03T10:00:00Z", [
      { note: "Grip slipped on rep 5", reps: 6, weight: 50 },
    ]);

    // nothing logged at all: left out of the page and the total
    const unlogged = await seedOwner("2026-10-04T10:00:00Z", [
      { reps: null, weight: null },
    ]);

    // another Exercise of the owner's, never in this history
    await seedOwner(
      "2026-10-05T10:00:00Z",
      [{ reps: 5, weight: 95 }],
      otherSlug
    );

    const theirs = await seedWorkout(tx, {
      planId: null,
      sets: [{ reps: 20, weight: 200 }],
      slug: pullUpSlug,
      startedAt: "2026-10-06T10:00:00Z",
      userId: intruder,
      routineId: null,
    });

    return {
      bodyweightExerciseId: bodyweight.exerciseId,
      bodyweightWorkoutId: bodyweight.workoutId,
      intruderExerciseId: theirs.exerciseId,
      intruderWorkoutId: theirs.workoutId,
      loggedExerciseId: logged.exerciseId,
      loggedWorkoutId: logged.workoutId,
      newestExerciseId: newest.exerciseId,
      newestWorkoutId: newest.workoutId,
      unloggedWorkoutId: unlogged.workoutId,
    };
  });

let seeded: Seeded;

describe("the Exercise history against the local stack", () => {
  beforeAll(async () => {
    seeded = await seed();
  });

  afterAll(async () => {
    await deleteTestUsers([owner, intruder]);
  });

  describe.each(workoutPaths)(
    "gET $exercises",
    ({ exercises, historyField }) => {
      /** The status and body of the Exercise history as `userId`. */
      const historyAs = async (userId: string, query: string) => {
        const response = await app.request(`${exercises}?${query}`, {
          headers: signedInAs(userId),
        });

        return { body: await response.json(), status: response.status };
      };

      const ownerHistory = (extra = "") =>
        historyAs(owner, `exercise_slug=${pullUpSlug}${extra}`);

      /** The Workout ids a page's entries carry, under the family's field. */
      const workoutIdsOf = (body: { data: Record<string, { id: string }>[] }) =>
        body.data.map((entry) => entry[historyField]?.id);

      it("lists the entries newest first, with the targets and the User's weight unit", async () => {
        await expect(ownerHistory()).resolves.toStrictEqual({
          body: {
            data: [
              {
                id: seeded.newestExerciseId,
                [historyField]: {
                  finished_at: "2026-10-03T10:00:00+00:00",
                  id: seeded.newestWorkoutId,
                  started_at: "2026-10-03T10:00:00+00:00",
                },
                sets: [
                  {
                    id: expect.any(String),
                    note: "Grip slipped on rep 5",
                    order: 1,
                    reps_completed: 6,
                    reps_recommended: 10,
                    weight_completed: 50,
                    weight_recommended: 45,
                  },
                ],
              },
              {
                id: seeded.bodyweightExerciseId,
                [historyField]: {
                  finished_at: "2026-10-02T10:00:00+00:00",
                  id: seeded.bodyweightWorkoutId,
                  started_at: "2026-10-02T10:00:00+00:00",
                },
                // a bodyweight set: logged reps, no weight
                sets: [
                  {
                    id: expect.any(String),
                    note: null,
                    order: 1,
                    reps_completed: 12,
                    reps_recommended: 10,
                    weight_completed: null,
                    weight_recommended: 45,
                  },
                ],
              },
              {
                id: seeded.loggedExerciseId,
                [historyField]: {
                  finished_at: "2026-10-01T10:00:00+00:00",
                  id: seeded.loggedWorkoutId,
                  started_at: "2026-10-01T10:00:00+00:00",
                },
                // the second set was never logged: left out
                sets: [
                  expect.objectContaining({ order: 1, reps_completed: 8 }),
                ],
              },
            ],
            hasMore: false,
            total: 3,
            // the owner's Profile is us, so their weights are in lbs
            weight_unit: "lbs",
          },
          status: 200,
        });
      });

      it("leaves out the Workout where nothing was logged", async () => {
        const { body } = await ownerHistory();

        expect(workoutIdsOf(body)).not.toContain(seeded.unloggedWorkoutId);
      });

      it("pages the entries, with the total across every page", async () => {
        const first = await ownerHistory("&limit=2");
        const second = await ownerHistory("&limit=2&offset=2");

        expect(first.body).toMatchObject({ hasMore: true, total: 3 });
        expect(
          first.body.data.map((entry: { id: string }) => entry.id)
        ).toStrictEqual([seeded.newestExerciseId, seeded.bodyweightExerciseId]);
        expect(second.body).toMatchObject({ hasMore: false, total: 3 });
        expect(
          second.body.data.map((entry: { id: string }) => entry.id)
        ).toStrictEqual([seeded.loggedExerciseId]);
      });

      it("answers an empty page past the end, and for an Exercise the User never did", async () => {
        const pastEnd = await ownerHistory("&offset=10");

        expect(pastEnd.body).toStrictEqual({
          data: [],
          hasMore: false,
          total: 3,
          weight_unit: "lbs",
        });

        const neverDone = await historyAs(
          owner,
          `exercise_slug=never-done-${runId}`
        );

        expect(neverDone.body).toStrictEqual({
          data: [],
          hasMore: false,
          total: 0,
          weight_unit: "lbs",
        });
      });

      it("never shows another User's rows, each User seeing only their own", async () => {
        await expect(
          historyAs(intruder, `exercise_slug=${pullUpSlug}`)
        ).resolves.toStrictEqual({
          body: {
            data: [
              expect.objectContaining({
                id: seeded.intruderExerciseId,
                [historyField]: expect.objectContaining({
                  id: seeded.intruderWorkoutId,
                }),
              }),
            ],
            hasMore: false,
            total: 1,
            // no Profile: metric, so kg
            weight_unit: "kg",
          },
          status: 200,
        });
        const { body } = await ownerHistory();
        expect(workoutIdsOf(body)).not.toContain(seeded.intruderWorkoutId);
      });
    }
  );
});
