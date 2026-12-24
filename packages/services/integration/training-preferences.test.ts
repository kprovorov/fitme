import { randomUUID } from "node:crypto";

import { asUser, profiles, withService } from "@fitme/db";
import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

import { deleteUserData } from "../src/delete-user-data";
import { createPlan, getPlan } from "../src/plans";
import { getProfile, replaceProfile, updateProfile } from "../src/profile";
import type { WholeProfile } from "../src/profile";
import { listWeeklyGoalChanges } from "../src/weekly-goals";
import { deleteTestUsers, withUserTablesLocked } from "./delete-test-users";

/**
 * A Profile's Training preferences (ADR 0034) through the Profile services
 * as asUser, against a local Supabase stack via the Supavisor pooler as the
 * fitme login. Made-up Clerk-style User ids, unique per run.
 */

const runId = randomUUID().replaceAll("-", "").slice(0, 12);

const users: string[] = [];

/** A fresh made-up User id for one test, cleaned up after the suite. */
const newUser = (label: string) => {
  const userId = `user_svcTrainPref${label}${runId}`;
  users.push(userId);

  return userId;
};

/** A Profile as an older build saved it, with no Training preferences. */
const seedProfile = async (userId: string) => {
  await withService((tx) =>
    tx.insert(profiles).values({
      age: 30,
      gender: "female",
      height: "170.5",
      measurementSystem: "metric",
      userId,
      weight: "60.25",
    })
  );
};

const change = async (
  userId: string,
  changes: Parameters<typeof updateProfile>[2]
) =>
  await asUser(userId, async (tx) => await updateProfile(tx, userId, changes));

/** A whole Profile as an older build sends it, with no Training preferences. */
const olderBuildProfile: WholeProfile = {
  age: 31,
  gender: "male",
  height: 180,
  measurement_system: "metric",
  weight: 82.5,
};

const replace = async (userId: string, profile: WholeProfile) =>
  await asUser(userId, async (tx) => await replaceProfile(tx, userId, profile));

const read = async (userId: string) =>
  await asUser(userId, async (tx) => await getProfile(tx, userId));

