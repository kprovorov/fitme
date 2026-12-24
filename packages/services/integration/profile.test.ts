import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { setTimeout } from "node:timers/promises";

import type { MeasurementSystem } from "@fitme/core/models";
import {
  asUser,
  plans,
  profiles,
  withService,
  routineExerciseSets,
  routineExercises,
  workoutSessionExerciseSets,
  workoutSessionExercises,
  workoutSessions,
  routines,
} from "@fitme/db";
import { asc, eq, inArray, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { getProfile, lockProfileUnits, updateProfile } from "../src/profile";

/**
 * getProfile and updateProfile through asUser, against a local Supabase stack via the Supavisor
 * pooler as the fitme login. Made-up Clerk-style User ids, unique per run.
 */

const runId = randomUUID().replaceAll("-", "").slice(0, 12);
const metric = `user_svcProfMetric${runId}`;
const imperial = `user_svcProfUs${runId}`;
const noProfile = `user_svcProfNone${runId}`;

// ------------------------------------------------------------
// updateProfile
// ------------------------------------------------------------

const NUMERIC_OUT_OF_RANGE = "22003";

const updaters: string[] = [];
const exerciseSlug = `test-row-profile-${runId}`;

/** A fresh made-up User id for one test, cleaned up after the suite. */
const newUser = (label: string) => {
  const userId = `user_svcProfUpd${label}${runId}`;
  updaters.push(userId);

  return userId;
};

interface SeedOptions {
  height?: string;
  /** A Workout Session set's completed weight; numeric(8,2). */
  sessionWeightCompleted?: string;
  system: string;
  weight?: string;
}

/**
 * A User with a Profile, a Plan with one set, a finished Workout Session of
 * that Plan's Routine with two sets (one not logged), and a Workout Session
 * whose Routine is gone.
 */
const seedUser = async (
  userId: string,
  {
    height = "180",
    sessionWeightCompleted = "57.5",
    system,
    weight = "100",
  }: SeedOptions
) => {
  await withService(async (tx) => {
    await tx.insert(profiles).values({
      age: 30,
      gender: "male",
      height,
      measurementSystem: system,
      userId,
      weight,
    });

    const [plan] = await tx
      .insert(plans)
      .values({ frequency: 3, goal: "strength", place: "gym", userId })
      .returning({ id: plans.id });

    const [routine] = await tx
      .insert(routines)
      .values({ description: "Pull", name: "A", order: 1, planId: plan.id })
      .returning({ id: routines.id });

    const [routineExercise] = await tx
      .insert(routineExercises)
      .values({ exerciseSlug, order: 1, routineId: routine.id })
      .returning({ id: routineExercises.id });

    await tx.insert(routineExerciseSets).values({
      order: 1,
      repsRecommended: 5,
      restRecommended: 120,
      weightRecommended: "60",
      routineExerciseId: routineExercise.id,
    });

    const sessions = await tx
      .insert(workoutSessions)
      .values([
        {
          finishedAt: "2026-10-01T01:00:00Z",
          planId: plan.id,
          startedAt: "2026-10-01T00:00:00Z",
          userId,
          routineId: routine.id,
        },
        // Its Routine was recreated by a Plan update
        {
          finishedAt: "2026-09-01T01:00:00Z",
          planId: plan.id,
          startedAt: "2026-09-01T00:00:00Z",
          userId,
          routineId: null,
        },
      ])
      .returning({ id: workoutSessions.id });

    const sessionExercises = await tx
      .insert(workoutSessionExercises)
      .values(
        sessions.map(({ id }) => ({
          exerciseSlug,
          order: 1,
          workoutSessionId: id,
        }))
      )
      .returning({ id: workoutSessionExercises.id });

    await tx.insert(workoutSessionExerciseSets).values(
      sessionExercises.flatMap(({ id }) => [
        {
          order: 1,
          weightCompleted: sessionWeightCompleted,
          weightRecommended: "60",
          workoutSessionExerciseId: id,
        },
        {
          order: 2,
          weightCompleted: null,
          weightRecommended: "62.5",
          workoutSessionExerciseId: id,
        },
      ])
    );
  });
};

/** Every stored height and weight of the User, read past RLS. */
const storedValues = async (userId: string) =>
  await withService(async (tx) => {
    const [profile] = await tx
      .select({
        age: profiles.age,
        gender: profiles.gender,
        height: profiles.height,
        measurementSystem: profiles.measurementSystem,
        weight: profiles.weight,
      })
      .from(profiles)
      .where(eq(profiles.userId, userId));

    const planSets = await tx
      .select({ weightRecommended: routineExerciseSets.weightRecommended })
      .from(routineExerciseSets)
      .innerJoin(
        routineExercises,
        eq(routineExercises.id, routineExerciseSets.routineExerciseId)
      )
      .innerJoin(routines, eq(routines.id, routineExercises.routineId))
      .innerJoin(plans, eq(plans.id, routines.planId))
      .where(eq(plans.userId, userId));

    const sessionSets = await tx
      .select({
        linked: sql<boolean>`${workoutSessions.routineId} is not null`,
        weightCompleted: workoutSessionExerciseSets.weightCompleted,
        weightRecommended: workoutSessionExerciseSets.weightRecommended,
      })
      .from(workoutSessionExerciseSets)
      .innerJoin(
        workoutSessionExercises,
        eq(
          workoutSessionExercises.id,
          workoutSessionExerciseSets.workoutSessionExerciseId
        )
      )
      .innerJoin(
        workoutSessions,
        eq(workoutSessions.id, workoutSessionExercises.workoutSessionId)
      )
      .where(eq(workoutSessions.userId, userId))
      .orderBy(
        asc(workoutSessions.startedAt),
        workoutSessionExerciseSets.order
      );

    return { planSets, profile, sessionSets };
  });

/** The stored values `seedUser` leaves, in one system's units. */
interface Stored {
  completed: string;
  height: string;
  plan: string;
  plan2: string;
  weight: string;
}

/** `seedUser` with a height of 70.5 and a weight of 181.37, as stored. */
const unconverted: Stored = {
  completed: "57.50",
  height: "70.50",
  plan: "60.00",
  plan2: "62.50",
  weight: "181.37",
};

/**
 * `unconverted` metric -> us/uk: weights times 2.20462, heights times
 * 0.393701, rounded to 2 decimals.
 */
const toImperial: Stored = {
  completed: "126.77",
  height: "27.76",
  plan: "132.28",
  plan2: "137.79",
  weight: "399.85",
};

/** `unconverted` us/uk -> metric: divided by the same factors, at numeric precision. */
const toMetric: Stored = {
  completed: "26.08",
  height: "179.07",
  plan: "27.22",
  plan2: "28.35",
  weight: "82.27",
};

/** What `storedValues` reads for a User seeded by `seedUser`, once in `system`. */
const storedAs = (system: MeasurementSystem, values: Stored) => {
  const sessionSets = (linked: boolean) => [
    {
      linked,
      weightCompleted: values.completed,
      weightRecommended: values.plan,
    },
    { linked, weightCompleted: null, weightRecommended: values.plan2 },
  ];

  return {
    planSets: [{ weightRecommended: values.plan }],
    profile: {
      age: 30,
      gender: "male",
      height: values.height,
      measurementSystem: system,
      weight: values.weight,
    },
    sessionSets: [...sessionSets(false), ...sessionSets(true)],
  };
};

/** The Training preferences of a Profile that has none (ADR 0034). */
const noTrainingPreferences = {
  experience_level: null,
  frequency: null,
  goal: null,
  place: null,
  workout_duration: null,
};

const update = async (
  userId: string,
  changes: Parameters<typeof updateProfile>[2]
) =>
  await asUser(userId, async (tx) => await updateProfile(tx, userId, changes));

// ------------------------------------------------------------
// lockProfileUnits
// ------------------------------------------------------------

/** How long a blocked statement is given to show it's waiting. */
const BLOCKED_FOR_MS = 300;

/** Whether `promise` is still pending after BLOCKED_FOR_MS. */
const staysPending = async (promise: Promise<unknown>) => {
  const pending = Symbol("pending");

  const outcome = await Promise.race([
    promise,
    setTimeout(BLOCKED_FOR_MS, pending),
  ]);

  return outcome === pending;
};

/** A promise and the function that resolves it. */
const signal = () => {
  const target = new EventTarget();

  return {
    promise: once(target, "signal"),
    resolve: () => {
      target.dispatchEvent(new Event("signal"));
    },
  };
};

/** The weight unit `lockProfileUnits` answers, `null` without a Profile. */
const lockedWeightUnit = async (
  tx: Parameters<typeof lockProfileUnits>[0],
  userId: string
) => await lockProfileUnits(tx, userId).then((units) => units?.weight ?? null);

describe("profile", () => {
  beforeAll(async () => {
    await withService((tx) =>
      tx.insert(profiles).values([
        {
          age: 30,
          gender: "female",
          height: "170.5",
          measurementSystem: "metric",
          userId: metric,
          weight: "60.25",
        },
        {
          age: 41,
          gender: "male",
          height: "70",
          measurementSystem: "us",
          userId: imperial,
          weight: "180",
        },
      ])
    );
  });

  afterAll(async () => {
    await withService((tx) =>
      tx.delete(profiles).where(inArray(profiles.userId, [metric, imperial]))
    );
    await withService(async (tx) => {
      await tx
        .delete(workoutSessions)
        .where(inArray(workoutSessions.userId, updaters));
      await tx.delete(plans).where(inArray(plans.userId, updaters));
      await tx.delete(profiles).where(inArray(profiles.userId, updaters));
    });
  });

  describe("reading profiles", () => {
    it("returns the User's own Profile with metric units", async () => {
      await expect(
        asUser(metric, async (tx) => await getProfile(tx, metric))
      ).resolves.toStrictEqual({
        ...noTrainingPreferences,
        age: 30,
        gender: "female",
        height: 170.5,
        measurement_system: "metric",
        units: { height: "cm", weight: "kg" },
        weight: 60.25,
      });
    });

    it("returns imperial units for the us measurement system", async () => {
      await expect(
        asUser(imperial, async (tx) => await getProfile(tx, imperial))
      ).resolves.toStrictEqual({
        ...noTrainingPreferences,
        age: 41,
        gender: "male",
        height: 70,
        measurement_system: "us",
        units: { height: "in", weight: "lbs" },
        weight: 180,
      });
    });

    it("never shows another User's Profile", async () => {
      await expect(
        asUser(metric, async (tx) => await getProfile(tx, imperial))
      ).resolves.toBeNull();
    });

    it("returns null when the User has no Profile yet", async () => {
      await expect(
        asUser(noProfile, async (tx) => await getProfile(tx, noProfile))
      ).resolves.toBeNull();
    });
  });

  describe("updating profiles", () => {
    it("changes only the given fields and returns the Profile", async () => {
      const userId = newUser("Fields");
      await seedUser(userId, { system: "metric" });
      const before = await storedValues(userId);

      await expect(
        update(userId, { age: 31, weight: 98.5 })
      ).resolves.toStrictEqual({
        ...noTrainingPreferences,
        age: 31,
        gender: "male",
        height: 180,
        measurement_system: "metric",
        units: { height: "cm", weight: "kg" },
        weight: 98.5,
      });
      await expect(
        update(userId, { gender: "female", height: 181.25 })
      ).resolves.toMatchObject({ gender: "female", height: 181.25 });

      const after = await storedValues(userId);
      expect(after.profile).toStrictEqual({
        age: 31,
        gender: "female",
        height: "181.25",
        measurementSystem: "metric",
        weight: "98.50",
      });
      expect(after.planSets).toStrictEqual(before.planSets);
      expect(after.sessionSets).toStrictEqual(before.sessionSets);
    });

    it("returns the Profile unchanged when nothing is given", async () => {
      const userId = newUser("Nothing");
      await seedUser(userId, { system: "us" });

      await expect(update(userId, {})).resolves.toMatchObject({
        measurement_system: "us",
        weight: 100,
      });
    });

    it("converts every stored weight from metric to us", async () => {
      const userId = newUser("MetricUs");
      await seedUser(userId, { system: "metric" });

      await expect(
        update(userId, { measurement_system: "us" })
      ).resolves.toStrictEqual({
        ...noTrainingPreferences,
        age: 30,
        gender: "male",
        height: 70.87,
        measurement_system: "us",
        units: { height: "in", weight: "lbs" },
        weight: 220.46,
      });

      const expectedProfile: unknown = expect.objectContaining({
        height: "70.87",
        measurementSystem: "us",
        weight: "220.46",
      });

      await expect(storedValues(userId)).resolves.toStrictEqual({
        planSets: [{ weightRecommended: "132.28" }],
        profile: expectedProfile,
        sessionSets: [
          // Its Routine is gone, but it's still the User's: converted too
          {
            linked: false,
            weightCompleted: "126.77",
            weightRecommended: "132.28",
          },
          { linked: false, weightCompleted: null, weightRecommended: "137.79" },
          {
            linked: true,
            weightCompleted: "126.77",
            weightRecommended: "132.28",
          },
          { linked: true, weightCompleted: null, weightRecommended: "137.79" },
        ],
      });
    });

    it.each([
      ["metric", "us", toImperial],
      ["metric", "uk", toImperial],
      ["us", "metric", toMetric],
      ["uk", "metric", toMetric],
      ["us", "uk", unconverted],
      ["uk", "us", unconverted],
      ["metric", "metric", unconverted],
      ["us", "us", unconverted],
    ] as const)("converts %s -> %s", async (from, to, values) => {
      const userId = newUser(`Svc${from}${to}`);
      await seedUser(userId, {
        height: "70.5",
        system: from,
        weight: "181.37",
      });

      await update(userId, { measurement_system: to });

      await expect(storedValues(userId)).resolves.toStrictEqual(
        storedAs(to, values)
      );
    });

    it("converts an unknown stored system as imperial", async () => {
      const userId = newUser("SvcUnknown");
      await seedUser(userId, {
        height: "70.5",
        system: "imperial",
        weight: "181.37",
      });

      await update(userId, { measurement_system: "metric" });

      await expect(storedValues(userId)).resolves.toStrictEqual(
        storedAs("metric", toMetric)
      );
    });

    it("writes the given weight and height in the new system's units", async () => {
      const userId = newUser("ChangeAndSet");
      await seedUser(userId, { system: "metric" });

      await expect(
        update(userId, { measurement_system: "us", weight: 200 })
      ).resolves.toMatchObject({
        height: 70.87,
        measurement_system: "us",
        weight: 200,
      });
      const { planSets } = await storedValues(userId);
      expect(planSets).toStrictEqual([{ weightRecommended: "132.28" }]);
    });

    it("gives the same result when the same update runs twice", async () => {
      const userId = newUser("Twice");
      await seedUser(userId, { system: "metric" });

      const changes = {
        age: 32,
        measurement_system: "uk",
        weight: 200,
      } as const;

      const first = await update(userId, changes);
      const afterFirst = await storedValues(userId);
      const second = await update(userId, changes);

      expect(second).toStrictEqual(first);
      await expect(storedValues(userId)).resolves.toStrictEqual(afterFirst);
    });

    it("converts once when two conversions run at the same time", async () => {
      const userId = newUser("Concurrent");
      await seedUser(userId, { system: "metric" });

      await Promise.all([
        update(userId, { measurement_system: "us" }),
        update(userId, { measurement_system: "us" }),
      ]);

      await expect(storedValues(userId)).resolves.toMatchObject({
        planSets: [{ weightRecommended: "132.28" }],
        profile: { measurementSystem: "us", weight: "220.46" },
      });
    });

    it("leaves everything unchanged when a conversion fails partway", async () => {
      const userId = newUser("Overflow");
      // Past numeric(8,2) once converted, after the Profile and Plan sets were
      await seedUser(userId, {
        sessionWeightCompleted: "500000",
        system: "metric",
      });
      const before = await storedValues(userId);

      await expect(
        update(userId, { measurement_system: "us" })
      ).rejects.toMatchObject({ cause: { code: NUMERIC_OUT_OF_RANGE } });

      await expect(storedValues(userId)).resolves.toStrictEqual(before);
    });

    it("leaves the conversion undone when a field write fails after it", async () => {
      const userId = newUser("FieldOverflow");
      await seedUser(userId, { system: "metric" });
      const before = await storedValues(userId);

      await expect(
        update(userId, { measurement_system: "us", weight: 10_000_000 })
      ).rejects.toMatchObject({ cause: { code: NUMERIC_OUT_OF_RANGE } });

      await expect(storedValues(userId)).resolves.toStrictEqual(before);
    });

    it("rejects an unknown measurement system without changing anything", async () => {
      const userId = newUser("Invalid");
      await seedUser(userId, { system: "metric" });
      const before = await storedValues(userId);

      // Add an invalid runtime field without claiming it is a MeasurementSystem.
      const changes = Object.defineProperty(
        { weight: 1 },
        "measurement_system",
        {
          enumerable: true,
          value: "imperial",
        }
      );

      await expect(update(userId, changes)).rejects.toThrow(
        "Invalid measurement system: imperial"
      );
      await expect(storedValues(userId)).resolves.toStrictEqual(before);
    });

    it("returns null without a Profile", async () => {
      const userId = newUser("NoProfile");

      await expect(
        update(userId, { measurement_system: "us" })
      ).resolves.toBeNull();
      const { profile } = await storedValues(userId);
      expect(profile).toBeUndefined();
    });

    it("never touches another User's Profile or weights", async () => {
      const userId = newUser("Self");
      const other = newUser("Other");
      await seedUser(userId, { system: "metric" });
      await seedUser(other, { system: "metric" });
      const otherBefore = await storedValues(other);

      // Even when handed another User's id, RLS keeps the caller to their own rows
      await expect(
        asUser(
          userId,
          async (tx) =>
            await updateProfile(tx, other, {
              measurement_system: "us",
              weight: 1,
            })
        )
      ).resolves.toBeNull();
      await update(userId, { measurement_system: "us" });

      await expect(storedValues(other)).resolves.toStrictEqual(otherBefore);
      const { profile } = await storedValues(userId);
      expect(profile?.measurementSystem).toBe("us");
    });
  });

  describe("locking profile units", () => {
    it("answers the units of the User's measurement system, null without a Profile", async () => {
      await expect(
        asUser(metric, async (tx) => await lockProfileUnits(tx, metric))
      ).resolves.toStrictEqual({
        height: "cm",
        weight: "kg",
      });
      await expect(
        asUser(imperial, async (tx) => await lockProfileUnits(tx, imperial))
      ).resolves.toStrictEqual({ height: "in", weight: "lbs" });
      await expect(
        asUser(noProfile, async (tx) => await lockProfileUnits(tx, noProfile))
      ).resolves.toBeNull();
      // RLS hides another User's Profile
      await expect(
        asUser(metric, async (tx) => await lockProfileUnits(tx, imperial))
      ).resolves.toBeNull();
    });

    it("holds off a conversion until the reading transaction ends", async () => {
      const userId = newUser("UnitFirst");
      await seedUser(userId, { system: "metric" });
      const locked = signal();
      const release = signal();

      const reading = asUser(userId, async (tx) => {
        const unit = await lockedWeightUnit(tx, userId);
        locked.resolve();
        await release.promise;

        return unit;
      });

      await locked.promise;

      const conversion = update(userId, { measurement_system: "us" });

      await expect(staysPending(conversion)).resolves.toBeTruthy();
      release.resolve();
      await expect(reading).resolves.toBe("kg");
      const convertedProfile = await conversion;
      expect(convertedProfile?.units.weight).toBe("lbs");
    });

    it("waits for a conversion in progress and answers its new unit", async () => {
      const userId = newUser("ConvertFirst");
      await seedUser(userId, { system: "metric" });
      const converted = signal();
      const release = signal();

      const conversion = asUser(userId, async (tx) => {
        await updateProfile(tx, userId, { measurement_system: "us" });
        converted.resolve();
        await release.promise;
      });

      await converted.promise;

      const reading = asUser(
        userId,
        async (tx) => await lockedWeightUnit(tx, userId)
      );

      await expect(staysPending(reading)).resolves.toBeTruthy();
      release.resolve();
      await conversion;
      await expect(reading).resolves.toBe("lbs");
    });
  });
});
