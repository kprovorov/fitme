import { randomBytes } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

import {
  plans,
  profiles,
  withService,
  workoutExerciseSets,
  workoutExercises,
  workouts,
  routines,
} from "@fitme/db";
import {
  deleteTestUsers,
  withUserTablesLocked,
} from "@fitme/services/delete-test-users";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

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
 * A write racing an account deletion queues behind it instead of
 * deadlocking: deleteUserData holds its table locks and then deletes the
 * Profile row, which a write share-locks for its weight unit. So a write must
 * take its table locks before that row lock, never after.
 */
const app = createApp({
  clerkJwtKey: clerk.jwtKey,
  createServices: createServicesFromEnv,
  exerciseLibrary: switchableLibrary([libraryExercise("barbell-back-squat")], {
    reportError: Promise.reject.bind(Promise),
  }).exerciseLibrary,
  identifyUser: () => {},
  reportError: Promise.reject.bind(Promise),
});

const user = `user_apiLocks${randomBytes(16).toString("hex")}`;
const POLL_MS = 50;
const WAIT_LIMIT_MS = 5000;

let routineId: string;
let loggedSetId: string;

/** Resolves once some backend waits on a lock it hasn't been granted. */
const lockWaitSeen = async (
  deadline = Date.now() + WAIT_LIMIT_MS
): Promise<void> => {
  if (Date.now() >= deadline) {
    throw new Error("The request never waited on a lock");
  }

  const { rows } = await withService((tx) =>
    tx.execute(sql`select 1 from pg_locks where not granted limit 1`)
  );

  if (rows.length > 0) {
    return;
  }

  await delay(POLL_MS);

  await lockWaitSeen(deadline);
};

const createProfile = () =>
  withService((tx) =>
    tx.insert(profiles).values({
      age: 30,
      gender: "male",
      height: "180",
      measurementSystem: "metric",
      userId: user,
      weight: "80",
    })
  );

/**
 * What a write answers when it's sent while an account deletion holds every
 * User table, which then deletes the Profile row: a deadlock there if the
 * write share-locked that row before asking for a table lock.
 */
const writeDuringDeletion = async (
  method: string,
  path: string,
  body?: Record<string, string>
) => {
  await createProfile();

  let started: Promise<Response> | undefined;
  // deleteUserData's first step: every User table, in its order.
  await withUserTablesLocked(async (tx) => {
    started = Promise.resolve(
      app.request(path, {
        body: body && JSON.stringify(body),
        headers: {
          ...signedInAs(user),
          ...(body && { "content-type": "application/json" }),
        },
        method,
      })
    );
    await lockWaitSeen();
    await tx.delete(profiles).where(eq(profiles.userId, user));
  });

  if (!started) {
    throw new Error("The request was never sent");
  }

  const response = await started;
  const text = await response.text();

  return { body: text ? JSON.parse(text) : null, status: response.status };
};

describe("a write racing an account deletion against the local stack", () => {
  beforeAll(async () => {
    await withService(async (tx) => {
      const [plan] = await tx
        .insert(plans)
        .values({
          frequency: 3,
          goal: "general",
          name: "Locks plan",
          place: "gym",
          userId: user,
        })
        .returning({ id: plans.id });

      const [routine] = await tx
        .insert(routines)
        .values({ description: "A", name: "Day A", order: 1, planId: plan.id })
        .returning({ id: routines.id });

      routineId = routine.id;

      // A finished Workout with one logged set, for the note write.
      const [workout] = await tx
        .insert(workouts)
        .values({
          finishedAt: "2026-10-01T11:00:00Z",
          startedAt: "2026-10-01T10:00:00Z",
          userId: user,
        })
        .returning({ id: workouts.id });

      const [exercise] = await tx
        .insert(workoutExercises)
        .values({
          exerciseSlug: "barbell-back-squat",
          order: 1,
          workoutId: workout.id,
        })
        .returning({ id: workoutExercises.id });

      const [set] = await tx
        .insert(workoutExerciseSets)
        .values({
          loggedAt: "2026-10-01T10:05:00Z",
          order: 1,
          repsCompleted: 8,
          weightCompleted: "80",
          workoutExerciseId: exercise.id,
        })
        .returning({ id: workoutExerciseSets.id });

      loggedSetId = set.id;
    });
  });

  afterAll(async () => {
    await deleteTestUsers([user]);
  });

  // The Profile is gone by the time a write goes on, so weights are in kg.
  it.each(workoutPaths)(
    "waits for the deletion's table locks before locking the Profile row on every write under $base",
    async ({ base }) => {
      const started = await writeDuringDeletion("POST", base, {
        routine_id: routineId,
      });

      const workout = `${base}/${started.body.data.id}`;

      const added = await writeDuringDeletion("POST", `${workout}/exercises`, {
        exercise_slug: "barbell-back-squat",
      });

      const finished = await writeDuringDeletion("POST", `${workout}/finish`);

      const applied = await writeDuringDeletion(
        "POST",
        `${workout}/plan-update`
      );

      const deleted = await writeDuringDeletion("DELETE", workout);

      const inKg = { data: { weight_unit: "kg" } };

      expect({ added, applied, deleted, finished, started }).toMatchObject({
        added: { body: inKg, status: 201 },
        applied: { body: inKg, status: 200 },
        deleted: { body: null, status: 204 },
        finished: { body: { ...inKg, already_finished: false }, status: 200 },
        started: { body: inKg, status: 201 },
      });
    }
  );

  it.each(workoutPaths)(
    "waits for them before locking the Profile row when it sets a note under $sets",
    async ({ sets }) => {
      const { body, status } = await writeDuringDeletion(
        "PUT",
        `${sets}/${loggedSetId}/note`,
        { note: "Felt heavy" }
      );

      expect(status).toBe(200);
      expect(body.data).toMatchObject({
        note: "Felt heavy",
        weight_unit: "kg",
      });
    }
  );
});
