import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";

import {
  asUser,
  personalRecordInitializations,
  personalRecords,
  plans,
  profiles,
  withService,
  workoutExerciseSets,
  workoutExercises,
  workouts,
} from "@fitme/db";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { deleteUserData } from "../src/delete-user-data";
import { initializePersonalRecords } from "../src/personal-records";
import { updateProfile } from "../src/profile";
import {
  finishWorkout,
  getWorkout,
  listWorkouts,
  logSet,
  withPersonalRecords,
} from "../src/workouts";
import { deleteTestUsers, withUserTablesLocked } from "./delete-test-users";

/**
 * Personal records awarded by finishWorkout (ADR 0015), through
 * asUser, against a local Supabase stack via the Supavisor pooler as the
 * fitme login. Made-up Clerk-style User ids, unique per run.
 */

const runId = randomUUID().replaceAll("-", "").slice(0, 12);
const users: string[] = [];
let owner = "";

/** A fresh User per test: records compare against all of a User's History. */
const newUser = (name: string) => {
  const userId = `user_svcPr${name}${runId}${users.length}`;
  users.push(userId);

  return userId;
};

const SQUAT = "barbell-back-squat";
const PULL_UP = "pull-up";

/** A set as logged: `[weight, reps]`, either one `null` when not entered. */
type LoggedSet = [weight: number | null, reps: number | null];

interface WorkoutSeed {
  exercises: Record<string, LoggedSet[]>;
  /** Finished an hour after it started; open when `false`. */
  finished?: boolean;
  planId?: string | null;
  startedAt?: string;
  userId?: string;
}

/** A Workout of the User with its sets logged as given. */
const seedWorkout = async ({
  exercises,
  finished = true,
  planId = null,
  startedAt = "2026-10-01T10:00:00Z",
  userId = owner,
}: WorkoutSeed) =>
  await withService(async (tx) => {
    const started = new Date(startedAt);

    const [workout] = await tx
      .insert(workouts)
      .values({
        finishedAt: finished
          ? new Date(started.getTime() + 3_600_000).toISOString()
          : null,
        planId,
        startedAt,
        userId,
      })
      .returning({ id: workouts.id });

    const entries = Object.entries(exercises);

    const seedExercise = async (index: number): Promise<void> => {
      if (index >= entries.length) {
        return;
      }

      const [exerciseSlug, sets] = entries[index];

      const [exercise] = await tx
        .insert(workoutExercises)
        .values({
          exerciseSlug,
          order: index + 1,
          workoutId: workout.id,
        })
        .returning({ id: workoutExercises.id });

      if (sets.length > 0) {
        await tx.insert(workoutExerciseSets).values(
          sets.map(([weight, reps], setIndex) => ({
            loggedAt: started.toISOString(),
            order: setIndex + 1,
            repsCompleted: reps,
            weightCompleted: weight === null ? null : String(weight),
            workoutExerciseId: exercise.id,
          }))
        );
      }

      await seedExercise(index + 1);
    };

    await seedExercise(0);

    return workout.id;
  });

const finish = async (workoutId: string, userId = owner) =>
  await asUser(userId, async (tx) => await finishWorkout(tx, workoutId));

/** The records History shows for a Workout of the User. */
const recordsOf = async (workoutId: string, userId = owner) => {
  const page = await asUser(
    userId,
    async (tx) =>
      await listWorkouts(tx, { limit: 50, offset: 0, status: "all" })
  );

  return page.workouts.find(({ id }) => id === workoutId)?.personal_records;
};

/** Seeds an open Workout, finishes it, and answers its records. */
const finishWith = async (seed: WorkoutSeed) => {
  const workoutId = await seedWorkout({
    finished: false,
    startedAt: "2026-10-20T10:00:00Z",
    ...seed,
  });

  await finish(workoutId, seed.userId);

  return { records: await recordsOf(workoutId, seed.userId), workoutId };
};

const initialize = async (userId = owner) =>
  await asUser(
    userId,
    async (tx) => await initializePersonalRecords(tx, userId)
  );

const deferred = () => {
  const signal = new EventTarget();

  return {
    promise: once(signal, "resolved"),
    resolve: () => {
      signal.dispatchEvent(new Event("resolved"));
    },
  };
};

const finishRecordsWith = async (seed: WorkoutSeed) => {
  const result = await finishWith(seed);

  return result.records;
};

const seedWorkouts = async (seeds: WorkoutSeed[]): Promise<void> => {
  if (seeds.length === 0) {
    return;
  }

  const [seed, ...remaining] = seeds;

  await seedWorkout(seed);
  await seedWorkouts(remaining);
};

