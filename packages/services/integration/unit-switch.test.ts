import { randomUUID } from "node:crypto";

import type { MeasurementSystem } from "@fitme/core/models";
import {
  asUser,
  personalRecords,
  withService,
  workoutExerciseSets,
} from "@fitme/db";
import type { Transaction } from "@fitme/db";
import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

import { getExerciseHistory } from "../src/exercise-history";
import { getLifetimeTotals } from "../src/lifetime-totals";
import { applyPlanUpdate, previewPlanUpdate } from "../src/plan-update";
import { createPlan, getActivePlan, getPlan } from "../src/plans";
import { getProfile, replaceProfile, updateProfile } from "../src/profile";
import {
  addExerciseToWorkout,
  addSetToWorkoutExercise,
  finishWorkout,
  getWorkout,
  listWorkoutHistory,
  listWorkouts,
  logSet,
  startWorkout,
  withPersonalRecords,
  withPreviousSets,
} from "../src/workouts";
import { deleteTestUsers } from "./delete-test-users";

/**
 * Switching the measurement system and back gives a User the heights and
 * weights they had (FIT-1442), read through every service that answers one, via
 * asUser against a local Supabase stack. Made-up Clerk-style User ids, unique
 * per run.
 */

const runId = randomUUID().replaceAll("-", "").slice(0, 12);
const users: string[] = [];

const BENCH = `test-bench-${runId}`;
const DIPS = `test-dips-${runId}`;

/** The weights the ticket saw drift: 130.01, 44.49 and 175.99 after a switch and back. */
const WEIGHTS = [130, 44.5, 176];

/** What the earlier Workout logs, so `WEIGHTS`' highest earns a record. */
const EARLIER_WEIGHTS = [120, 40, 170];

const as = async <T>(userId: string, run: (tx: Transaction) => Promise<T>) =>
  await asUser(userId, run);

/** `run` over each of `values`, one after another. */
const inOrder = async <T>(
  values: readonly T[],
  run: (value: T, index: number) => Promise<unknown>,
  index = 0
): Promise<void> => {
  if (index < values.length) {
    await run(values[index], index);
    await inOrder(values, run, index + 1);
  }
};

const switchTo = async (userId: string, system: MeasurementSystem) =>
  await as(
    userId,
    async (tx) =>
      await updateProfile(tx, userId, { measurement_system: system })
  );

/** Starts a Workout of the Routine and logs its Bench sets with `weights`. */
const startAndLog = async (
  userId: string,
  routineId: string,
  weights: readonly number[]
) => {
  const started = await as(
    userId,
    async (tx) => await startWorkout(tx, routineId)
  );

  if (started.status !== "started") {
    throw new Error(`Not started: ${started.status}`);
  }

  const [bench] = started.workout.exercises;

  await inOrder(weights, async (weightCompleted, index) => {
    await as(
      userId,
      async (tx) =>
        await logSet(tx, {
          repsCompleted: 7,
          setId: bench.sets[index].id,
          weightCompleted,
        })
    );
  });

  return started.workout;
};

const finish = async (userId: string, workoutId: string) =>
  await as(userId, async (tx) => await finishWorkout(tx, workoutId));

/** Adds Dips to an open Workout and logs a set at each of `weights`. */
const addDips = async (
  userId: string,
  workoutId: string,
  weights: readonly number[]
) => {
  const added = await as(
    userId,
    async (tx) =>
      await addExerciseToWorkout(tx, userId, { exerciseSlug: DIPS, workoutId })
  );

  if (added.status !== "added") {
    throw new Error(`Not added: ${added.status}`);
  }

  await inOrder(weights, async (weightCompleted) => {
    await as(
      userId,
      async (tx) =>
        await addSetToWorkoutExercise(tx, userId, {
          repsCompleted: 9,
          weightCompleted,
          workoutExerciseId: added.exercise.id,
        })
    );
  });
};

/**
 * A User on `system` with a Profile, an active Plan with a Bench set at each
 * of `WEIGHTS`, a finished Workout, and a second one, open, with the Bench sets
 * logged at `WEIGHTS` and Dips added at them too.
 */
