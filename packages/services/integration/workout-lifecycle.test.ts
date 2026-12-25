import { randomUUID } from "node:crypto";

import {
  asUser,
  plans,
  withService,
  routineExerciseSets,
  routineExercises,
  workoutExerciseSets,
  workoutExercises,
  workouts,
  routines,
} from "@fitme/db";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { finishWorkout, startWorkout } from "../src/workouts";
import { deleteTestUsers } from "./delete-test-users";

/**
 * Starting and finishing Workouts through asUser, against a local Supabase
 * stack via the Supavisor pooler as the fitme login. Made-up Clerk-style User
 * ids, unique per run.
 */

const runId = randomUUID().replaceAll("-", "").slice(0, 12);

/**
 * A fresh owner per test: a User has at most one open Workout, so a test's
 * leftover open workout would refuse the next test's start.
 */
const owners: string[] = [];
let owner = "";

const intruder = `user_svcLifeIntruder${runId}`;

/** Another id, as after a rekey that committed while a start was running. */
const elsewhere = `user_svcLifeElsewhere${runId}`;

let templates = 0;

/** A Plan of the owner with Routines in the given orders, by name. */
const seedPlan = async (
  orders: Record<string, number>,
  { deleted = false, userId = owner } = {}
) =>
  await withService(async (tx) => {
    const [plan] = await tx
      .insert(plans)
      .values({
        deletedAt: deleted ? "2026-10-01T00:00:00Z" : null,
        frequency: 3,
        goal: "strength",
        name: "Lifecycle plan",
        place: "gym",
        userId,
      })
      .returning({ id: plans.id });

    const rows = await tx
      .insert(routines)
      .values(
        Object.entries(orders).map(([name, order]) => ({
          description: name,
          name,
          order,
          planId: plan.id,
        }))
      )
      .returning({ id: routines.id, name: routines.name });

    const routineIds = Object.fromEntries(
      rows.map((row) => [row.name, row.id])
    );

    return { planId: plan.id, routineIds };
  });

/** Gives a Routine two exercises: squat with 2 sets, press with 1. */
const seedTemplate = async (routineId: string) =>
  await withService(async (tx) => {
    templates += 1;
    const squatSlug = `test-life-squat-${runId}-${templates}`;
    const pressSlug = `test-life-press-${runId}-${templates}`;

    const [squatEntry, pressEntry] = await tx
      .insert(routineExercises)
      .values([
        { exerciseSlug: squatSlug, order: 1, routineId },
        { exerciseSlug: pressSlug, order: 2, routineId },
      ])
      .returning({ id: routineExercises.id });

    await tx.insert(routineExerciseSets).values([
      {
        order: 1,
        repsRecommended: 5,
        restRecommended: 120,
        weightRecommended: "100",
        routineExerciseId: squatEntry.id,
      },
      {
        order: 2,
        repsRecommended: 5,
        restRecommended: 120,
        weightRecommended: "100",
        routineExerciseId: squatEntry.id,
      },
      {
        order: 1,
        repsRecommended: 8,
        restRecommended: 90,
        weightRecommended: "60",
        routineExerciseId: pressEntry.id,
      },
    ]);

    return { pressSlug, squatSlug };
  });

const workoutsOf = async (routineId: string) =>
  await withService((tx) =>
    tx
      .select({
        finishedAt: workouts.finishedAt,
        id: workouts.id,
        userId: workouts.userId,
      })
      .from(workouts)
      .where(eq(workouts.routineId, routineId))
  );

const start = async (routineId: string, userId = owner) =>
  await asUser(userId, async (tx) => await startWorkout(tx, routineId));

const startedWorkoutId = async (routineId: string, userId = owner) => {
  const result = await start(routineId, userId);

  if (result.status !== "started") {
    throw new Error(`Expected a workout, got ${result.status}`);
  }

  return result.workout.id;
};

const closeDirectly = async (workoutId: string) =>
  await withService((tx) =>
    tx
      .update(workouts)
      .set({ finishedAt: "2026-10-01T12:00:00Z" })
      .where(eq(workouts.id, workoutId))
  );

/** An open workout of the owner on `routineId` (or none), started an hour ago. */
const seedOpenWorkout = async (planId: string, routineId: string | null) =>
  await withService(async (tx) => {
    const [workout] = await tx
      .insert(workouts)
      .values({
        createdAt: "2026-10-01T10:00:00Z",
        planId,
        startedAt: "2026-10-01T10:00:00Z",
        updatedAt: "2026-10-01T10:00:00Z",
        userId: owner,
        routineId,
      })
      .returning({ id: workouts.id });

    return workout.id;
  });

