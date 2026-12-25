import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";

import {
  asUser,
  personalRecords,
  plans,
  profiles,
  weeklyGoalChanges,
  withService,
  workoutExerciseSets,
  workoutExercises,
  workouts,
  routines,
} from "@fitme/db";
import type { Transaction } from "@fitme/db";
import { asc, eq, inArray, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { deleteUserData } from "../src/delete-user-data";
import { getLifetimeTotals } from "../src/lifetime-totals";
import { updateProfile } from "../src/profile";
import { listWeeklyGoalChanges } from "../src/weekly-goals";
import {
  addExerciseToWorkout,
  closeForgottenWorkout,
  deleteWorkout,
  finishForgottenWorkout,
  finishWorkout,
  listForgottenWorkouts,
  listWorkouts,
  logSet,
  removeExerciseFromWorkout,
  removeSetFromWorkout,
  replaceExerciseInWorkout,
  startWorkout,
} from "../src/workouts";
import type { FinishWorkoutResult, LogSetResult } from "../src/workouts";
import { deleteTestUsers, withUserTablesLocked } from "./delete-test-users";

/**
 * Finishing, listing and closing Forgotten Workouts (ADR 0024) through
 * withService, against a local Supabase stack via the Supavisor pooler as the
 * fitme login, with service_role's real grants. Made-up Clerk-style User ids, unique per run.
 */

const runId = randomUUID().replaceAll("-", "").slice(0, 12);
const users: string[] = [];
let owner = "";

const newUser = () => {
  const userId = `user_svcForgot${runId}${users.length}`;
  users.push(userId);

  return userId;
};

const SQUAT = "barbell-back-squat";
const STARTED_AT = "2026-11-10T10:00:00Z";
const LAST_LOGGED_AT = "2026-11-10T10:41:12.345678+00:00";
const LEFT_ALONE = { status: "left_alone" };

/** A set to seed; unlogged when `loggedAt` is `null`. */
interface SeedSet {
  loggedAt: string | null | ReturnType<typeof sql>;
  reps?: number | null;
  weight?: string | null;
}

const LOGGED: SeedSet[] = [
  { loggedAt: "2026-11-10T10:20:00Z" },
  { loggedAt: LAST_LOGGED_AT },
];

const ago = (interval: string) => sql`now() - ${interval}::interval`;

/** An active Plan of the User with Routines W1 and W2. */
const seedPlan = async (userId = owner) =>
  await withService(async (tx) => {
    const [plan] = await tx
      .insert(plans)
      .values({
        frequency: 3,
        goal: "strength",
        isActive: true,
        name: "Plan",
        place: "gym",
        userId,
      })
      .returning({ id: plans.id });

    const [first] = await tx
      .insert(routines)
      .values(
        ["W1", "W2"].map((name, index) => ({
          description: name,
          name,
          order: index + 1,
          planId: plan.id,
        }))
      )
      .returning({ id: routines.id });

    return { planId: plan.id, routineId: first.id };
  });

interface WorkoutSeed {
  finishedAt?: string | null;
  planId?: string | null;
  sets?: SeedSet[];
  startedAt?: string | ReturnType<typeof sql>;
  userId?: string;
  routineId?: string | null;
}

/** A Workout with one Exercise; `sets` in order, 100 × 5 by default. */
const seedWorkoutIn = async (
  tx: Transaction,
  {
    finishedAt = null,
    planId = null,
    sets = LOGGED,
    startedAt = STARTED_AT,
    userId = owner,
    routineId = null,
  }: WorkoutSeed = {}
) => {
  const [workout] = await tx
    .insert(workouts)
    .values({ finishedAt, planId, startedAt, userId, routineId })
    .returning({ id: workouts.id });

  const [exercise] = await tx
    .insert(workoutExercises)
    .values({ exerciseSlug: SQUAT, order: 1, workoutId: workout.id })
    .returning({ id: workoutExercises.id });

  if (sets.length === 0) {
    return { exerciseId: exercise.id, workoutId: workout.id, setIds: [] };
  }

  const rows = await tx
    .insert(workoutExerciseSets)
    .values(
      sets.map(({ loggedAt, reps = 5, weight = "100" }, index) => ({
        loggedAt,
        order: index + 1,
        repsCompleted: loggedAt === null ? null : reps,
        weightCompleted: loggedAt === null ? null : weight,
        workoutExerciseId: exercise.id,
      }))
    )
    .returning({ id: workoutExerciseSets.id });

  return {
    exerciseId: exercise.id,
    workoutId: workout.id,
    setIds: rows.map(({ id }) => id),
  };
};

const seedWorkout = async (seed?: WorkoutSeed) =>
  await withService(async (tx) => await seedWorkoutIn(tx, seed));

/** An hour's finished Workout, 90 × 5, for the next one to beat. */
const seedEarlierWorkout = async (userId = owner) =>
  await seedWorkout({
    finishedAt: "2026-11-01T11:00:00Z",
    sets: [{ loggedAt: "2026-11-01T10:30:00Z", weight: "90" }],
    startedAt: "2026-11-01T10:00:00Z",
    userId,
  });

const seedProfile = async () =>
  await withService((tx) =>
    tx.insert(profiles).values({
      age: 30,
      gender: "male",
      height: "180",
      measurementSystem: "metric",
      userId: owner,
      weight: "80",
    })
  );

const finishForgotten = async (workoutId: string) =>
  await withService(async (tx) => await finishForgottenWorkout(tx, workoutId));

const close = async (workoutId: string) =>
  await withService(async (tx) => await closeForgottenWorkout(tx, workoutId));

const listOf = async (userIds: string[]) =>
  await withService(async (tx) => await listForgottenWorkouts(tx, { userIds }));

const finishManually = async (workoutId: string, userId = owner) =>
  await asUser(userId, async (tx) => await finishWorkout(tx, workoutId));

const finishedAtOf = async (workoutId: string) =>
  await withService(async (tx) => {
    const [row] = await tx
      .select({
        finishedAt: sql<
          string | null
        >`to_json(${workouts.finishedAt}) #>> '{}'`,
      })
      .from(workouts)
      .where(eq(workouts.id, workoutId));

    return row?.finishedAt;
  });

const routineOrders = async (planId: string) =>
  await withService(async (tx) => {
    const rows = await tx
      .select({ name: routines.name })
      .from(routines)
      .where(eq(routines.planId, planId))
      .orderBy(asc(routines.order));

    return rows.map(({ name }) => name);
  });

const recordsOf = async (workoutId: string, userId = owner) => {
  const page = await asUser(
    userId,
    async (tx) =>
      await listWorkouts(tx, { limit: 50, offset: 0, status: "all" })
  );

  return page.workouts.find(({ id }) => id === workoutId)?.personal_records;
};

const deferred = () => {
  const signal = new EventTarget();

  return {
    promise: once(signal, "resolved"),
    resolve: () => {
      signal.dispatchEvent(new Event("resolved"));
    },
  };
};

/**
 * Runs `first` in its transaction, starts `second` while that is still open,
 * and commits `first` once `second` has had time to block on it (or finish).
 */
const overlap = async <T, U>(
  inTransaction: (fn: (tx: Transaction) => Promise<T>) => Promise<T>,
  first: (tx: Transaction) => Promise<T>,
  second: () => Promise<U>
): Promise<[T, U]> => {
  const gate = deferred();
  const ready = deferred();

  const running = inTransaction(async (tx) => {
    const result = await first(tx);
    ready.resolve();
    await gate.promise;

    return result;
  });

  await Promise.race([ready.promise, running]);
  const following = second();

  try {
    await Promise.race([following, delay(250)]);
  } finally {
    gate.resolve();
  }

  return await Promise.all([running, following]);
};

const PLANNED: SeedSet[] = [{ loggedAt: null }, { loggedAt: null }];
const DISCARDED = { status: "discarded" };

/** What of the User a close could have changed besides the Workout. */
const traceOf = async (planId: string, userId = owner) => ({
  goals: await asUser(
    userId,
    async (tx) => await listWeeklyGoalChanges(tx, userId)
  ),
  orders: await routineOrders(planId),
  records: await withService(
    async (tx) =>
      await tx.$count(personalRecords, eq(personalRecords.userId, userId))
  ),
  totals: await asUser(
    userId,
    async (tx) => await getLifetimeTotals(tx, userId)
  ),
});

describe("Forgotten Workouts", () => {
  beforeEach(() => {
    owner = newUser();
  });

  afterAll(async () => {
    await deleteTestUsers(users);
  });

  describe("the rule", () => {
    it("finishes it at its last set's log time, microseconds included", async () => {
      const { workoutId } = await seedWorkout({
        sets: [...LOGGED.toReversed(), { loggedAt: null }],
      });

      await expect(finishForgotten(workoutId)).resolves.toStrictEqual({
        rotated: false,
        status: "finished",
      });
      await expect(finishedAtOf(workoutId)).resolves.toBe(LAST_LOGGED_AT);
    });

    it("finishes at exactly 3 hours and leaves it open a microsecond before", async () => {
      // One transaction, so one now()
      const results = await withService(async (tx) => {
        const just = await seedWorkoutIn(tx, {
          sets: [{ loggedAt: ago("3 hours") }],
        });

        const under = await seedWorkoutIn(tx, {
          sets: [
            { loggedAt: ago("3 days") },
            { loggedAt: ago("2 hours 59 minutes 59.999999 seconds") },
          ],
          userId: newUser(),
        });

        return {
          just: await finishForgottenWorkout(tx, just.workoutId),
          under: await finishForgottenWorkout(tx, under.workoutId),
          underId: under.workoutId,
        };
      });

      expect(results.just.status).toBe("finished");
      expect(results.under).toStrictEqual(LEFT_ALONE);
      await expect(finishedAtOf(results.underId)).resolves.toBeNull();
    });

    it("counts a set logged again from its new time", async () => {
      const { workoutId, setIds } = await seedWorkout();
      await asUser(
        owner,
        async (tx) =>
          await logSet(tx, {
            repsCompleted: 6,
            setId: setIds[0],
            weightCompleted: 100,
          })
      );

      await expect(finishForgotten(workoutId)).resolves.toStrictEqual(
        LEFT_ALONE
      );
      await expect(finishedAtOf(workoutId)).resolves.toBeNull();

      // ... 4 hours later
      await withService((tx) =>
        tx
          .update(workoutExerciseSets)
          .set({ loggedAt: "2026-11-10T11:30:00.000001Z" })
          .where(eq(workoutExerciseSets.id, setIds[0]))
      );
      await finishForgotten(workoutId);
      await expect(finishedAtOf(workoutId)).resolves.toBe(
        "2026-11-10T11:30:00.000001+00:00"
      );
    });

    it("doesn't count a removed set any more", async () => {
      const { workoutId, setIds } = await seedWorkout({
        sets: [{ loggedAt: LAST_LOGGED_AT }, { loggedAt: ago("1 hour") }],
      });

      await expect(finishForgotten(workoutId)).resolves.toStrictEqual(
        LEFT_ALONE
      );
      await asUser(
        owner,
        async (tx) => await removeSetFromWorkout(tx, owner, setIds[1])
      );

      await finishForgotten(workoutId);
      await expect(finishedAtOf(workoutId)).resolves.toBe(LAST_LOGGED_AT);
    });

    it.each([
      ["a bodyweight set", { reps: 10, weight: null }],
      ["a 0-rep set", { reps: 0, weight: "100" }],
    ])("counts %s as logged", async (_name, set) => {
      const { workoutId } = await seedWorkout({
        sets: [{ loggedAt: LAST_LOGGED_AT, ...set }],
      });

      await finishForgotten(workoutId);
      await expect(finishedAtOf(workoutId)).resolves.toBe(LAST_LOGGED_AT);
    });

    it("leaves one with no logged set alone, with or without sets", async () => {
      const planned = await seedWorkout({ sets: [{ loggedAt: null }] });
      const empty = await seedWorkout({ sets: [], userId: newUser() });

      await expect(finishForgotten(planned.workoutId)).resolves.toStrictEqual(
        LEFT_ALONE
      );
      await expect(finishForgotten(empty.workoutId)).resolves.toStrictEqual(
        LEFT_ALONE
      );
      await expect(finishedAtOf(planned.workoutId)).resolves.toBeNull();
      await expect(finishedAtOf(empty.workoutId)).resolves.toBeNull();
    });

    it("leaves finished and unknown ones alone", async () => {
      const { planId, routineId } = await seedPlan();
      const finishedAt = "2026-11-10T15:00:00+00:00";

      const { workoutId } = await seedWorkout({
        finishedAt,
        planId,
        routineId,
      });

      await expect(finishForgotten(workoutId)).resolves.toStrictEqual(
        LEFT_ALONE
      );
      await expect(finishedAtOf(workoutId)).resolves.toBe(finishedAt);
      await expect(routineOrders(planId)).resolves.toStrictEqual(["W1", "W2"]);
      const deleted = await seedWorkout({ userId: newUser() });
      await withService(
        async (tx) => await deleteWorkout(tx, deleted.workoutId)
      );
      await expect(finishForgotten(deleted.workoutId)).resolves.toStrictEqual(
        LEFT_ALONE
      );
      await expect(finishForgotten(randomUUID())).resolves.toStrictEqual(
        LEFT_ALONE
      );
    });

    it("never backdates a manual finish, however late", async () => {
      const { workoutId } = await seedWorkout();
      const before = Date.now();

      await finishManually(workoutId);

      const finishedAt = await finishedAtOf(workoutId);
      // A minute of slack between this clock and Postgres's
      expect(Date.parse(finishedAt ?? "")).toBeGreaterThan(before - 60_000);
    });
  });

  describe("the same finish as a manual one", () => {
    it("matches its Personal records, rotation, Weekly goal and Lifetime totals", async () => {
      const outcomeOf = async (
        userId: string,
        finish: (workoutId: string) => Promise<unknown>
      ) => {
        const { planId, routineId } = await seedPlan(userId);
        await seedEarlierWorkout(userId);

        const { workoutId } = await seedWorkout({
          planId,
          userId,
          routineId,
        });

        await finish(workoutId);

        const goals = await asUser(
          userId,
          async (tx) => await listWeeklyGoalChanges(tx, userId)
        );

        const totals = await asUser(
          userId,
          async (tx) => await getLifetimeTotals(tx, userId)
        );

        return {
          goals: goals.map(({ target }) => target),
          orders: await routineOrders(planId),
          records: await recordsOf(workoutId, userId),
          totals,
        };
      };

      const { totals: manualTotals, ...manual } = await outcomeOf(
        newUser(),
        async (workoutId) => await finishManually(workoutId, users.at(-1) ?? "")
      );

      const { totals, ...forgotten } = await outcomeOf(owner, finishForgotten);

      expect(forgotten).toStrictEqual(manual);
      expect(forgotten).toStrictEqual({
        goals: [3],
        orders: ["W2", "W1"],
        records: [
          { exercise_slug: SQUAT, kind: "weight", reps: 5, weight: 100 },
        ],
      });
      // The earlier one's hour, then 41:12 to the last set
      expect(totals).toStrictEqual({
        ...manualTotals,
        duration_seconds: 60 * 60 + 41 * 60 + 12,
      });
    });

    it("finishes without a rotation when its Routine or Plan is gone", async () => {
      const noRoutine = await seedPlan();
      const first = await seedWorkout(noRoutine);
      await withService((tx) =>
        tx.delete(routines).where(eq(routines.id, noRoutine.routineId))
      );
      const other = newUser();
      const noPlan = await seedPlan(other);
      const second = await seedWorkout({ ...noPlan, userId: other });
      await withService((tx) =>
        tx.delete(plans).where(eq(plans.id, noPlan.planId))
      );

      const unrotated = { rotated: false, status: "finished" };
      await expect(finishForgotten(first.workoutId)).resolves.toStrictEqual(
        unrotated
      );
      await expect(finishForgotten(second.workoutId)).resolves.toStrictEqual(
        unrotated
      );
      await expect(finishedAtOf(second.workoutId)).resolves.toBe(
        LAST_LOGGED_AT
      );
    });

    it("never rotates another User's Plan", async () => {
      const foreign = await seedPlan(newUser());
      const { workoutId } = await seedWorkout(foreign);

      await expect(finishForgotten(workoutId)).resolves.toStrictEqual({
        rotated: false,
        status: "finished",
      });
      await expect(routineOrders(foreign.planId)).resolves.toStrictEqual([
        "W1",
        "W2",
      ]);
    });
  });

  describe("races", () => {
    it("lets a set logged meanwhile win", async () => {
      const { planId, routineId } = await seedPlan();
      const { workoutId, setIds } = await seedWorkout({ planId, routineId });

      const [logged, result] = await overlap(
        async (fn: (tx: Transaction) => Promise<LogSetResult>) =>
          await asUser(owner, fn),
        async (tx) =>
          await logSet(tx, {
            repsCompleted: 5,
            setId: setIds[0],
            weightCompleted: 100,
          }),
        async () => await finishForgotten(workoutId)
      );

      expect(logged.status).toBe("logged");
      expect(result).toStrictEqual(LEFT_ALONE);
      await expect(finishedAtOf(workoutId)).resolves.toBeNull();
      await expect(routineOrders(planId)).resolves.toStrictEqual(["W1", "W2"]);
    });

    it("finishes and awards once when repeated or overlapping", async () => {
      const { planId, routineId } = await seedPlan();
      await seedEarlierWorkout();
      const { workoutId } = await seedWorkout({ planId, routineId });

      const results = await overlap(
        withService,
        async (tx) => await finishForgottenWorkout(tx, workoutId),
        async () => await finishForgotten(workoutId)
      );

      expect(results).toStrictEqual([
        { rotated: true, status: "finished" },
        LEFT_ALONE,
      ]);
      await expect(finishForgotten(workoutId)).resolves.toStrictEqual(
        LEFT_ALONE
      );
      await expect(recordsOf(workoutId)).resolves.toHaveLength(1);
      await expect(routineOrders(planId)).resolves.toStrictEqual(["W2", "W1"]);
    });

    it("leaves one a manual finish is claiming alone", async () => {
      const { planId, routineId } = await seedPlan();
      const { workoutId } = await seedWorkout({ planId, routineId });

      const [manual, result] = await overlap(
        async (fn: (tx: Transaction) => Promise<FinishWorkoutResult>) =>
          await asUser(owner, fn),
        async (tx) => await finishWorkout(tx, workoutId),
        async () => await finishForgotten(workoutId)
      );

      expect(manual).toMatchObject({ alreadyFinished: false, rotated: true });
      expect(result).toStrictEqual(LEFT_ALONE);
      await expect(finishedAtOf(workoutId)).resolves.not.toBe(LAST_LOGGED_AT);
      await expect(routineOrders(planId)).resolves.toStrictEqual(["W2", "W1"]);
    });

    it("queues behind an account deletion and writes nothing back", async () => {
      const { planId, routineId } = await seedPlan();
      await seedProfile();
      await seedEarlierWorkout();
      const { workoutId } = await seedWorkout({ planId, routineId });

      // deleteUserData's locks first, its deletes once the finish waits
      const finishing = withUserTablesLocked(async (tx) => {
        const waiting = finishForgotten(workoutId);
        // Awaited below; a failed deletion must not leave its rejection unhandled
        waiting.catch(() => null);
        await Promise.race([waiting, delay(250)]);
        await deleteUserData(tx, owner);

        // Wrapped, so returning it doesn't wait for this transaction's locks
        return { waiting };
      });

      const { waiting } = await finishing;
      await expect(waiting).resolves.toStrictEqual(LEFT_ALONE);
      await expect(finishedAtOf(workoutId)).resolves.toBeUndefined();

      const left = await withService(async (tx) => [
        await tx.$count(personalRecords, eq(personalRecords.userId, owner)),
        await tx.$count(weeklyGoalChanges, eq(weeklyGoalChanges.userId, owner)),
      ]);

      expect(left).toStrictEqual([0, 0]);
    });

    it.each(["conversion first", "finish first"])(
      "keeps records in the User's unit through a conversion (%s)",
      async (order) => {
        await seedProfile();
        await seedEarlierWorkout();
        const { workoutId } = await seedWorkout();

        const convert = async (tx: Transaction): Promise<unknown> =>
          await updateProfile(tx, owner, { measurement_system: "us" });

        const finish = async (tx: Transaction): Promise<unknown> =>
          await finishForgottenWorkout(tx, workoutId);

        const asOwner = async <T>(fn: (tx: Transaction) => Promise<T>) =>
          await asUser(owner, fn);

        await (order === "conversion first"
          ? overlap(asOwner, convert, async () => await withService(finish))
          : overlap(withService, finish, async () => await asOwner(convert)));

        await expect(finishedAtOf(workoutId)).resolves.toBe(LAST_LOGGED_AT);
        // 100 kg × 2.20462
        await expect(recordsOf(workoutId)).resolves.toStrictEqual([
          { exercise_slug: SQUAT, kind: "weight", reps: 5, weight: 220.46 },
        ]);
      }
    );
  });

  describe("listing Forgotten Workouts", () => {
    it("has the open ones in scope at or past 3 hours, oldest first", async () => {
      const result = await withService(async (tx) => {
        const seed = async (workoutSeed: WorkoutSeed) => {
          const userId = newUser();

          const { workoutId } = await seedWorkoutIn(tx, {
            ...workoutSeed,
            userId,
          });

          return { workoutId, userId };
        };

        // One transaction, so one now()
        const emptyAtLimit = await seed({
          sets: PLANNED,
          startedAt: ago("3 hours"),
        });

        const loggedAtLimit = await seed({
          sets: [{ loggedAt: ago("4 hours") }, { loggedAt: ago("3 hours") }],
          startedAt: ago("5 hours"),
        });

        const oldest = await seed({ sets: [] });
        const under = ago("2 hours 59 minutes 59.999999 seconds");

        const others = [
          await seed({ sets: PLANNED, startedAt: under }),
          await seed({ sets: [...LOGGED, { loggedAt: under }] }),
          await seed({ finishedAt: "2026-11-10T11:00:00Z" }),
          await seed({ finishedAt: "2026-11-10T11:00:00Z", sets: PLANNED }),
        ];

        const outside = await seed({});

        return {
          expected: [oldest, loggedAtLimit, emptyAtLimit].map(
            ({ workoutId }) => workoutId
          ),
          listed: await listForgottenWorkouts(tx, {
            userIds: [emptyAtLimit, loggedAtLimit, oldest, ...others].map(
              ({ userId }) => userId
            ),
          }),
          nobody: await listForgottenWorkouts(tx, { userIds: [] }),
          outside: await listForgottenWorkouts(tx, {
            userIds: [outside.userId],
          }),
          outsideId: outside.workoutId,
        };
      });

      expect(result.listed).toStrictEqual(result.expected);
      expect(result.outside).toStrictEqual([result.outsideId]);
      expect(result.nobody).toStrictEqual([]);
    });
  });

  describe("closing a Forgotten Workout", () => {
    it("finishes one with a logged set at its last set", async () => {
      const { planId, routineId } = await seedPlan();
      const { workoutId } = await seedWorkout({ planId, routineId });

      await expect(close(workoutId)).resolves.toStrictEqual({
        status: "finished",
      });
      await expect(finishedAtOf(workoutId)).resolves.toBe(LAST_LOGGED_AT);
      await expect(routineOrders(planId)).resolves.toStrictEqual(["W2", "W1"]);
      await expect(listOf([owner])).resolves.toStrictEqual([]);
    });

    it("deletes an empty one with its Exercises and sets, and nothing else", async () => {
      const { planId, routineId } = await seedPlan();
      await seedEarlierWorkout();

      const { exerciseId, workoutId, setIds } = await seedWorkout({
        planId,
        sets: PLANNED,
        routineId,
      });

      const before = await traceOf(planId);

      await expect(close(workoutId)).resolves.toStrictEqual(DISCARDED);

      await expect(finishedAtOf(workoutId)).resolves.toBeUndefined();

      const left = await withService(async (tx) => [
        await tx.$count(workoutExercises, eq(workoutExercises.id, exerciseId)),
        await tx.$count(
          workoutExerciseSets,
          inArray(workoutExerciseSets.id, setIds)
        ),
      ]);

      expect(left).toStrictEqual([0, 0]);
      await expect(traceOf(planId)).resolves.toStrictEqual(before);
    });

    it.each([
      [
        "added",
        async (tx: Transaction, workoutId: string) =>
          await addExerciseToWorkout(tx, owner, {
            exerciseSlug: "deadlift",
            workoutId,
          }),
      ],
      [
        "replaced",
        async (
          tx: Transaction,
          _workoutId: string,
          workoutExerciseId: string
        ) =>
          await replaceExerciseInWorkout(tx, owner, {
            exerciseSlug: "deadlift",
            workoutExerciseId,
          }),
      ],
      [
        "removed",
        async (
          tx: Transaction,
          _workoutId: string,
          workoutExerciseId: string
        ) => await removeExerciseFromWorkout(tx, owner, workoutExerciseId),
      ],
    ])("deletes an empty one with an Exercise %s", async (status, edit) => {
      const { planId, routineId } = await seedPlan();

      const { exerciseId, workoutId } = await seedWorkout({
        planId,
        sets: PLANNED,
        routineId,
      });

      const edited = await asUser(
        owner,
        async (tx) => await edit(tx, workoutId, exerciseId)
      );

      expect(edited.status).toBe(status);
      const before = await traceOf(planId);

      await expect(close(workoutId)).resolves.toStrictEqual(DISCARDED);
      await expect(finishedAtOf(workoutId)).resolves.toBeUndefined();
      await expect(traceOf(planId)).resolves.toStrictEqual(before);
    });

    it("counts an empty one's 3 hours from its start", async () => {
      const results = await withService(async (tx) => {
        const just = await seedWorkoutIn(tx, {
          sets: PLANNED,
          startedAt: ago("3 hours"),
        });

        const under = await seedWorkoutIn(tx, {
          sets: PLANNED,
          startedAt: ago("2 hours 59 minutes 59.999999 seconds"),
          userId: newUser(),
        });

        return [
          await closeForgottenWorkout(tx, just.workoutId),
          await closeForgottenWorkout(tx, under.workoutId),
        ];
      });

      expect(results).toStrictEqual([DISCARDED, LEFT_ALONE]);
    });

    it("counts one whose only logged set was removed as empty", async () => {
      const { workoutId, setIds } = await seedWorkout({
        sets: [{ loggedAt: ago("1 hour") }, { loggedAt: null }],
      });

      await expect(listOf([owner])).resolves.toStrictEqual([]);

      await asUser(
        owner,
        async (tx) => await removeSetFromWorkout(tx, owner, setIds[0])
      );

      await expect(listOf([owner])).resolves.toStrictEqual([workoutId]);
      await expect(close(workoutId)).resolves.toStrictEqual(DISCARDED);
    });

    it("keeps another User's Workout", async () => {
      const other = await seedWorkout({ sets: PLANNED, userId: newUser() });
      const { workoutId } = await seedWorkout({ sets: PLANNED });

      await close(workoutId);

      await expect(finishedAtOf(other.workoutId)).resolves.toBeNull();
    });

    it("leaves finished, discarded and deleted ones alone", async () => {
      const finisher = newUser();
      const deleter = newUser();
      const { workoutId: discarded } = await seedWorkout({ sets: PLANNED });

      const { workoutId: finished } = await seedWorkout({
        sets: PLANNED,
        userId: finisher,
      });

      const { workoutId: deleted } = await seedWorkout({
        sets: PLANNED,
        userId: deleter,
      });

      await close(discarded);
      await finishManually(finished, finisher);
      await asUser(deleter, async (tx) => await deleteWorkout(tx, deleted));
      const finishedAt = await finishedAtOf(finished);

      for (const id of [discarded, finished, deleted]) {
        // oxlint-disable-next-line no-await-in-loop -- one after another, as the job does
        await expect(close(id)).resolves.toStrictEqual(LEFT_ALONE);
      }

      await expect(finishedAtOf(finished)).resolves.toBe(finishedAt);
    });

    it.each([
      ["an empty one", PLANNED],
      ["one with a logged set", LOGGED],
    ])("lets the User start another Routine after %s", async (_name, sets) => {
      const { planId, routineId } = await seedPlan();

      const [, second] = await withService((tx) =>
        tx
          .select({ id: routines.id })
          .from(routines)
          .where(eq(routines.planId, planId))
          .orderBy(asc(routines.order))
      );

      const { workoutId } = await seedWorkout({ planId, sets, routineId });

      const start = async () =>
        await asUser(owner, async (tx) => await startWorkout(tx, second.id));

      await expect(start()).resolves.toMatchObject({
        status: "workout_in_progress",
      });
      await close(workoutId);
      await expect(start()).resolves.toMatchObject({
        resumed: false,
        status: "started",
      });
    });

    describe("races", () => {
      it("lets a set logged between listing and closing win", async () => {
        const { workoutId, setIds } = await seedWorkout({ sets: PLANNED });

        const log = {
          repsCompleted: 5,
          setId: setIds[0],
          weightCompleted: 100,
        };

        await expect(listOf([owner])).resolves.toStrictEqual([workoutId]);

        await asUser(owner, async (tx) => await logSet(tx, log));

        await expect(close(workoutId)).resolves.toStrictEqual(LEFT_ALONE);
        await expect(finishedAtOf(workoutId)).resolves.toBeNull();
      });

      it("lets a set being logged win", async () => {
        const { workoutId, setIds } = await seedWorkout({ sets: PLANNED });

        const [logged, result] = await overlap(
          async (fn: (tx: Transaction) => Promise<LogSetResult>) =>
            await asUser(owner, fn),
          async (tx) =>
            await logSet(tx, {
              repsCompleted: 5,
              setId: setIds[0],
              weightCompleted: 100,
            }),
          async () => await close(workoutId)
        );

        expect(logged.status).toBe("logged");
        expect(result).toStrictEqual(LEFT_ALONE);
        await expect(finishedAtOf(workoutId)).resolves.toBeNull();
      });

      it("refuses a set logged while it's being discarded", async () => {
        const { workoutId, setIds } = await seedWorkout({ sets: PLANNED });

        const [closed, logged] = await overlap(
          withService,
          async (tx) => await closeForgottenWorkout(tx, workoutId),
          async () =>
            await asUser(
              owner,
              async (tx) =>
                await logSet(tx, {
                  repsCompleted: 5,
                  setId: setIds[0],
                  weightCompleted: 100,
                })
            )
        );

        expect(closed).toStrictEqual(DISCARDED);
        expect(logged).toStrictEqual({ status: "not_found" });
      });

      it.each([
        ["an empty one", PLANNED, "discarded", ["W1", "W2"]],
        ["one with a logged set", LOGGED, "finished", ["W2", "W1"]],
      ])(
        "closes %s once when overlapping",
        async (_name, sets, status, orders) => {
          const { planId, routineId } = await seedPlan();
          const { workoutId } = await seedWorkout({ planId, sets, routineId });

          const results = await overlap(
            withService,
            async (tx) => await closeForgottenWorkout(tx, workoutId),
            async () => await close(workoutId)
          );

          expect(results).toStrictEqual([{ status }, LEFT_ALONE]);
          await expect(routineOrders(planId)).resolves.toStrictEqual(orders);
        }
      );

      it("leaves an empty one a manual finish is claiming alone", async () => {
        const { workoutId } = await seedWorkout({ sets: PLANNED });

        const [, result] = await overlap(
          async (fn: (tx: Transaction) => Promise<FinishWorkoutResult>) =>
            await asUser(owner, fn),
          async (tx) => await finishWorkout(tx, workoutId),
          async () => await close(workoutId)
        );

        expect(result).toStrictEqual(LEFT_ALONE);
        await expect(finishedAtOf(workoutId)).resolves.toStrictEqual(
          expect.any(String)
        );
      });

      it.each(["conversion first", "discard first"])(
        "discards one through a conversion (%s)",
        async (order) => {
          await seedProfile();
          const { workoutId } = await seedWorkout({ sets: PLANNED });

          const convert = async (tx: Transaction): Promise<unknown> =>
            await updateProfile(tx, owner, { measurement_system: "us" });

          const discard = async (tx: Transaction): Promise<unknown> =>
            await closeForgottenWorkout(tx, workoutId);

          const asOwner = async <T>(fn: (tx: Transaction) => Promise<T>) =>
            await asUser(owner, fn);

          const results = await (order === "conversion first"
            ? overlap(asOwner, convert, async () => await withService(discard))
            : overlap(
                withService,
                discard,
                async () => await asOwner(convert)
              ));

          expect(results).toContainEqual(DISCARDED);
          await expect(finishedAtOf(workoutId)).resolves.toBeUndefined();
        }
      );

      it.each([
        ["an empty one", PLANNED],
        ["one with a logged set", LOGGED],
      ])("queues behind an account deletion (%s)", async (_name, sets) => {
        const { planId, routineId } = await seedPlan();
        const { workoutId } = await seedWorkout({ planId, sets, routineId });

        const { waiting } = await withUserTablesLocked(async (tx) => {
          const closing = close(workoutId);
          // Awaited below; a failed deletion must not leave its rejection unhandled
          closing.catch(() => null);
          await Promise.race([closing, delay(250)]);
          await deleteUserData(tx, owner);

          // Wrapped, so returning it doesn't wait for this transaction's locks
          return { waiting: closing };
        });

        await expect(waiting).resolves.toStrictEqual(LEFT_ALONE);
        await expect(finishedAtOf(workoutId)).resolves.toBeUndefined();
      });
    });
  });
});