const newLifter = async (system: MeasurementSystem) => {
  const userId = `user_svcSwitch${system}${runId}${users.length}`;
  users.push(userId);

  await as(
    userId,
    async (tx) =>
      await replaceProfile(tx, userId, {
        age: 30,
        gender: "male",
        height: system === "metric" ? 178.5 : 70.25,
        measurement_system: system,
        weight: 176,
      })
  );

  const plan = await as(
    userId,
    async (tx) =>
      await createPlan(tx, userId, {
        description: "",
        frequency: 3,
        name: "Plan",
        routines: [
          {
            description: "",
            exercises: [
              {
                exercise_slug: BENCH,
                sets: WEIGHTS.map((weight) => ({
                  reps_recommended: 7,
                  rest_recommended: 90,
                  weight_recommended: weight,
                })),
              },
            ],
            name: "A",
          },
        ],
      })
  );

  const [routine] = plan.routines;

  const earlier = await startAndLog(userId, routine.id, EARLIER_WEIGHTS);
  await finish(userId, earlier.id);
  const { id: workoutId } = await startAndLog(userId, routine.id, WEIGHTS);
  await addDips(userId, workoutId, WEIGHTS);

  return { planId: plan.id, routineId: routine.id, userId, workoutId };
};

type Lifter = Awaited<ReturnType<typeof newLifter>>;

/** What every service that answers a height, a weight or a volume says. */
const readEverything = async ({ planId, userId, workoutId }: Lifter) =>
  await as(userId, async (tx) => {
    const profile = await getProfile(tx, userId);
    const plan = await getPlan(tx, userId, planId);
    const activePlan = await getActivePlan(tx, userId);
    const workout = await getWorkout(tx, workoutId);

    if (workout === null) {
      throw new Error("The Workout is gone");
    }

    const previous = await withPreviousSets(tx, userId, workout);
    const records = await withPersonalRecords(tx, userId, workout);

    const page = await listWorkouts(tx, {
      limit: 50,
      offset: 0,
      status: "all",
    });

    const history = await listWorkoutHistory(tx, { limit: 50 });

    const benchHistory = await getExerciseHistory(tx, userId, {
      exerciseSlug: BENCH,
      limit: 50,
      offset: 0,
    });

    const totals = await getLifetimeTotals(tx, userId);
    const planUpdate = await previewPlanUpdate(tx, userId, workoutId);

    return {
      activePlan,
      benchHistory,
      history,
      page,
      plan,
      planUpdate,
      previous,
      profile,
      records,
      totals,
    };
  });

/** Every number anywhere in `value`, with where it is. */
const numbersIn = (value: unknown, at = ""): [string, number][] => {
  if (typeof value === "number") {
    return [[at, value]];
  }

  return typeof value === "object" && value !== null
    ? Object.entries(value).flatMap(([key, child]) =>
        numbersIn(child, `${at}.${key}`)
      )
    : [];
};

const AT_MOST_2_DECIMALS = /^\d+(?:\.\d{1,2})?$/u;

const otherSystem = (system: MeasurementSystem): MeasurementSystem =>
  system === "metric" ? "us" : "metric";

const systems = ["us", "metric"] as const;

/** The weights of the Workout's Bench sets, as `getWorkout` answers them. */
const benchWeights = async (userId: string, workoutId: string) => {
  const workout = await as(
    userId,
    async (tx) => await getWorkout(tx, workoutId)
  );

  return workout?.exercises[0].sets.map((set) => [
    set.weight_recommended,
    set.weight_completed,
  ]);
};

/** The Personal records a finished Workout earned. */
const recordsOf = async (userId: string, workoutId: string) =>
  await as(userId, async (tx) => {
    const { workouts } = await listWorkouts(tx, {
      limit: 50,
      offset: 0,
      status: "all",
    });

    return workouts.find(({ id }) => id === workoutId)?.personal_records;
  });