const openWorkoutsOf = async (userId: string) =>
  await withService((tx) =>
    tx
      .select({ id: workouts.id, routineId: workouts.routineId })
      .from(workouts)
      .where(and(eq(workouts.userId, userId), isNull(workouts.finishedAt)))
  );

const finish = async (workoutId: string, userId = owner) =>
  await asUser(userId, async (tx) => await finishWorkout(tx, workoutId));

const routineOrders = async (planId: string) =>
  await withService(async (tx) => {
    const rows = await tx
      .select({ name: routines.name, order: routines.order })
      .from(routines)
      .where(eq(routines.planId, planId))
      .orderBy(asc(routines.order));

    return rows.map(({ name, order }) => [name, order]);
  });

const workoutTimes = async (workoutId: string) =>
  await withService(async (tx) => {
    const [row] = await tx
      .select({
        finishedAt: workouts.finishedAt,
        updatedAt: workouts.updatedAt,
      })
      .from(workouts)
      .where(eq(workouts.id, workoutId));

    return row;
  });

const THREE_DAYS = { W1: 1, W2: 2, W3: 3 };

describe("workout lifecycle", () => {
  beforeEach(() => {
    owner = `user_svcLifeOwner${runId}${owners.length}`;
    owners.push(owner);
  });

  afterAll(async () => {
    await deleteTestUsers([...owners, intruder, elsewhere]);
  });

  describe("starting Workouts", () => {
    it("copies the Routine's exercises and sets into a new open workout", async () => {
      const { planId, routineIds } = await seedPlan({ "Day A": 1 });
      const routineId = routineIds["Day A"];
      const { pressSlug, squatSlug } = await seedTemplate(routineId);

      const result = await start(routineId);

      expect(result).toMatchObject({
        resumed: false,
        workout: {
          finished_at: null,
          plan: { id: planId, name: "Lifecycle plan" },
          status: "in_progress",
          routine: { id: routineId, name: "Day A" },
        },
        status: "started",
      });

      if (result.status !== "started") {
        return;
      }

      expect(
        result.workout.exercises.map(({ exercise_slug, order, sets }) => ({
          exerciseSlug: exercise_slug,
          order,
          sets: sets.map((set) => ({
            logged_at: set.logged_at,
            order: set.order,
            reps_completed: set.reps_completed,
            reps_recommended: set.reps_recommended,
            rest_recommended: set.rest_recommended,
            weight_completed: set.weight_completed,
            weight_recommended: set.weight_recommended,
          })),
        }))
      ).toStrictEqual([
        {
          exerciseSlug: squatSlug,
          order: 1,
          sets: [1, 2].map((order) => ({
            logged_at: null,
            order,
            reps_completed: null,
            reps_recommended: 5,
            rest_recommended: 120,
            weight_completed: null,
            weight_recommended: 100,
          })),
        },
        {
          exerciseSlug: pressSlug,
          order: 2,
          sets: [
            {
              logged_at: null,
              order: 1,
              reps_completed: null,
              reps_recommended: 8,
              rest_recommended: 90,
              weight_completed: null,
              weight_recommended: 60,
            },
          ],
        },
      ]);
      await expect(workoutsOf(routineId)).resolves.toStrictEqual([
        { finishedAt: null, id: result.workout.id, userId: owner },
      ]);
    });

    it("resumes the open workout instead of starting another", async () => {
      const { routineIds } = await seedPlan({ "Day A": 1 });
      const routineId = routineIds["Day A"];
      await seedTemplate(routineId);

      const first = await start(routineId);
      const second = await start(routineId);

      expect(first).toMatchObject({ resumed: false, status: "started" });
      expect(second).toStrictEqual({ ...first, resumed: true });
      await expect(workoutsOf(routineId)).resolves.toHaveLength(1);

      const copiedExercises = await withService((tx) =>
        tx
          .select({ id: workoutExercises.id })
          .from(workoutExercises)
          .innerJoin(workouts, eq(workouts.id, workoutExercises.workoutId))
          .where(eq(workouts.routineId, routineId))
      );

      expect(copiedExercises).toHaveLength(2);

      const copiedSets = await withService((tx) =>
        tx
          .select({ id: workoutExerciseSets.id })
          .from(workoutExerciseSets)
          .where(
            inArray(
              workoutExerciseSets.workoutExerciseId,
              copiedExercises.map(({ id }) => id)
            )
          )
      );

      expect(copiedSets).toHaveLength(3);
    });

    it("never creates two open workouts for concurrent starts", async () => {
      const { routineIds } = await seedPlan({ "Day A": 1 });
      const routineId = routineIds["Day A"];
      await seedTemplate(routineId);

      const results = await Promise.all([
        start(routineId),
        start(routineId),
        start(routineId),
      ]);

      const ids = new Set(
        results.map((result) =>
          result.status === "started" ? result.workout.id : result.status
        )
      );

      expect(ids.size).toBe(1);
      expect(
        results.filter((result) => "resumed" in result && !result.resumed)
      ).toHaveLength(1);
      const [only] = await workoutsOf(routineId);
      expect(ids.has(only.id)).toBeTruthy();
      await expect(workoutsOf(routineId)).resolves.toHaveLength(1);

      // every start returns the copied exercises, not a half-built workout
      expect(
        results.map((result) =>
          result.status === "started" ? result.workout.exercises.length : null
        )
      ).toStrictEqual([2, 2, 2]);
    });

    it("starts a fresh workout once the open one is finished or closed directly", async () => {
      const { routineIds } = await seedPlan({ "Day A": 1 });
      const routineId = routineIds["Day A"];
      await seedTemplate(routineId);

      const first = await startedWorkoutId(routineId);
      await closeDirectly(first);
      const second = await startedWorkoutId(routineId);
      await closeDirectly(second);
      const third = await start(routineId);

      expect(second).not.toBe(first);
      expect(third).toMatchObject({ resumed: false, status: "started" });

      if (third.status !== "started") {
        return;
      }

      expect([first, second]).not.toContain(third.workout.id);
      expect(third.workout.exercises).toHaveLength(2);

      const open = await withService((tx) =>
        tx
          .select({ id: workouts.id })
          .from(workouts)
          .where(
            and(eq(workouts.routineId, routineId), isNull(workouts.finishedAt))
          )
      );

      expect(open).toStrictEqual([{ id: third.workout.id }]);
    });

    it("refuses a Routine of a soft-deleted Plan", async () => {
      const { routineIds } = await seedPlan({ "Day A": 1 }, { deleted: true });
      const routineId = routineIds["Day A"];

      await expect(start(routineId)).resolves.toStrictEqual({
        status: "not_found",
      });
      await expect(workoutsOf(routineId)).resolves.toStrictEqual([]);
    });

    it("refuses another User's Routine", async () => {
      const { routineIds } = await seedPlan({ "Day A": 1 });
      const routineId = routineIds["Day A"];

      await expect(start(routineId, intruder)).resolves.toStrictEqual({
        status: "not_found",
      });
      await expect(workoutsOf(routineId)).resolves.toStrictEqual([]);
    });

    it("refuses an unknown Routine", async () => {
      await expect(start(randomUUID())).resolves.toStrictEqual({
        status: "not_found",
      });
    });

    it("starts its own workout next to an open workout owned by another id", async () => {
      const { planId, routineIds } = await seedPlan({ "Day A": 1 });
      const routineId = routineIds["Day A"];
      const elsewhereWorkoutId: unknown = expect.any(String);
      await withService((tx) =>
        tx.insert(workouts).values({
          planId,
          startedAt: "2026-10-01T10:00:00Z",
          userId: elsewhere,
          routineId,
        })
      );

      const result = await start(routineId);

      expect(result).toMatchObject({ resumed: false, status: "started" });
      await expect(workoutsOf(routineId)).resolves.toStrictEqual(
        expect.arrayContaining([
          { finishedAt: null, id: elsewhereWorkoutId, userId: elsewhere },
          {
            finishedAt: null,
            id: result.status === "started" ? result.workout.id : "",
            userId: owner,
          },
        ])
      );
    });
  });

  describe("startWorkout, one open Workout per User", () => {
    it("refuses another Routine while one is open, naming it, with nothing written", async () => {
      const { routineIds } = await seedPlan({ "Day A": 1, "Day B": 2 });
      await seedTemplate(routineIds["Day B"]);
      const openId = await startedWorkoutId(routineIds["Day A"]);

      await expect(start(routineIds["Day B"])).resolves.toStrictEqual({
        workoutId: openId,
        status: "workout_in_progress",
        routineName: "Day A",
      });
      await expect(workoutsOf(routineIds["Day B"])).resolves.toStrictEqual([]);
      await expect(openWorkoutsOf(owner)).resolves.toStrictEqual([
        { id: openId, routineId: routineIds["Day A"] },
      ]);
    });

    it("still resumes the open Routine's own workout", async () => {
      const { routineIds } = await seedPlan({ "Day A": 1, "Day B": 2 });
      const openId = await startedWorkoutId(routineIds["Day A"]);
      await start(routineIds["Day B"]);

      await expect(start(routineIds["Day A"])).resolves.toMatchObject({
        resumed: true,
        workout: { id: openId },
        status: "started",
      });
    });

    it("starts another Routine once the open workout is finished", async () => {
      const { routineIds } = await seedPlan({ "Day A": 1, "Day B": 2 });
      const first = await startedWorkoutId(routineIds["Day A"]);
      await asUser(owner, async (tx) => await finishWorkout(tx, first));

      const result = await start(routineIds["Day B"]);

      expect(result).toMatchObject({
        resumed: false,
        workout: { routine: { id: routineIds["Day B"] } },
        status: "started",
      });
    });

    it("refuses with no Routine name when the open workout's Routine is gone", async () => {
      const { planId, routineIds } = await seedPlan({ "Day A": 1 });
      const orphanId = await seedOpenWorkout(planId, null);

      await expect(start(routineIds["Day A"])).resolves.toStrictEqual({
        workoutId: orphanId,
        status: "workout_in_progress",
        routineName: null,
      });
    });

    it("leaves exactly one open workout for concurrent starts of different Routines", async () => {
      const names = ["Day A", "Day B", "Day C"];

      const { routineIds } = await seedPlan({
        "Day A": 1,
        "Day B": 2,
        "Day C": 3,
      });

      let seeded: Promise<unknown> = Promise.resolve();

      for (const name of names) {
        seeded = seeded.then(async () => await seedTemplate(routineIds[name]));
      }

      await seeded;

      const results = await Promise.all(
        names.map(async (name) => await start(routineIds[name]))
      );

      const open = await openWorkoutsOf(owner);
      expect(open).toHaveLength(1);
      const [winner] = open;
      const started = results.filter((result) => result.status === "started");
      expect(started).toHaveLength(1);
      expect(started[0]).toMatchObject({
        resumed: false,
        workout: { id: winner.id },
      });

      const winnerName = names.find(
        (name) => routineIds[name] === winner.routineId
      );

      for (const result of results.filter(
        (each) => each.status !== "started"
      )) {
        expect(result).toStrictEqual({
          workoutId: winner.id,
          status: "workout_in_progress",
          routineName: winnerName,
        });
      }

      // the winner's copy is complete, and the losers wrote nothing
      expect(
        started[0].status === "started" && started[0].workout.exercises
      ).toHaveLength(2);

      const copiedExercises = await withService((tx) =>
        tx
          .select({ id: workoutExercises.id })
          .from(workoutExercises)
          .innerJoin(workouts, eq(workouts.id, workoutExercises.workoutId))
          .where(eq(workouts.userId, owner))
      );

      expect(copiedExercises).toHaveLength(2);
    });

    it("is never blocked by another User's open workout", async () => {
      const { routineIds: theirs } = await seedPlan(
        { "Day A": 1 },
        { userId: intruder }
      );

      await startedWorkoutId(theirs["Day A"], intruder);
      const { routineIds } = await seedPlan({ "Day A": 1 });

      await expect(start(routineIds["Day A"])).resolves.toMatchObject({
        resumed: false,
        status: "started",
      });
    });
  });

  describe("finishing Workouts", () => {
    it("finishes an open workout and moves its Routine to the end of the Plan", async () => {
      const { planId, routineIds } = await seedPlan(THREE_DAYS);
      const workoutId = await seedOpenWorkout(planId, routineIds.W1);

      const result = await finish(workoutId);

      expect(result).toMatchObject({
        alreadyFinished: false,
        rotated: true,
        workout: { id: workoutId, status: "finished" },
        status: "finished",
      });
      const times = await workoutTimes(workoutId);
      expect(times.finishedAt).not.toBeNull();
      expect(times.updatedAt).toBe(times.finishedAt);
      await expect(routineOrders(planId)).resolves.toStrictEqual([
        ["W2", 1],
        ["W3", 2],
        ["W1", 3],
      ]);
    });

    it("changes nothing when called again", async () => {
      const { planId, routineIds } = await seedPlan(THREE_DAYS);
      const workoutId = await seedOpenWorkout(planId, routineIds.W1);
      await finish(workoutId);
      // Put W1 back first so a second rotation would be visible.
      await withService(async (tx) => {
        let reordered: Promise<unknown> = Promise.resolve();

        for (const [name, order] of Object.entries(THREE_DAYS)) {
          reordered = reordered.then(
            async () =>
              await tx
                .update(routines)
                .set({ order })
                .where(eq(routines.id, routineIds[name]))
          );
        }

        await reordered;
      });
      const before = await workoutTimes(workoutId);

      const result = await finish(workoutId);

      expect(result).toMatchObject({
        alreadyFinished: true,
        rotated: false,
        workout: { id: workoutId, status: "finished" },
        status: "finished",
      });
      await expect(workoutTimes(workoutId)).resolves.toStrictEqual(before);
      await expect(routineOrders(planId)).resolves.toStrictEqual([
        ["W1", 1],
        ["W2", 2],
        ["W3", 3],
      ]);
    });

    it("finishes without rotating when the workout's Routine was removed", async () => {
      const { planId, routineIds } = await seedPlan(THREE_DAYS);
      const workoutId = await seedOpenWorkout(planId, routineIds.W1);
      // As update_plan does when it replaces the Routines
      await withService((tx) =>
        tx.delete(routines).where(eq(routines.id, routineIds.W1))
      );

      const result = await finish(workoutId);

      expect(result).toMatchObject({
        alreadyFinished: false,
        rotated: false,
        workout: { id: workoutId, status: "finished", routine: null },
        status: "finished",
      });
      await expect(routineOrders(planId)).resolves.toStrictEqual([
        ["W2", 2],
        ["W3", 3],
      ]);
    });

    it("finishes a workout that never had a Routine without rotating", async () => {
      const { planId } = await seedPlan(THREE_DAYS);
      const workoutId = await seedOpenWorkout(planId, null);

      await expect(finish(workoutId)).resolves.toMatchObject({
        alreadyFinished: false,
        rotated: false,
        status: "finished",
      });
      const times = await workoutTimes(workoutId);
      expect(times.finishedAt).not.toBeNull();
      await expect(routineOrders(planId)).resolves.toStrictEqual([
        ["W1", 1],
        ["W2", 2],
        ["W3", 3],
      ]);
    });

    it("refuses another User's workout", async () => {
      const { planId, routineIds } = await seedPlan(THREE_DAYS);
      const workoutId = await seedOpenWorkout(planId, routineIds.W2);

      await expect(finish(workoutId, intruder)).resolves.toStrictEqual({
        status: "not_found",
      });
      const times = await workoutTimes(workoutId);
      expect(times.finishedAt).toBeNull();
      await expect(routineOrders(planId)).resolves.toStrictEqual([
        ["W1", 1],
        ["W2", 2],
        ["W3", 3],
      ]);
    });

    it("refuses an unknown workout", async () => {
      await expect(finish(randomUUID())).resolves.toStrictEqual({
        status: "not_found",
      });
    });

    it("renumbers a Plan with gaps in its Routine order from 1", async () => {
      const { planId, routineIds } = await seedPlan({ X1: 1, X2: 5, X3: 9 });
      const workoutId = await seedOpenWorkout(planId, routineIds.X2);

      await expect(finish(workoutId)).resolves.toMatchObject({ rotated: true });
      await expect(routineOrders(planId)).resolves.toStrictEqual([
        ["X1", 1],
        ["X3", 2],
        ["X2", 3],
      ]);
    });

    it("lets a started workout be finished and a fresh one started", async () => {
      const { routineIds } = await seedPlan({ "Day A": 1 });
      const routineId = routineIds["Day A"];
      await seedTemplate(routineId);
      const first = await startedWorkoutId(routineId);

      await expect(finish(first)).resolves.toMatchObject({ rotated: true });
      const second = await start(routineId);

      expect(second).toMatchObject({ resumed: false, status: "started" });
      expect(second.status === "started" && second.workout.id).not.toBe(first);
    });

    it("serializes concurrent finishes of one workout, rotating once", async () => {
      const { planId, routineIds } = await seedPlan(THREE_DAYS);
      const workoutId = await seedOpenWorkout(planId, routineIds.W1);

      const results = await Promise.all([finish(workoutId), finish(workoutId)]);

      expect(
        results
          .map((result) => "rotated" in result && result.rotated)
          .toSorted((left, right) => Number(left) - Number(right))
      ).toStrictEqual([false, true]);
      await expect(routineOrders(planId)).resolves.toStrictEqual([
        ["W2", 1],
        ["W3", 2],
        ["W1", 3],
      ]);
    });
  });
});