describe("training preferences", () => {
  afterAll(async () => {
    await deleteTestUsers(users);
  });

  it("reads as null on a Profile that has none", async () => {
    const userId = newUser("Read");
    await seedProfile(userId);

    await expect(read(userId)).resolves.toStrictEqual({
      age: 30,
      experience_level: null,
      frequency: null,
      gender: "female",
      goal: null,
      height: 170.5,
      measurement_system: "metric",
      place: null,
      units: { height: "cm", weight: "kg" },
      weight: 60.25,
      workout_duration: null,
    });
  });

  it("are set, cleared with null and kept when left out by a change", async () => {
    const userId = newUser("Change");
    await seedProfile(userId);

    await expect(
      change(userId, {
        experience_level: "intermediate",
        frequency: 4,
        goal: "muscle-gain",
        place: "gym",
        workout_duration: 60,
      })
    ).resolves.toMatchObject({
      age: 30,
      experience_level: "intermediate",
      frequency: 4,
      goal: "muscle-gain",
      place: "gym",
      weight: 60.25,
      workout_duration: 60,
    });

    await change(userId, { frequency: null, goal: "strength-performance" });

    await expect(read(userId)).resolves.toMatchObject({
      experience_level: "intermediate",
      frequency: null,
      goal: "strength-performance",
      place: "gym",
      workout_duration: 60,
    });
  });

  it("are saved by a create that gives them", async () => {
    const userId = newUser("Create");

    const { created, profile } = await replace(userId, {
      ...olderBuildProfile,
      experience_level: "beginner",
      frequency: 3,
      goal: "fat-loss",
      place: "home",
      workout_duration: 45,
    });

    expect(created).toBeTruthy();
    expect(profile).toMatchObject({
      age: 31,
      experience_level: "beginner",
      frequency: 3,
      goal: "fat-loss",
      place: "home",
      workout_duration: 45,
    });
    await expect(read(userId)).resolves.toStrictEqual(profile);
  });

  it("are empty after a create that leaves them out", async () => {
    const userId = newUser("CreateBare");

    const { created, profile } = await replace(userId, olderBuildProfile);

    expect(created).toBeTruthy();
    expect(profile).toMatchObject({
      experience_level: null,
      frequency: null,
      goal: null,
      place: null,
      workout_duration: null,
    });
  });

  it("are kept by a replace that leaves them out, as older builds send it", async () => {
    const userId = newUser("ReplaceBare");
    await seedProfile(userId);
    await change(userId, {
      experience_level: "advanced",
      frequency: 5,
      goal: "recomposition",
      place: "gym",
      workout_duration: 90,
    });

    const { created, profile } = await replace(userId, olderBuildProfile);

    expect(created).toBeFalsy();
    expect(profile).toMatchObject({
      age: 31,
      experience_level: "advanced",
      frequency: 5,
      goal: "recomposition",
      place: "gym",
      weight: 82.5,
      workout_duration: 90,
    });
  });

  it("are set and cleared by a replace that gives them", async () => {
    const userId = newUser("Replace");
    await seedProfile(userId);
    await change(userId, { goal: "muscle-gain", place: "gym" });

    const { profile } = await replace(userId, {
      ...olderBuildProfile,
      frequency: 2,
      goal: null,
    });

    expect(profile).toMatchObject({
      frequency: 2,
      goal: null,
      place: "gym",
    });
  });

  it("are left alone by a change of measurement system", async () => {
    const userId = newUser("Units");
    await seedProfile(userId);
    await change(userId, { frequency: 4, workout_duration: 75 });

    await expect(
      change(userId, { measurement_system: "us" })
    ).resolves.toMatchObject({
      frequency: 4,
      height: 67.13,
      measurement_system: "us",
      weight: 132.83,
      workout_duration: 75,
    });
  });

  it("change no Plan and no Weekly goal", async () => {
    const userId = newUser("Plan");
    await seedProfile(userId);

    const plan = await asUser(
      userId,
      async (tx) =>
        await createPlan(tx, userId, {
          description: "",
          experience_level: "beginner",
          frequency: 3,
          goal: "strength-performance",
          name: "Three days",
          place: "gym",
          routines: [
            {
              description: "",
              exercises: [
                {
                  exercise_slug: `test-row-training-preferences-${runId}`,
                  sets: [
                    {
                      reps_recommended: 8,
                      rest_recommended: 90,
                      weight_recommended: 60,
                    },
                  ],
                },
              ],
              name: "A",
            },
          ],
          workout_duration: 60,
        })
    );

    const weeklyGoals = await asUser(
      userId,
      async (tx) => await listWeeklyGoalChanges(tx, userId)
    );

    await change(userId, {
      experience_level: "advanced",
      frequency: 6,
      goal: "fat-loss",
      place: "home",
      workout_duration: 30,
    });

    await expect(
      asUser(userId, async (tx) => await getPlan(tx, userId, plan.id))
    ).resolves.toStrictEqual(plan);
    await expect(
      asUser(userId, async (tx) => await listWeeklyGoalChanges(tx, userId))
    ).resolves.toStrictEqual(weeklyGoals);
  });

  it("go with the Profile when the account is deleted", async () => {
    const userId = newUser("Deleted");
    await seedProfile(userId);
    await change(userId, { goal: "muscle-gain", place: "home" });

    await withUserTablesLocked(async (tx) => await deleteUserData(tx, userId));

    await expect(
      withService(
        async (tx) =>
          await tx
            .select({ goal: profiles.goal, place: profiles.place })
            .from(profiles)
            .where(eq(profiles.userId, userId))
      )
    ).resolves.toStrictEqual([]);
  });
});
