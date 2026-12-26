/// <reference lib="es2023.array" />

import { randomUUID } from "node:crypto";

import {
  asUser,
  plans,
  withService,
  workoutExerciseSets,
  workoutExercises,
  workouts,
  routines,
} from "@fitme/db";
import { inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { getExerciseHistory } from "../src/exercise-history";
import { deleteTestUsers } from "./delete-test-users";

/**
 * The Exercise history service through asUser, against a local Supabase stack
 * via the Supavisor pooler as the fitme login. Made-up Clerk-style User ids
 * and Exercise slugs, unique per run.
 */

const runId = randomUUID().replaceAll("-", "").slice(0, 12);
const owner = `user_svcExOwner${runId}`;
const intruder = `user_svcExIntruder${runId}`;
const midWorkout = `user_svcExMidWorkout${runId}`;
const alphaSlug = `alpha-${runId}`;

/** One set to seed: its logged reps (`null` = never logged) and weight. */
interface SeedSet {
  loggedAt?: string;
  reps: number | null;
  weight: number | null;
}

interface SeededWorkout {
  planId: string;
  workoutExerciseId: string;
  workoutId: string;
  routineId: string;
}

/**
 * A Plan with one Routine and a Workout of it, holding one entry of
 * `alphaSlug` with the given sets, each with targets (8 reps at 70). It's
 * finished as it starts, or still open with `finishedAt` `null`.
 */
const seedWorkout = async (
  userId: string,
  startedAt: string,
  sets: SeedSet[],
  finishedAt: string | null = startedAt
): Promise<SeededWorkout> =>
  await withService(async (tx) => {
    const [plan] = await tx
      .insert(plans)
      .values({
        frequency: 3,
        goal: "general",
        name: `Plan ${startedAt}`,
        place: "gym",
        userId,
      })
      .returning({ id: plans.id });

    const [routine] = await tx
      .insert(routines)
      .values({
        description: "Day A",
        name: "Day A",
        order: 1,
        planId: plan.id,
      })
      .returning({ id: routines.id });

    const [workout] = await tx
      .insert(workouts)
      .values({
        finishedAt,
        planId: plan.id,
        startedAt,
        userId,
        routineId: routine.id,
      })
      .returning({ id: workouts.id });

    const [workoutExercise] = await tx
      .insert(workoutExercises)
      .values({
        createdAt: startedAt,
        exerciseSlug: alphaSlug,
        order: 1,
        workoutId: workout.id,
      })
      .returning({ id: workoutExercises.id });

    // inserted out of order, to show the sets come back by `order`
    await tx.insert(workoutExerciseSets).values(
      sets
        .map(({ loggedAt, reps, weight }, index) => ({
          loggedAt,
          order: index + 1,
          repsCompleted: reps,
          repsRecommended: 8,
          weightCompleted: weight === null ? null : String(weight),
          weightRecommended: "70",
          workoutExerciseId: workoutExercise.id,
        }))
        .toReversed()
    );

    return {
      planId: plan.id,
      workoutExerciseId: workoutExercise.id,
      workoutId: workout.id,
      routineId: routine.id,
    };
  });

const logged = (reps: number, weight: number | null): SeedSet => ({
  reps,
  weight,
});

/** A set nobody logged: no reps, no weight. */
const unlogged: SeedSet = { reps: null, weight: null };

let older: SeededWorkout;
let bodyweight: SeededWorkout;
let newer: SeededWorkout;
let intruders: SeededWorkout;

const history = async (userId: string, limit = 10, offset = 0) =>
  await asUser(
    userId,
    async (tx) =>
      await getExerciseHistory(tx, userId, {
        exerciseSlug: alphaSlug,
        limit,
        offset,
      })
  );

describe("exercise history", () => {
  beforeAll(async () => {
    older = await seedWorkout(owner, "2026-10-01T10:00:00+00:00", [
      logged(8, 75),
      logged(7, 80),
      unlogged,
    ]);
    // bodyweight: reps logged, no weight — counted all the same
    bodyweight = await seedWorkout(owner, "2026-10-02T10:00:00+00:00", [
      logged(12, null),
    ]);
    newer = await seedWorkout(owner, "2026-10-03T10:00:00+00:00", [
      logged(5, 85),
    ]);
    // nothing logged at all: left out
    await seedWorkout(owner, "2026-10-04T10:00:00+00:00", [unlogged, unlogged]);
    intruders = await seedWorkout(intruder, "2026-10-05T10:00:00+00:00", [
      logged(10, 200),
    ]);
  });

  afterAll(async () => {
    await deleteTestUsers([owner, intruder, midWorkout]);
  });

  it("returns the User's entries newest first, with their logged sets in order and their targets", async () => {
    const setId: unknown = expect.any(String);

    await expect(history(owner)).resolves.toStrictEqual({
      entries: [
        {
          plan: { id: newer.planId, name: "Plan 2026-10-03T10:00:00+00:00" },
          id: newer.workoutExerciseId,
          sets: [
            {
              id: setId,
              logged_at: null,
              note: null,
              order: 1,
              reps_completed: 5,
              reps_recommended: 8,
              weight_completed: 85,
              weight_recommended: 70,
            },
          ],
          routine: { id: newer.routineId, name: "Day A" },
          workout: {
            finished_at: "2026-10-03T10:00:00+00:00",
            id: newer.workoutId,
            started_at: "2026-10-03T10:00:00+00:00",
          },
        },
        {
          plan: {
            id: bodyweight.planId,
            name: "Plan 2026-10-02T10:00:00+00:00",
          },
          id: bodyweight.workoutExerciseId,
          // a bodyweight set: logged reps, no weight
          sets: [
            expect.objectContaining({
              order: 1,
              reps_completed: 12,
              weight_completed: null,
            }),
          ],
          routine: { id: bodyweight.routineId, name: "Day A" },
          workout: {
            finished_at: "2026-10-02T10:00:00+00:00",
            id: bodyweight.workoutId,
            started_at: "2026-10-02T10:00:00+00:00",
          },
        },
        {
          plan: { id: older.planId, name: "Plan 2026-10-01T10:00:00+00:00" },
          id: older.workoutExerciseId,
          // the third set was never logged: left out
          sets: [
            expect.objectContaining({ order: 1, weight_completed: 75 }),
            expect.objectContaining({ order: 2, weight_completed: 80 }),
          ],
          routine: { id: older.routineId, name: "Day A" },
          workout: {
            finished_at: "2026-10-01T10:00:00+00:00",
            id: older.workoutId,
            started_at: "2026-10-01T10:00:00+00:00",
          },
        },
      ],
      total: 3,
    });
  });

  it("leaves out an entry whose sets were never logged, in the page and the total", async () => {
    const { entries, total } = await history(owner);

    expect(entries).toHaveLength(3);
    expect(total).toBe(3);
  });

  it("pages the entries, with the total across every page", async () => {
    const first = await history(owner, 2);
    const second = await history(owner, 2, 2);

    expect(first.entries.map((entry) => entry.workout.id)).toStrictEqual([
      newer.workoutId,
      bodyweight.workoutId,
    ]);
    expect(first.total).toBe(3);
    expect(second.entries.map((entry) => entry.workout.id)).toStrictEqual([
      older.workoutId,
    ]);
    expect(second.total).toBe(3);
  });

  it("answers an empty page past the end, with the total", async () => {
    await expect(history(owner, 10, 10)).resolves.toStrictEqual({
      entries: [],
      total: 3,
    });
  });

  it("answers an empty page for an Exercise the User never did", async () => {
    await expect(
      asUser(
        owner,
        async (tx) =>
          await getExerciseHistory(tx, owner, {
            exerciseSlug: `unknown-${runId}`,
            limit: 10,
            offset: 0,
          })
      )
    ).resolves.toStrictEqual({ entries: [], total: 0 });
  });

  it("never includes another User's Workouts", async () => {
    const theirs = await history(intruder);
    expect(theirs.entries.map((entry) => entry.workout.id)).toStrictEqual([
      intruders.workoutId,
    ]);
    await expect(
      asUser(
        owner,
        async (tx) =>
          await getExerciseHistory(tx, intruder, {
            exerciseSlug: alphaSlug,
            limit: 10,
            offset: 0,
          })
      )
    ).resolves.toStrictEqual({ entries: [], total: 0 });
  });

  it("shows an open Workout's logged sets, with no finish time", async () => {
    const startedAt = "2026-10-06T10:00:00+00:00";
    const loggedAt = "2026-10-06T10:05:00+00:00";

    const open = await seedWorkout(
      midWorkout,
      startedAt,
      [{ ...logged(8, 60), loggedAt }, unlogged],
      null
    );

    await expect(history(midWorkout)).resolves.toMatchObject({
      entries: [
        {
          id: open.workoutExerciseId,
          sets: [{ logged_at: loggedAt, order: 1, reps_completed: 8 }],
          workout: {
            finished_at: null,
            id: open.workoutId,
            started_at: startedAt,
          },
        },
      ],
      total: 1,
    });
  });

  it("shows a Workout whose Plan and Routine are gone without them", async () => {
    const orphan = await seedWorkout(owner, "2026-09-01T10:00:00+00:00", [
      logged(6, 60),
    ]);

    await withService((tx) =>
      tx.delete(plans).where(inArray(plans.id, [orphan.planId]))
    );

    const { entries } = await history(owner);

    expect(entries.at(-1)).toMatchObject({
      plan: null,
      routine: null,
      workout: { id: orphan.workoutId },
    });
  });
});
