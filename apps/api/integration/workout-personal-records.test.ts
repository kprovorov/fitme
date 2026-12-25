import { randomBytes } from "node:crypto";

import {
  plans,
  profiles,
  withService,
  workoutExerciseSets,
  workoutExercises,
  routineExercises,
  workouts,
  routines,
} from "@fitme/db";
import type { Transaction } from "@fitme/db";
import { deleteTestUsers } from "@fitme/services/delete-test-users";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createApp } from "../src/create-app.js";
import { createServicesFromEnv } from "../src/services.js";
import { clerk, signedInAs } from "../src/test/harness.js";
import { workoutPaths } from "../src/test/workout-paths.js";

/**
 * A Workout in full carries the Personal records it earned (ADR 0015)
 * on the read, the start and the finish, with the real services facade
 * through `asUser` on the local stack's pooler.
 */
const app = createApp({
  clerkJwtKey: clerk.jwtKey,
  createServices: createServicesFromEnv,
  identifyUser: () => {},
  reportError: Promise.reject.bind(Promise),
});

const runId = randomBytes(8).toString("hex");

/** Fresh Users per family of paths: its tests change what's seeded. */
let owner = "";
let intruder = "";
let newcomer = "";

/** The family of paths the tests go through. */
let base = "";

const slug = (name: string) => `test-api-pr-${name}-${runId}`;
const bench = slug("bench");
const pullUp = slug("pull-up");
const squat = slug("squat");

/** A logged set: weight (`null` for none) and reps. */
type SeedSet = [weight: string | null, reps: number];

/** One of `userId`'s Workouts, its Exercises in the order given. */
const seedWorkout = async (
  tx: Transaction,
  {
    exercises,
    finished,
    startedAt,
    userId,
  }: {
    exercises: [exerciseSlug: string, sets: SeedSet[]][];
    finished: boolean;
    startedAt: string;
    userId: string;
  }
) => {
  const [workout] = await tx
    .insert(workouts)
    .values({ finishedAt: finished ? startedAt : null, startedAt, userId })
    .returning({ id: workouts.id });

  // One statement each: RETURNING keeps the VALUES order.
  const inserted = await tx
    .insert(workoutExercises)
    .values(
      exercises.map(([exerciseSlug], index) => ({
        exerciseSlug,
        order: index + 1,
        workoutId: workout.id,
      }))
    )
    .returning({ id: workoutExercises.id });

  await tx.insert(workoutExerciseSets).values(
    exercises.flatMap(([, sets], index) =>
      sets.map(([weight, reps], setIndex) => ({
        loggedAt: startedAt,
        order: setIndex + 1,
        repsCompleted: reps,
        repsRecommended: reps,
        weightCompleted: weight,
        weightRecommended: weight,
        workoutExerciseId: inserted[index].id,
      }))
    )
  );

  return workout.id;
};

interface Seeded {
  /** The owner's open Workout, set to earn two records. */
  ownerOpenId: string;
  /** The intruder's open Workout, set to earn one record. */
  intruderOpenId: string;
  /** The newcomer's first Workout ever, open. */
  newcomerOpenId: string;
  /** A Routine of the owner's, to start. */
  ownerRoutineId: string;
}

let seeded: Seeded;

const seed = (): Promise<Seeded> =>
  withService(async (tx) => {
    // us: the owner's weights are in lbs until the conversion test.
    await tx.insert(profiles).values({
      age: 35,
      gender: "female",
      height: "66",
      measurementSystem: "us",
      userId: owner,
      weight: "150",
    });

    // The owner's earlier results: the bar every record is measured against.
    await seedWorkout(tx, {
      exercises: [
        [bench, [["100", 8]]],
        [pullUp, [["0", 8]]],
      ],
      finished: true,
      startedAt: "2026-09-01T10:00:00Z",
      userId: owner,
    });

    const ownerOpenId = await seedWorkout(tx, {
      exercises: [
        // A higher weight: a `weight` record.
        [bench, [["220.46", 6]]],
        // More reps at bodyweight: a `reps` record.
        [pullUp, [["0", 12]]],
        // Never done before: the baseline, no record.
        [squat, [["135", 5]]],
      ],
      finished: false,
      startedAt: "2026-09-10T10:00:00Z",
      userId: owner,
    });

    // The intruder beats the owner's numbers, in their own workouts.
    await seedWorkout(tx, {
      exercises: [[squat, [["50", 5]]]],
      finished: true,
      startedAt: "2026-09-01T10:00:00Z",
      userId: intruder,
    });

    const intruderOpenId = await seedWorkout(tx, {
      exercises: [[squat, [["500", 5]]]],
      finished: false,
      startedAt: "2026-09-10T10:00:00Z",
      userId: intruder,
    });

    const newcomerOpenId = await seedWorkout(tx, {
      exercises: [[bench, [["60", 10]]]],
      finished: false,
      startedAt: "2026-09-10T10:00:00Z",
      userId: newcomer,
    });

    const [plan] = await tx
      .insert(plans)
      .values({ frequency: 3, name: "Records plan", userId: owner })
      .returning({ id: plans.id });

    const [routine] = await tx
      .insert(routines)
      .values({ description: "", name: "Push", order: 1, planId: plan.id })
      .returning({ id: routines.id });

    await tx
      .insert(routineExercises)
      .values({ exerciseSlug: bench, order: 1, routineId: routine.id });

    return {
      intruderOpenId,
      newcomerOpenId,
      ownerOpenId,
      ownerRoutineId: routine.id,
    };
  });

