import { randomBytes } from "node:crypto";

import {
  plans,
  profiles,
  withService,
  workoutSessionExerciseSets,
  workoutSessionExercises,
  workoutExercises,
  workoutSessions,
  workouts,
} from "@fitme/db";
import type { Transaction } from "@fitme/db";
import { deleteTestUsers } from "@fitme/services/delete-test-users";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createApp } from "../src/create-app.js";
import { createServicesFromEnv } from "../src/services.js";
import { clerk, signedInAs } from "../src/test/harness.js";

/**
 * A Workout Session in full carries the Personal records it earned (ADR 0015)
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
const owner = `user_apiPrOwner${runId}`;
const intruder = `user_apiPrIntruder${runId}`;
const newcomer = `user_apiPrNewcomer${runId}`;

const slug = (name: string) => `test-api-pr-${name}-${runId}`;
const bench = slug("bench");
const pullUp = slug("pull-up");
const squat = slug("squat");

/** A logged set: weight (`null` for none) and reps. */
type SeedSet = [weight: string | null, reps: number];

/** One of `userId`'s Workout Sessions, its Exercises in the order given. */
const seedSession = async (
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
  const [session] = await tx
    .insert(workoutSessions)
    .values({ finishedAt: finished ? startedAt : null, startedAt, userId })
    .returning({ id: workoutSessions.id });

  // One statement each: RETURNING keeps the VALUES order.
  const sessionExercises = await tx
    .insert(workoutSessionExercises)
    .values(
      exercises.map(([exerciseSlug], index) => ({
        exerciseSlug,
        order: index + 1,
        workoutSessionId: session.id,
      }))
    )
    .returning({ id: workoutSessionExercises.id });

  await tx.insert(workoutSessionExerciseSets).values(
    exercises.flatMap(([, sets], index) =>
      sets.map(([weight, reps], setIndex) => ({
        loggedAt: startedAt,
        order: setIndex + 1,
        repsCompleted: reps,
        repsRecommended: reps,
        weightCompleted: weight,
        weightRecommended: weight,
        workoutSessionExerciseId: sessionExercises[index].id,
      }))
    )
  );

  return session.id;
};

interface Seeded {
  /** The owner's open Workout Session, set to earn two records. */
  ownerOpenId: string;
  /** The intruder's open Workout Session, set to earn one record. */
  intruderOpenId: string;
  /** The newcomer's first Workout Session ever, open. */
  newcomerOpenId: string;
  /** A Workout of the owner's, to start. */
  ownerWorkoutId: string;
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
    await seedSession(tx, {
      exercises: [
        [bench, [["100", 8]]],
        [pullUp, [["0", 8]]],
      ],
      finished: true,
      startedAt: "2026-09-01T10:00:00Z",
      userId: owner,
    });

    const ownerOpenId = await seedSession(tx, {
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

    // The intruder beats the owner's numbers, in their own sessions.
    await seedSession(tx, {
      exercises: [[squat, [["50", 5]]]],
      finished: true,
      startedAt: "2026-09-01T10:00:00Z",
      userId: intruder,
    });

    const intruderOpenId = await seedSession(tx, {
      exercises: [[squat, [["500", 5]]]],
      finished: false,
      startedAt: "2026-09-10T10:00:00Z",
      userId: intruder,
    });

    const newcomerOpenId = await seedSession(tx, {
      exercises: [[bench, [["60", 10]]]],
      finished: false,
      startedAt: "2026-09-10T10:00:00Z",
      userId: newcomer,
    });

    const [plan] = await tx
      .insert(plans)
      .values({ frequency: 3, name: "Records plan", userId: owner })
      .returning({ id: plans.id });

    const [workout] = await tx
      .insert(workouts)
      .values({ description: "", name: "Push", order: 1, planId: plan.id })
      .returning({ id: workouts.id });

    await tx
      .insert(workoutExercises)
      .values({ exerciseSlug: bench, order: 1, workoutId: workout.id });

    return {
      intruderOpenId,
      newcomerOpenId,
      ownerOpenId,
      ownerWorkoutId: workout.id,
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

const read = (userId: string, sessionId: string) =>
  requestAs(userId, `/v1/workout-sessions/${sessionId}`);

const finish = (userId: string, sessionId: string) =>
  requestAs(userId, `/v1/workout-sessions/${sessionId}/finish`, {
    method: "POST",
  });

/** The owner's records, in lbs, ordered by slug. */
const ownerRecordsInLbs = () =>
  [
    { exercise_slug: bench, kind: "weight", reps: 6, weight: 220.46 },
    { exercise_slug: pullUp, kind: "reps", reps: 12, weight: 0 },
  ].toSorted((a, b) => a.exercise_slug.localeCompare(b.exercise_slug));

describe("a Workout Session's Personal records against the local stack", () => {
  beforeAll(async () => {
    seeded = await seed();
  });

  afterAll(async () => {
    await deleteTestUsers([owner, intruder, newcomer]);
  });

  it("answers an empty list for an open Workout Session", async () => {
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
    expect(body.data.personal_records).toStrictEqual(ownerRecordsInLbs());
  });

  it("answers the same records on a later read", async () => {
    const { body } = await read(owner, seeded.ownerOpenId);

    expect(body.data.status).toBe("finished");
    expect(body.data.personal_records).toStrictEqual(ownerRecordsInLbs());
  });

  it("answers the same records on a repeated finish", async () => {
    const { body, status } = await finish(owner, seeded.ownerOpenId);

    expect(status).toBe(200);
    expect(body).toMatchObject({ already_finished: true });
    expect(body.data.personal_records).toStrictEqual(ownerRecordsInLbs());
  });

  it("answers an empty list for a first Workout Session ever, the baseline", async () => {
    const { body, status } = await finish(newcomer, seeded.newcomerOpenId);

    expect(status).toBe(200);
    expect(body.data.personal_records).toStrictEqual([]);
    await expect(read(newcomer, seeded.newcomerOpenId)).resolves.toMatchObject({
      body: { data: { personal_records: [] } },
    });
  });

  it("never answers another User's records", async () => {
    const finished = await finish(intruder, seeded.intruderOpenId);

    // The intruder's own session carries only their record...
    expect(finished.body.data.personal_records).toStrictEqual([
      { exercise_slug: squat, kind: "weight", reps: 5, weight: 500 },
    ]);
    // ...the owner's carries none of theirs...
    await expect(read(owner, seeded.ownerOpenId)).resolves.toMatchObject({
      body: { data: { personal_records: ownerRecordsInLbs() } },
    });
    // ...and neither reads the other's session.
    await expect(read(intruder, seeded.ownerOpenId)).resolves.toMatchObject({
      status: 404,
    });
    await expect(finish(owner, seeded.intruderOpenId)).resolves.toMatchObject({
      status: 404,
    });
  });

  it("answers an empty list when starting a Workout Session", async () => {
    const started = await requestAs(owner, "/v1/workout-sessions", {
      body: JSON.stringify({ workout_id: seeded.ownerWorkoutId }),
      method: "POST",
    });

    expect(started.status).toBe(201);
    expect(started.body.data.personal_records).toStrictEqual([]);

    // Discarded, so the conversion below reads only finished sessions.
    const discarded = await app.request(
      `/v1/workout-sessions/${started.body.data.id}`,
      { headers: signedInAs(owner), method: "DELETE" }
    );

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
      ownerRecordsInLbs().map((record) =>
        record.exercise_slug === bench ? { ...record, weight: 100 } : record
      )
    );
  });
});
