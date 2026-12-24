import { randomUUID } from "node:crypto";

import type { MeasurementSystem } from "@fitme/core/models";
import {
  asUser,
  personalRecords,
  plans,
  profiles,
  routineExerciseSets,
  routineExercises,
  routines,
  withService,
  workoutSessionExerciseSets,
  workoutSessionExercises,
  workoutSessions,
} from "@fitme/db";
import { asc, eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

import { replaceProfile } from "../src/profile";
import type { WholeProfile } from "../src/profile";
import { deleteTestUsers, withUserTablesLocked } from "./delete-test-users";

/**
 * replaceProfile creating a User's first Profile through asUser, against a
 * local Supabase stack via the Supavisor pooler as the fitme login: the
 * weights a User logged without a Profile are in kilograms, so a first
 * Profile in us or uk converts them (spec "New onboarding", Profile).
 * Made-up Clerk-style User ids, unique per run.
 */

const runId = randomUUID().replaceAll("-", "").slice(0, 12);
const exerciseSlug = `test-row-first-profile-${runId}`;

const users: string[] = [];

/** A fresh made-up User id for one test, cleaned up after the suite. */
const newUser = (label: string) => {
  const userId = `user_svcFirstProf${label}${runId}`;
  users.push(userId);

  return userId;
};

/**
 * A User with no Profile who logged in kilograms: a Plan with one set, a
 * finished Workout Session that earned a Personal record, and an open one
 * with a logged set and one still to do.
 */
const seedUserWithoutProfile = async (userId: string) => {
  await withUserTablesLocked(async (tx) => {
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
      routineExerciseId: routineExercise.id,
      weightRecommended: "60",
    });

    const [finished, open] = await tx
      .insert(workoutSessions)
      .values([
        {
          finishedAt: "2026-10-01T01:00:00Z",
          planId: plan.id,
          routineId: routine.id,
          startedAt: "2026-10-01T00:00:00Z",
          userId,
        },
        {
          planId: plan.id,
          routineId: routine.id,
          startedAt: "2026-10-02T00:00:00Z",
          userId,
        },
      ])
      .returning({ id: workoutSessions.id });

    const sessionExercises = await tx
      .insert(workoutSessionExercises)
      .values(
        [finished, open].map(({ id }) => ({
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
          repsCompleted: 5,
          weightCompleted: "57.5",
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

    await tx.insert(personalRecords).values({
      exerciseSlug,
      kind: "weight",
      reps: 5,
      userId,
      weight: "57.5",
      workoutSessionId: finished.id,
    });
  });
};

/** Every stored height and weight of the User, read past RLS. */
const storedValues = async (userId: string) =>
  await withService(async (tx) => {
    const [profile] = await tx
      .select({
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

    const records = await tx
      .select({ weight: personalRecords.weight })
      .from(personalRecords)
      .where(eq(personalRecords.userId, userId));

    return { planSets, profile, records, sessionSets };
  });

/** The weights `seedUserWithoutProfile` stores, in one unit. */
interface Weights {
  completed: string;
  plan: string;
  plan2: string;
}

const inKilograms: Weights = {
  completed: "57.50",
  plan: "60.00",
  plan2: "62.50",
};

/** `inKilograms` times 2.20462, rounded to 2 decimals. */
const inPounds: Weights = {
  completed: "126.77",
  plan: "132.28",
  plan2: "137.79",
};

/** The weights `storedValues` reads for a seeded User, in one unit. */
const weightsAs = ({ completed, plan, plan2 }: Weights) => {
  const sessionSets = [
    { weightCompleted: completed, weightRecommended: plan },
    { weightCompleted: null, weightRecommended: plan2 },
  ];

  return {
    planSets: [{ weightRecommended: plan }],
    records: [{ weight: completed }],
    // The finished Workout Session, then the open one
    sessionSets: [...sessionSets, ...sessionSets],
  };
};

const wholeProfile = (system: MeasurementSystem): WholeProfile => ({
  age: 30,
  gender: "male",
  height: system === "metric" ? 180 : 70.5,
  measurement_system: system,
  weight: system === "metric" ? 82.5 : 181.37,
});

const replace = async (userId: string, profile: WholeProfile) =>
  await asUser(userId, async (tx) => await replaceProfile(tx, userId, profile));

describe("creating the first Profile", () => {
  afterAll(async () => {
    await deleteTestUsers(users);
  });

  it.each([
    ["us", "converts the weights logged in kilograms", inPounds],
    ["uk", "converts the weights logged in kilograms", inPounds],
    [
      "metric",
      "leaves the weights logged in kilograms as they are",
      inKilograms,
    ],
  ] as const)("in %s %s", async (system, _outcome, weights) => {
    const userId = newUser(`Create${system}`);
    await seedUserWithoutProfile(userId);
    const profile = wholeProfile(system);

    const result = await replace(userId, profile);

    expect(result.created).toBeTruthy();
    // The new Profile's own height and weight are saved as sent
    expect(result.profile).toMatchObject({
      height: profile.height,
      measurement_system: system,
      weight: profile.weight,
    });
    await expect(storedValues(userId)).resolves.toStrictEqual({
      ...weightsAs(weights),
      profile: {
        height: profile.height.toFixed(2),
        measurementSystem: system,
        weight: profile.weight.toFixed(2),
      },
    });
  });

  it("converts nothing more when it runs again", async () => {
    const userId = newUser("Repeat");
    await seedUserWithoutProfile(userId);

    await replace(userId, wholeProfile("us"));
    const repeat = await replace(userId, wholeProfile("us"));

    expect(repeat.created).toBeFalsy();
    await expect(storedValues(userId)).resolves.toMatchObject(
      weightsAs(inPounds)
    );
  });

  it("converts once when two first creates run at the same time", async () => {
    const userId = newUser("Concurrent");
    await seedUserWithoutProfile(userId);

    const results = await Promise.all([
      replace(userId, wholeProfile("us")),
      replace(userId, wholeProfile("us")),
    ]);

    // One created the Profile, the other replaced it once it committed
    expect(results.filter(({ created }) => created)).toHaveLength(1);
    await expect(storedValues(userId)).resolves.toMatchObject(
      weightsAs(inPounds)
    );
  });

  it("replaces an existing Profile as before, converting only a new system", async () => {
    const userId = newUser("Existing");
    await seedUserWithoutProfile(userId);
    await withService((tx) =>
      tx.insert(profiles).values({
        age: 30,
        gender: "male",
        height: "70.5",
        measurementSystem: "us",
        userId,
        weight: "181.37",
      })
    );

    // Already in pounds: the same system converts nothing
    const same = await replace(userId, wholeProfile("us"));

    expect(same.created).toBeFalsy();
    await expect(storedValues(userId)).resolves.toMatchObject(
      weightsAs(inKilograms)
    );

    // A new system converts from the one stored, the Profile's own values included
    const changed = await replace(userId, wholeProfile("metric"));

    expect(changed.created).toBeFalsy();
    await expect(storedValues(userId)).resolves.toStrictEqual({
      ...weightsAs({ completed: "26.08", plan: "27.22", plan2: "28.35" }),
      profile: {
        height: "180.00",
        measurementSystem: "metric",
        weight: "82.50",
      },
    });
  });

  it("never touches another User's weights", async () => {
    const userId = newUser("Self");
    const other = newUser("Other");
    await seedUserWithoutProfile(userId);
    await seedUserWithoutProfile(other);
    const otherBefore = await storedValues(other);

    await replace(userId, wholeProfile("us"));

    await expect(storedValues(other)).resolves.toStrictEqual(otherBefore);
    await expect(storedValues(userId)).resolves.toMatchObject(
      weightsAs(inPounds)
    );
  });
});