/** The status and body of a request as `userId`. */
const requestAs = async (
  userId: string,
  path: string,
  init: RequestInit = {}
) => {
  const response = await app.request(path, {
    ...init,
    headers: {
      ...signedInAs(userId),
      "content-type": "application/json",
    },
  });

  return { body: await response.json(), status: response.status };
};

const read = (userId: string, workoutId: string) =>
  requestAs(userId, `${base}/${workoutId}`);

const finish = (userId: string, workoutId: string) =>
  requestAs(userId, `${base}/${workoutId}/finish`, {
    method: "POST",
  });

/** The owner's records, in lbs, ordered by slug (bench before pull-up). */
const ownerRecordsInLbs = [
  { exercise_slug: bench, kind: "weight", reps: 6, weight: 220.46 },
  { exercise_slug: pullUp, kind: "reps", reps: 12, weight: 0 },
];

describe.each(workoutPaths)(
  "a Workout's Personal records through $base against the local stack",
  (paths) => {
    beforeAll(async () => {
      ({ base } = paths);
      const familyId = randomBytes(8).toString("hex");
      owner = `user_apiPrOwner${familyId}`;
      intruder = `user_apiPrIntruder${familyId}`;
      newcomer = `user_apiPrNewcomer${familyId}`;
      seeded = await seed();
    });

    afterAll(async () => {
      await deleteTestUsers([owner, intruder, newcomer]);
    });

    it("answers an empty list for an open Workout", async () => {
      const { body, status } = await read(owner, seeded.ownerOpenId);

      expect(status).toBe(200);
      expect(body.data.status).toBe("in_progress");
      expect(body.data.personal_records).toStrictEqual([]);
    });

    it("answers the records the finish awarded on the finish answer, in the answer's weight unit", async () => {
      const { body, status } = await finish(owner, seeded.ownerOpenId);

      expect(status).toBe(200);
      expect(body).toMatchObject({ already_finished: false });
      expect(body.data.weight_unit).toBe("lbs");
      expect(body.data.personal_records).toStrictEqual(ownerRecordsInLbs);
    });

    it("answers the same records on a later read", async () => {
      const { body } = await read(owner, seeded.ownerOpenId);

      expect(body.data.status).toBe("finished");
      expect(body.data.personal_records).toStrictEqual(ownerRecordsInLbs);
    });

    it("answers the same records on a repeated finish", async () => {
      const { body, status } = await finish(owner, seeded.ownerOpenId);

      expect(status).toBe(200);
      expect(body).toMatchObject({ already_finished: true });
      expect(body.data.personal_records).toStrictEqual(ownerRecordsInLbs);
    });

    it("answers an empty list for a first Workout ever, the baseline", async () => {
      const { body, status } = await finish(newcomer, seeded.newcomerOpenId);

      expect(status).toBe(200);
      expect(body.data.personal_records).toStrictEqual([]);
      await expect(
        read(newcomer, seeded.newcomerOpenId)
      ).resolves.toMatchObject({
        body: { data: { personal_records: [] } },
      });
    });

    it("never answers another User's records", async () => {
      const finished = await finish(intruder, seeded.intruderOpenId);

      // The intruder's own workout carries only their record...
      expect(finished.body.data.personal_records).toStrictEqual([
        { exercise_slug: squat, kind: "weight", reps: 5, weight: 500 },
      ]);
      // ...the owner's carries none of theirs...
      await expect(read(owner, seeded.ownerOpenId)).resolves.toMatchObject({
        body: { data: { personal_records: ownerRecordsInLbs } },
      });
      // ...and neither reads the other's workout.
      await expect(read(intruder, seeded.ownerOpenId)).resolves.toMatchObject({
        status: 404,
      });
      await expect(finish(owner, seeded.intruderOpenId)).resolves.toMatchObject(
        {
          status: 404,
        }
      );
    });

    it("answers an empty list when starting a Workout", async () => {
      const started = await requestAs(owner, base, {
        body: JSON.stringify({ routine_id: seeded.ownerRoutineId }),
        method: "POST",
      });

      expect(started.status).toBe(201);
      expect(started.body.data.personal_records).toStrictEqual([]);

      // Discarded, so the conversion below reads only finished workouts.
      const discarded = await app.request(`${base}/${started.body.data.id}`, {
        headers: signedInAs(owner),
        method: "DELETE",
      });

      expect(discarded.status).toBe(204);
    });

    // Last: it converts every stored weight of the owner.
    it("answers the weights in the read's unit after a measurement system change", async () => {
      const changed = await requestAs(owner, "/v1/profile", {
        body: JSON.stringify({ measurement_system: "metric" }),
        method: "PATCH",
      });

      expect(changed.status).toBe(200);

      const { body } = await read(owner, seeded.ownerOpenId);

      expect(body.data.weight_unit).toBe("kg");
      expect(body.data.personal_records).toStrictEqual(
        ownerRecordsInLbs.map((record) =>
          record.exercise_slug === bench ? { ...record, weight: 100 } : record
        )
      );
    });
  }
);