describe("switching the measurement system", () => {
  afterAll(async () => {
    await deleteTestUsers(users);
  });

  it.each(systems)(
    "gives back every height, weight and volume of a User on %s once they switch back",
    async (system) => {
      const lifter = await newLifter(system);
      await finish(lifter.userId, lifter.workoutId);
      const before = await readEverything(lifter);

      // The fixture really holds what the ticket saw drift, and a record
      expect(before.profile?.weight).toBe(176);
      expect(
        before.plan?.routines[0].exercises[0].sets.map(
          (set) => set.weight_recommended
        )
      ).toStrictEqual(WEIGHTS);
      expect(before.records.personal_records).toStrictEqual([
        { exercise_slug: BENCH, kind: "weight", reps: 7, weight: 176 },
      ]);
      expect(before.planUpdate?.changes).toHaveLength(1);

      // More than once: nothing may build up
      await inOrder([1, 2, 3], async () => {
        await switchTo(lifter.userId, otherSystem(system));
        await switchTo(lifter.userId, system);
      });

      await expect(readEverything(lifter)).resolves.toStrictEqual(before);
    }
  );

  it.each(systems)(
    "answers at most 2 decimals everywhere to a User who left %s",
    async (system) => {
      const lifter = await newLifter(system);
      await finish(lifter.userId, lifter.workoutId);
      await switchTo(lifter.userId, otherSystem(system));

      const numbers = numbersIn(await readEverything(lifter));

      expect(numbers.length).toBeGreaterThan(50);
      expect(
        numbers.filter(([, value]) => !AT_MOST_2_DECIMALS.test(String(value)))
      ).toStrictEqual([]);
    }
  );

  it("adds a volume up from the weights it answers", async () => {
    const lifter = await newLifter("us");
    await finish(lifter.userId, lifter.workoutId);
    await switchTo(lifter.userId, "metric");

    const { page, totals } = await readEverything(lifter);
    // 130, 44.5 and 176 lbs read as 58.97, 20.18 and 79.83 kg: 158.98 kg, 7
    // reps each on Bench and 9 on Dips. Off the stored weights it's 2543.63.
    expect(
      page.workouts.find(({ id }) => id === lifter.workoutId)?.volume
    ).toBe(2543.68);
    // And 120, 40 and 170 lbs: 54.43, 18.14 and 77.11 kg, 7 reps each
    expect(totals.volume).toBe(3591.44);
  });

  it("rounds a weight halfway between two the same way wherever it's read", async () => {
    const lifter = await newLifter("metric");
    await finish(lifter.userId, lifter.workoutId);
    await withService(async (tx) => {
      const workout = await getWorkout(tx, lifter.workoutId);
      const [set] = workout?.exercises[0].sets ?? [];

      // 1.005 is a hair under itself as a double, so a naive rounding is 1
      await tx
        .update(workoutExerciseSets)
        .set({ weightCompleted: "1.005" })
        .where(eq(workoutExerciseSets.id, set.id));
      await tx
        .update(personalRecords)
        .set({ weight: "1.005" })
        .where(eq(personalRecords.workoutId, lifter.workoutId));
    });

    const { page, records } = await readEverything(lifter);

    const [inPage] =
      page.workouts.find(({ id }) => id === lifter.workoutId)
        ?.personal_records ?? [];

    expect(records.exercises[0].sets[0].weight_completed).toBe(1.01);
    expect(records.personal_records[0].weight).toBe(1.01);
    expect(inPage.weight).toBe(1.01);
  });

  it("keeps what a Workout and the Plan Update copy while switched", async () => {
    const { planId, routineId, userId, workoutId } = await newLifter("us");
    await switchTo(userId, "metric");

    // Each copies converted weights: the record, the Plan's new Exercise and
    // the next Workout's targets
    await finish(userId, workoutId);
    await as(
      userId,
      async (tx) => await applyPlanUpdate(tx, userId, workoutId)
    );
    const next = await startAndLog(userId, routineId, []);
    await switchTo(userId, "us");

    await expect(recordsOf(userId, workoutId)).resolves.toStrictEqual([
      { exercise_slug: BENCH, kind: "weight", reps: 7, weight: 176 },
    ]);

    const plan = await as(
      userId,
      async (tx) => await getPlan(tx, userId, planId)
    );

    expect(
      plan?.routines[0].exercises.map((exercise) =>
        exercise.sets.map((set) => set.weight_recommended)
      )
    ).toStrictEqual([WEIGHTS, WEIGHTS]);
    await expect(benchWeights(userId, next.id)).resolves.toStrictEqual(
      WEIGHTS.map((weight) => [weight, null])
    );
  });

  it.each(systems)(
    "earns no record for a User from %s repeating a weight as the other system shows it",
    async (system) => {
      const { routineId, userId, workoutId } = await newLifter(system);
      await finish(userId, workoutId);
      await switchTo(userId, otherSystem(system));

      const shown = await benchWeights(userId, workoutId);

      const repeated = await startAndLog(
        userId,
        routineId,
        (shown ?? []).map(([, completed]) => completed ?? 0)
      );

      await finish(userId, repeated.id);
      await expect(recordsOf(userId, repeated.id)).resolves.toStrictEqual([]);

      // Back home the weight they started from is a tie too
      await switchTo(userId, system);
      const again = await startAndLog(userId, routineId, WEIGHTS);
      await finish(userId, again.id);

      await expect(recordsOf(userId, again.id)).resolves.toStrictEqual([]);
      await expect(recordsOf(userId, workoutId)).resolves.toHaveLength(1);
    }
  );
});