const countRecords = async () =>
  await withService((tx) =>
    tx.$count(personalRecords, eq(personalRecords.userId, owner))
  );

describe("personal records", () => {
  beforeEach(() => {
    owner = newUser("Owner");
  });

  afterAll(async () => {
    await deleteTestUsers(users);
  });

  describe("the backend's writes", () => {
    const refused = { cause: { code: "42501" } };
    const exercises: WorkoutSeed["exercises"] = { [SQUAT]: [[100, 5]] };

    const award = async (workoutId: string, userId = owner) =>
      await asUser(owner, async (tx) => {
        await tx.insert(personalRecords).values({
          exerciseSlug: SQUAT,
          kind: "weight",
          reps: 5,
          userId,
          weight: "100",
          workoutId,
        });
      });

    const move = async (recordOf: string, workoutId: string) =>
      await asUser(owner, async (tx) => {
        await tx
          .update(personalRecords)
          .set({ workoutId })
          .where(eq(personalRecords.workoutId, recordOf));
      });

    const rewrite = async (workoutId: string, userId: string) =>
      await asUser(userId, (tx) =>
        tx
          .update(personalRecords)
          .set({ reps: 6 })
          .where(eq(personalRecords.workoutId, workoutId))
          .returning({ reps: personalRecords.reps })
      );

    const remove = async (workoutId: string, userId: string) =>
      await asUser(userId, (tx) =>
        tx
          .delete(personalRecords)
          .where(eq(personalRecords.workoutId, workoutId))
          .returning({ reps: personalRecords.reps })
      );

    it("only award the caller a record of their own finished Workout", async () => {
      const other = newUser("Other");
      const finished = await seedWorkout({ exercises });
      const open = await seedWorkout({ exercises, finished: false });
      const foreign = await seedWorkout({ exercises, userId: other });

      await expect(award(open)).rejects.toMatchObject(refused);
      await expect(award(foreign)).rejects.toMatchObject(refused);
      await expect(award(finished, other)).rejects.toMatchObject(refused);
      await award(finished);
      await expect(move(finished, open)).rejects.toMatchObject(refused);
      await expect(countRecords()).resolves.toBe(1);
    });

    it("only change or remove the caller's own records", async () => {
      const other = newUser("Other");
      const finished = await seedWorkout({ exercises });
      await award(finished);

      await expect(rewrite(finished, other)).resolves.toStrictEqual([]);
      await expect(remove(finished, other)).resolves.toStrictEqual([]);
      await expect(rewrite(finished, owner)).resolves.toStrictEqual([
        { reps: 6 },
      ]);
      await expect(remove(finished, owner)).resolves.toStrictEqual([
        { reps: 6 },
      ]);
    });
  });

  describe("historical Personal record initialization", () => {
    it("initializes evidence older than a 50-workout resource page", async () => {
      await seedWorkout({
        exercises: { [SQUAT]: [[100, 5]] },
        startedAt: "2024-01-01T10:00:00Z",
      });

      await seedWorkouts(
        Array.from({ length: 55 }, (_, index) => ({
          exercises: { [SQUAT]: [[110, 5]] },
          startedAt: new Date(Date.UTC(2024, 1, 1, 10, index)).toISOString(),
        }))
      );

      await initialize();

      const olderPage = await asUser(
        owner,
        async (tx) =>
          await listWorkouts(tx, {
            limit: 50,
            offset: 50,
            status: "finished",
          })
      );

      expect(olderPage.total).toBe(56);
      expect(
        olderPage.workouts.flatMap((workout) => workout.personal_records)
      ).toStrictEqual([
        { exercise_slug: SQUAT, kind: "weight", reps: 5, weight: 110 },
      ]);
    });

    it("evaluates all History in finish order across Plans, retaining first baselines and ties", async () => {
      const [planA, planB] = await withService((tx) =>
        tx
          .insert(plans)
          .values(
            ["A", "B"].map((name) => ({
              frequency: 3,
              goal: "strength",
              name,
              place: "gym",
              userId: owner,
            }))
          )
          .returning({ id: plans.id })
      );

      // Seed out of order, all well outside the current month/chart window.
      const heavier = await seedWorkout({
        exercises: { [SQUAT]: [[110, 3]] },
        planId: planB.id,
        startedAt: "2025-04-03T10:00:00Z",
      });

      const baseline = await seedWorkout({
        exercises: {
          [SQUAT]: [
            [100, 5],
            [100, 6],
          ],
        },
        planId: planA.id,
        startedAt: "2025-01-01T10:00:00Z",
      });

      const reps = await seedWorkout({
        exercises: { [SQUAT]: [[100, 7]] },
        planId: planB.id,
        startedAt: "2025-03-02T10:00:00Z",
      });

      const tie = await seedWorkout({
        exercises: { [SQUAT]: [[110, 3]] },
        startedAt: "2025-05-04T10:00:00Z",
      });

      await initialize();
      await expect(recordsOf(baseline)).resolves.toStrictEqual([]);
      await expect(recordsOf(reps)).resolves.toStrictEqual([
        { exercise_slug: SQUAT, kind: "reps", reps: 7, weight: 100 },
      ]);
      await expect(recordsOf(heavier)).resolves.toStrictEqual([
        { exercise_slug: SQUAT, kind: "weight", reps: 3, weight: 110 },
      ]);
      await expect(recordsOf(tie)).resolves.toStrictEqual([]);
      await expect(initialize()).resolves.toStrictEqual({
        alreadyInitialized: true,
      });
    });

    it("handles missing results, bodyweight reps and weighted transitions without using open workouts", async () => {
      const missing = await seedWorkout({
        exercises: {
          [PULL_UP]: [
            [null, 50],
            [20, 0],
            [30, null],
          ],
        },
      });

      const baseline = await seedWorkout({
        exercises: {
          [PULL_UP]: [
            [0, 8],
            [0, 10],
          ],
        },
        startedAt: "2026-10-02T10:00:00Z",
      });

      const reps = await seedWorkout({
        exercises: { [PULL_UP]: [[0, 11]] },
        startedAt: "2026-10-03T10:00:00Z",
      });

      const weighted = await seedWorkout({
        exercises: { [PULL_UP]: [[0.01, 1]] },
        startedAt: "2026-10-04T10:00:00Z",
      });

      const bodyweight = await seedWorkout({
        exercises: { [PULL_UP]: [[0, 100]] },
        startedAt: "2026-10-05T10:00:00Z",
      });

      const open = await seedWorkout({
        exercises: { [PULL_UP]: [[100, 10]] },
        finished: false,
      });

      await initialize();
      await expect(
        Promise.all(
          [missing, baseline, bodyweight, open].map(
            async (id) => await recordsOf(id)
          )
        )
      ).resolves.toStrictEqual([[], [], [], []]);
      await expect(recordsOf(reps)).resolves.toStrictEqual([
        { exercise_slug: PULL_UP, kind: "reps", reps: 11, weight: 0 },
      ]);
      await expect(recordsOf(weighted)).resolves.toStrictEqual([
        { exercise_slug: PULL_UP, kind: "weight", reps: 1, weight: 0.01 },
      ]);
    });

    it("uses finish chronology at database precision, rather than insertion or start order", async () => {
      const baseline = await seedWorkout({
        exercises: { [SQUAT]: [[100, 5]] },
        startedAt: "2026-01-03T10:00:00Z",
      });

      const later = await seedWorkout({
        exercises: { [SQUAT]: [[110, 3]] },
        startedAt: "2026-01-01T10:00:00Z",
      });

      await withService(async (tx) => {
        await tx
          .update(workouts)
          .set({ finishedAt: sql`'2026-01-04T10:00:00.000001Z'::timestamptz` })
          .where(eq(workouts.id, baseline));
        await tx
          .update(workouts)
          .set({ finishedAt: sql`'2026-01-04T10:00:00.000002Z'::timestamptz` })
          .where(eq(workouts.id, later));
      });
      await initialize();
      await expect(recordsOf(baseline)).resolves.toStrictEqual([]);
      await expect(recordsOf(later)).resolves.toStrictEqual([
        { exercise_slug: SQUAT, kind: "weight", reps: 3, weight: 110 },
      ]);
    });

    it("rolls an interrupted transaction back and retries all History without partial awards", async () => {
      await seedWorkout({ exercises: { [SQUAT]: [[100, 5]] } });

      const improved = await seedWorkout({
        exercises: { [SQUAT]: [[110, 5]] },
        startedAt: "2026-10-02T10:00:00Z",
      });

      await expect(
        asUser(owner, async (tx) => {
          await initializePersonalRecords(tx, owner);
          throw new Error("interrupted before commit");
        })
      ).rejects.toThrow("interrupted before commit");
      await expect(recordsOf(improved)).resolves.toStrictEqual([]);
      await expect(initialize()).resolves.toStrictEqual({
        alreadyInitialized: false,
      });
      await expect(recordsOf(improved)).resolves.toStrictEqual([
        { exercise_slug: SQUAT, kind: "weight", reps: 5, weight: 110 },
      ]);
    });

    it("preserves existing new awards and does not reinterpret baselines after a workout is deleted", async () => {
      const baseline = await seedWorkout({
        exercises: { [SQUAT]: [[100, 5]] },
      });

      const historical = await seedWorkout({
        exercises: { [SQUAT]: [[110, 5]] },
        startedAt: "2026-10-02T10:00:00Z",
      });

      const { workoutId } = await finishWith({
        exercises: { [SQUAT]: [[120, 3]] },
      });

      const retained = await withService((tx) =>
        tx
          .select()
          .from(personalRecords)
          .where(eq(personalRecords.workoutId, workoutId))
      );

      const runs = await Promise.all([initialize(), initialize()]);
      expect(runs).toStrictEqual(
        expect.arrayContaining([
          { alreadyInitialized: false },
          { alreadyInitialized: true },
        ])
      );
      await expect(
        withService((tx) =>
          tx
            .select()
            .from(personalRecords)
            .where(eq(personalRecords.workoutId, workoutId))
        )
      ).resolves.toStrictEqual(retained);
      await asUser(owner, (tx) =>
        tx.delete(workouts).where(eq(workouts.id, baseline))
      );
      await initialize();
      await expect(recordsOf(historical)).resolves.toStrictEqual([
        { exercise_slug: SQUAT, kind: "weight", reps: 5, weight: 110 },
      ]);
      // Even if every original workout disappears, the completion stays.
      await asUser(owner, (tx) => tx.delete(workouts));
      await expect(initialize()).resolves.toStrictEqual({
        alreadyInitialized: true,
      });
      await expect(
        finishRecordsWith({ exercises: { [SQUAT]: [[100, 5]] } })
      ).resolves.toStrictEqual([]);
    });

    it("isolates Users, removes completion with account data, and refuses a retired identity", async () => {
      const other = newUser("Other");
      await seedWorkout({ exercises: { [SQUAT]: [[300, 10]] }, userId: other });
      await seedWorkout({ exercises: { [SQUAT]: [[100, 5]] } });

      const improved = await seedWorkout({
        exercises: { [SQUAT]: [[110, 5]] },
        startedAt: "2026-10-02T10:00:00Z",
      });

      await initialize();
      await expect(recordsOf(improved)).resolves.toHaveLength(1);
      await expect(
        asUser(other, (tx) => tx.select().from(personalRecordInitializations))
      ).resolves.toStrictEqual([]);
      await expect(initialize(other)).resolves.toStrictEqual({
        alreadyInitialized: false,
      });
      await withUserTablesLocked(async (tx) => {
        await deleteUserData(tx, owner);
      });
      await expect(
        withService((tx) =>
          tx.$count(
            personalRecordInitializations,
            eq(personalRecordInitializations.userId, owner)
          )
        )
      ).resolves.toBe(0);
      await expect(initialize()).rejects.toThrow(
        'Failed query: insert into "personal_record_initializations"'
      );
    });

    it("retains initialized awards through conversion and never turns rounding or a retry into a PR", async () => {
      await withService((tx) =>
        tx.insert(profiles).values({
          age: 30,
          gender: "male",
          height: "70",
          measurementSystem: "us",
          userId: owner,
          weight: "180",
        })
      );
      await seedWorkout({ exercises: { [SQUAT]: [[185, 7]] } });

      const tie = await seedWorkout({
        exercises: { [SQUAT]: [[185, 6]] },
        startedAt: "2026-10-02T10:00:00Z",
      });

      const improved = await seedWorkout({
        exercises: { [SQUAT]: [[185, 8]] },
        startedAt: "2026-10-03T10:00:00Z",
      });

      // Existing data may already have been converted: use what remains today.
      await asUser(
        owner,
        async (tx) =>
          await updateProfile(tx, owner, { measurement_system: "metric" })
      );
      await initialize();
      await expect(recordsOf(tie)).resolves.toStrictEqual([]);
      await expect(recordsOf(improved)).resolves.toStrictEqual([
        { exercise_slug: SQUAT, kind: "reps", reps: 8, weight: 83.91 },
      ]);
      await asUser(
        owner,
        async (tx) =>
          await updateProfile(tx, owner, { measurement_system: "us" })
      );
      await initialize();
      await expect(recordsOf(tie)).resolves.toStrictEqual([]);
      await expect(recordsOf(improved)).resolves.toStrictEqual([
        { exercise_slug: SQUAT, kind: "reps", reps: 8, weight: 185 },
      ]);
      await expect(
        finishRecordsWith({ exercises: { [SQUAT]: [[185, 8]] } })
      ).resolves.toStrictEqual([]);
    });

    it.each(["finish", "conversion"] as const)(
      "serializes initialization with a concurrent %s",
      async (operation) => {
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
        await seedWorkout({ exercises: { [SQUAT]: [[100, 5]] } });

        const historical = await seedWorkout({
          exercises: { [SQUAT]: [[110, 5]] },
          startedAt: "2026-10-02T10:00:00Z",
        });

        const open = await seedWorkout({
          exercises: { [SQUAT]: [[120, 3]] },
          finished: false,
          startedAt: "2026-10-20T10:00:00Z",
        });

        const ready = deferred();
        const gate = deferred();

        const initializing = asUser(owner, async (tx) => {
          await initializePersonalRecords(tx, owner);
          ready.resolve();
          await gate.promise;
        });

        await ready.promise;
        let completed = false;

        const competing = (
          operation === "finish"
            ? finish(open)
            : asUser(
                owner,
                async (tx) =>
                  await updateProfile(tx, owner, { measurement_system: "us" })
              )
        ).then((result) => {
          completed = true;

          return result;
        });

        try {
          await delay(150);
          expect(completed).toBeFalsy();
        } finally {
          gate.resolve();
          await initializing;
          await competing;
        }

        await expect(recordsOf(historical)).resolves.toStrictEqual([
          {
            exercise_slug: SQUAT,
            kind: "weight",
            reps: 5,
            weight: operation === "conversion" ? 242.51 : 110,
          },
        ]);
        await expect(recordsOf(open)).resolves.toStrictEqual(
          operation === "finish"
            ? [{ exercise_slug: SQUAT, kind: "weight", reps: 3, weight: 120 }]
            : []
        );
        await expect(initialize()).resolves.toStrictEqual({
          alreadyInitialized: true,
        });
      }
    );
  });

  describe("finishWorkout's Personal records", () => {
    it("sets a baseline with the first usable results, earning none even for competing sets", async () => {
      const { records } = await finishWith({
        exercises: {
          [SQUAT]: [
            [100, 5],
            [110, 3],
            [110, 4],
          ],
        },
      });

      expect(records).toStrictEqual([]);
    });

    it("earns a weight record for a higher weight than any earlier result, from every Plan and all History", async () => {
      const [planA, planB] = await withService((tx) =>
        tx
          .insert(plans)
          .values(
            ["A", "B"].map((name) => ({
              frequency: 3,
              goal: "strength",
              name,
              place: "gym",
              userId: owner,
            }))
          )
          .returning({ id: plans.id })
      );

      // A year ago, on another Plan: the record to beat
      await seedWorkout({
        exercises: { [SQUAT]: [[120, 3]] },
        planId: planA.id,
        startedAt: "2025-09-01T10:00:00Z",
      });
      await seedWorkout({
        exercises: { [SQUAT]: [[100, 5]] },
        planId: planB.id,
        startedAt: "2026-10-10T10:00:00Z",
      });

      await expect(
        finishRecordsWith({
          exercises: { [SQUAT]: [[110, 8]] },
          planId: planB.id,
        })
      ).resolves.toStrictEqual([]);
      await expect(
        finishRecordsWith({
          exercises: {
            [SQUAT]: [
              [115, 2],
              [122.5, 1],
            ],
          },
          planId: planB.id,
          startedAt: "2026-10-21T10:00:00Z",
        })
      ).resolves.toStrictEqual([
        { exercise_slug: SQUAT, kind: "weight", reps: 1, weight: 122.5 },
      ]);
    });

    it("earns a reps record for more reps at the earlier highest weight, never for more reps at a lower one", async () => {
      await seedWorkout({
        exercises: {
          [SQUAT]: [
            [100, 5],
            [80, 12],
          ],
        },
      });

      await expect(
        finishRecordsWith({
          exercises: {
            [SQUAT]: [
              [90, 20],
              [100, 4],
            ],
          },
        })
      ).resolves.toStrictEqual([]);
      await expect(
        finishRecordsWith({
          exercises: { [SQUAT]: [[100, 6]] },
          startedAt: "2026-10-21T10:00:00Z",
        })
      ).resolves.toStrictEqual([
        { exercise_slug: SQUAT, kind: "reps", reps: 6, weight: 100 },
      ]);
    });

    it("earns nothing for an exact tie", async () => {
      await seedWorkout({ exercises: { [SQUAT]: [[100, 5]] } });
      await expect(
        finishRecordsWith({ exercises: { [SQUAT]: [[100, 5]] } })
      ).resolves.toStrictEqual([]);
    });

    it("awards one record per Exercise that beat its own results", async () => {
      await seedWorkout({
        exercises: { [PULL_UP]: [[0, 8]], [SQUAT]: [[100, 5]] },
      });
      await expect(
        finishRecordsWith({
          exercises: { [PULL_UP]: [[0, 10]], [SQUAT]: [[100, 5]] },
        })
      ).resolves.toStrictEqual([
        { exercise_slug: PULL_UP, kind: "reps", reps: 10, weight: 0 },
      ]);
    });

    it("lets an explicit zero weight earn rep records, but never a missing weight or zero reps", async () => {
      // Missing weights are no evidence: the zero-weight workout is the baseline
      await seedWorkout({ exercises: { [PULL_UP]: [[null, 15]] } });
      await expect(
        finishRecordsWith({
          exercises: { [PULL_UP]: [[0, 8]] },
          startedAt: "2026-10-11T10:00:00Z",
        })
      ).resolves.toStrictEqual([]);

      await expect(
        finishRecordsWith({
          exercises: {
            [PULL_UP]: [
              [null, 30],
              [5, 0],
              [5, null],
            ],
          },
          startedAt: "2026-10-12T10:00:00Z",
        })
      ).resolves.toStrictEqual([]);

      await expect(
        finishRecordsWith({
          exercises: { [PULL_UP]: [[0, 9]] },
          startedAt: "2026-10-13T10:00:00Z",
        })
      ).resolves.toStrictEqual([
        { exercise_slug: PULL_UP, kind: "reps", reps: 9, weight: 0 },
      ]);
    });

    it("never lets bodyweight reps beat a weighted result", async () => {
      await seedWorkout({
        exercises: {
          [PULL_UP]: [
            [0, 12],
            [10, 5],
          ],
        },
      });
      await expect(
        finishRecordsWith({ exercises: { [PULL_UP]: [[0, 30]] } })
      ).resolves.toStrictEqual([]);
    });

    it("compares only with finished Workouts of the same User", async () => {
      const other = newUser("Other");
      await seedWorkout({
        exercises: { [SQUAT]: [[300, 10]] },
        userId: other,
      });
      await seedWorkout({ exercises: { [SQUAT]: [[100, 5]] } });

      const { records, workoutId } = await finishWith({
        exercises: { [SQUAT]: [[105, 5]] },
      });

      expect(records).toStrictEqual([
        { exercise_slug: SQUAT, kind: "weight", reps: 5, weight: 105 },
      ]);
      // Another User sees neither the workout nor its records
      await expect(recordsOf(workoutId, other)).resolves.toBeUndefined();
      await expect(
        asUser(other, (tx) =>
          tx
            .select({ id: personalRecords.id })
            .from(personalRecords)
            .where(eq(personalRecords.workoutId, workoutId))
        )
      ).resolves.toStrictEqual([]);
    });

    it("awards once however often the finish is repeated, concurrently or not", async () => {
      await seedWorkout({ exercises: { [SQUAT]: [[100, 5]] } });

      const workoutId = await seedWorkout({
        exercises: { [SQUAT]: [[110, 5]] },
        finished: false,
        startedAt: "2026-10-20T10:00:00Z",
      });

      const results = await Promise.all([finish(workoutId), finish(workoutId)]);
      expect(
        results.map((result) =>
          result.status === "finished" ? result.alreadyFinished : result.status
        )
      ).toStrictEqual(expect.arrayContaining([false, true]));
      await finish(workoutId);

      await expect(recordsOf(workoutId)).resolves.toStrictEqual([
        { exercise_slug: SQUAT, kind: "weight", reps: 5, weight: 110 },
      ]);
    });

    it("never compares a Workout with itself, so a repeated finish keeps the baseline", async () => {
      const workoutId = await seedWorkout({
        exercises: { [SQUAT]: [[100, 5]] },
        finished: false,
      });

      await finish(workoutId);
      await finish(workoutId);
      await expect(recordsOf(workoutId)).resolves.toStrictEqual([]);

      // The baseline is still 100 × 5: a tie earns nothing, one more rep does
      await expect(
        finishRecordsWith({
          exercises: { [SQUAT]: [[100, 5]] },
          startedAt: "2026-10-21T10:00:00Z",
        })
      ).resolves.toStrictEqual([]);
      await expect(
        finishRecordsWith({
          exercises: { [SQUAT]: [[100, 6]] },
          startedAt: "2026-10-22T10:00:00Z",
        })
      ).resolves.toStrictEqual([
        { exercise_slug: SQUAT, kind: "reps", reps: 6, weight: 100 },
      ]);
    });

    it("keeps earned records through measurement-system changes, converted and rounded, never adding one", async () => {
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
      await seedWorkout({ exercises: { [SQUAT]: [[100, 5]] } });

      const { workoutId } = await finishWith({
        exercises: { [SQUAT]: [[100.5, 5]] },
      });

      await asUser(
        owner,
        async (tx) =>
          await updateProfile(tx, owner, { measurement_system: "us" })
      );
      // 100.5 kg × 2.20462, read with 2 decimals
      await expect(recordsOf(workoutId)).resolves.toStrictEqual([
        { exercise_slug: SQUAT, kind: "weight", reps: 5, weight: 221.56 },
      ]);

      await asUser(
        owner,
        async (tx) =>
          await updateProfile(tx, owner, { measurement_system: "metric" })
      );
      await expect(recordsOf(workoutId)).resolves.toStrictEqual([
        { exercise_slug: SQUAT, kind: "weight", reps: 5, weight: 100.5 },
      ]);

      // Every earlier result converted the same way: the same set is a tie
      await expect(
        finishRecordsWith({
          exercises: { [SQUAT]: [[100.5, 5]] },
          startedAt: "2026-10-21T10:00:00Z",
        })
      ).resolves.toStrictEqual([]);
      await expect(
        withService((tx) =>
          tx.$count(personalRecords, eq(personalRecords.userId, owner))
        )
      ).resolves.toBe(1);
    });

    it("is deleted with the User's data", async () => {
      await seedWorkout({ exercises: { [SQUAT]: [[100, 5]] } });
      await finishWith({ exercises: { [SQUAT]: [[105, 5]] } });

      await expect(countRecords()).resolves.toBe(1);

      await withUserTablesLocked(async (tx) => {
        await deleteUserData(tx, owner);
      });

      await expect(countRecords()).resolves.toBe(0);
    });

    it("includes a log that is committing while the Workout finishes", async () => {
      await seedWorkout({ exercises: { [SQUAT]: [[100, 5]] } });

      const workoutId = await seedWorkout({
        exercises: { [SQUAT]: [[90, 5]] },
        finished: false,
      });

      const [set] = await asUser(owner, (tx) =>
        tx
          .select({ id: workoutExerciseSets.id })
          .from(workoutExerciseSets)
          .innerJoin(
            workoutExercises,
            eq(workoutExercises.id, workoutExerciseSets.workoutExerciseId)
          )
          .where(eq(workoutExercises.workoutId, workoutId))
      );

      const gate = deferred();
      const ready = deferred();

      const logging = asUser(owner, async (tx) => {
        const result = await logSet(tx, {
          repsCompleted: 5,
          setId: set.id,
          weightCompleted: 110,
        });

        ready.resolve();
        await gate.promise;

        return result;
      });

      await ready.promise;
      const finishing = finish(workoutId);

      try {
        // Give a finish that does not serialize with the log time to read the
        // previously committed set. Correct finishes wait for the log's commit.
        await Promise.race([finishing, delay(250)]);
      } finally {
        gate.resolve();
      }

      const logResult = await logging;
      expect(logResult.status).toBe("logged");

      const finishResult = await finishing;
      expect(finishResult.status).toBe("finished");
      await expect(recordsOf(workoutId)).resolves.toStrictEqual([
        { exercise_slug: SQUAT, kind: "weight", reps: 5, weight: 110 },
      ]);
    });

    it("still ties with a weight that drifted by 0.01 when conversions kept 2 decimals", async () => {
      // 185 lbs, switched to metric and back before FIT-1442
      await seedWorkout({ exercises: { [SQUAT]: [[184.99, 7]] } });

      await expect(
        finishRecordsWith({ exercises: { [SQUAT]: [[185, 7]] } })
      ).resolves.toStrictEqual([]);
      await expect(
        finishRecordsWith({ exercises: { [SQUAT]: [[185, 8]] } })
      ).resolves.toStrictEqual([
        { exercise_slug: SQUAT, kind: "reps", reps: 8, weight: 185 },
      ]);
    });

    it("does not turn an imperial tie into a weight record after a unit round trip", async () => {
      await withService((tx) =>
        tx.insert(profiles).values({
          age: 30,
          gender: "male",
          height: "70",
          measurementSystem: "us",
          userId: owner,
          weight: "180",
        })
      );
      await seedWorkout({ exercises: { [SQUAT]: [[185, 7]] } });
      await asUser(
        owner,
        async (tx) =>
          await updateProfile(tx, owner, { measurement_system: "metric" })
      );
      await asUser(
        owner,
        async (tx) =>
          await updateProfile(tx, owner, { measurement_system: "us" })
      );

      await expect(
        finishRecordsWith({ exercises: { [SQUAT]: [[185, 5]] } })
      ).resolves.toStrictEqual([]);
      // The converted baseline's higher rep count still applies even once an
      // unconverted tie at 185 lb is in History.
      await expect(
        finishRecordsWith({ exercises: { [SQUAT]: [[185, 6]] } })
      ).resolves.toStrictEqual([]);
      await expect(
        finishRecordsWith({ exercises: { [SQUAT]: [[185, 8]] } })
      ).resolves.toStrictEqual([
        { exercise_slug: SQUAT, kind: "reps", reps: 8, weight: 185 },
      ]);
    });
  });

  describe("a Workout read with its records", () => {
    /** Finishes the open workout and reads it with its records, in one transaction. */
    const finishAndRead = async (workoutId: string, userId = owner) =>
      await asUser(userId, async (tx) => {
        const finished = await finishWorkout(tx, workoutId);

        if (finished.status !== "finished") {
          throw new Error(`Workout ${workoutId} wasn't finished`);
        }

        return {
          finished,
          read: await withPersonalRecords(tx, userId, finished.workout),
        };
      });

    const readWithRecords = async (workoutId: string, userId = owner) =>
      await asUser(userId, async (tx) => {
        const workout = await getWorkout(tx, workoutId);

        return workout === null
          ? null
          : await withPersonalRecords(tx, userId, workout);
      });

    it("answers the records a finish awarded, read in the finish's own transaction", async () => {
      await seedWorkout({
        exercises: { [PULL_UP]: [[0, 8]], [SQUAT]: [[100, 5]] },
        startedAt: "2026-10-01T10:00:00Z",
      });

      const workoutId = await seedWorkout({
        exercises: { [SQUAT]: [[105, 5]], [PULL_UP]: [[0, 10]] },
        finished: false,
        startedAt: "2026-10-20T10:00:00Z",
      });

      const { finished, read } = await finishAndRead(workoutId);

      expect(read.personal_records).toStrictEqual([
        { exercise_slug: SQUAT, kind: "weight", reps: 5, weight: 105 },
        { exercise_slug: PULL_UP, kind: "reps", reps: 10, weight: 0 },
      ]);
      expect(read).toStrictEqual({
        ...finished.workout,
        personal_records: read.personal_records,
      });
      // The services' own workout read keeps its output.
      expect(finished.workout).not.toHaveProperty("personal_records");
      await expect(readWithRecords(workoutId)).resolves.toStrictEqual(read);
      await expect(recordsOf(workoutId)).resolves.toStrictEqual(
        read.personal_records
      );
    });

    it("answers a bodyweight record with weight 0", async () => {
      await seedWorkout({ exercises: { [PULL_UP]: [[0, 8]] } });

      const workoutId = await seedWorkout({
        exercises: {
          [PULL_UP]: [
            [null, 4],
            [0, 12],
          ],
        },
        finished: false,
        startedAt: "2026-10-20T10:00:00Z",
      });

      const { read } = await finishAndRead(workoutId);

      expect(read.personal_records).toStrictEqual([
        { exercise_slug: PULL_UP, kind: "reps", reps: 12, weight: 0 },
      ]);
    });

    it("answers an empty list for an open Workout and for a baseline", async () => {
      const open = await seedWorkout({
        exercises: { [SQUAT]: [[100, 5]] },
        finished: false,
      });

      await expect(readWithRecords(open)).resolves.toMatchObject({
        personal_records: [],
        status: "in_progress",
      });

      const { read } = await finishAndRead(open);

      expect(read.personal_records).toStrictEqual([]);
      await expect(readWithRecords(open)).resolves.toMatchObject({
        personal_records: [],
        status: "finished",
      });
    });

    it("never answers another User's records", async () => {
      const other = newUser("Other");
      await seedWorkout({ exercises: { [SQUAT]: [[100, 5]] } });

      const workoutId = await seedWorkout({
        exercises: { [SQUAT]: [[105, 5]] },
        finished: false,
        startedAt: "2026-10-20T10:00:00Z",
      });

      const { finished, read } = await finishAndRead(workoutId);

      expect(read.personal_records).toHaveLength(1);
      // RLS hides them from the other User...
      await expect(
        asUser(
          other,
          async (tx) => await withPersonalRecords(tx, other, finished.workout)
        )
      ).resolves.toMatchObject({ personal_records: [] });
      // ...and the User id filter does too, where RLS doesn't apply.
      await expect(
        withService(
          async (tx) => await withPersonalRecords(tx, other, finished.workout)
        )
      ).resolves.toMatchObject({ personal_records: [] });
      await expect(
        withService(
          async (tx) => await withPersonalRecords(tx, owner, finished.workout)
        )
      ).resolves.toStrictEqual(read);
    });
  });
});
