import { randomBytes } from "node:crypto";

import {
  plans,
  profiles,
  withService,
  routineExerciseSets,
  routineExercises,
  routines,
  weeklyGoalChanges,
} from "@fitme/db";
import { deleteTestUsers } from "@fitme/services/delete-test-users";
import type { ProfileChanges, WholeProfile } from "@fitme/services/profile";
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createApp } from "../src/create-app.js";
import { createServicesFromEnv } from "../src/services.js";
import { clerk, signedInAs } from "../src/test/harness.js";

/**
 * The app with the real services facade, through `asUser` on the local
 * stack's pooler (FITME_DATABASE_URL, set by the vitest config), as made-up
 * Clerk-style User ids with test-signed session tokens. Every query goes
 * through the same RLS policies as in production.
 */
const app = createApp({
  clerkJwtKey: clerk.jwtKey,
  createServices: createServicesFromEnv,
  identifyUser: () => {},
  reportError: Promise.reject.bind(Promise),
});

/** A made-up id in Clerk's `user_…` format, unique per run. */
const testUserId = (label: string) =>
  `user_${label}${randomBytes(16).toString("hex")}`;

/** Training preferences the User hasn't given, as every read answers them. */
const noTrainingPreferences = {
  experience_level: null,
  frequency: null,
  goal: null,
  place: null,
  workout_duration: null,
};

const withProfile = testUserId("profile");
const imperial = testUserId("imperial");
const withoutProfile = testUserId("noprofile");

/** The status and body of `GET /v1/profile` as `userId`. */
const getProfile = async (userId: string) => {
  const response = await app.request("/v1/profile", {
    headers: signedInAs(userId),
  });

  return { body: await response.json(), status: response.status };
};

describe("gET /v1/profile against the local stack", () => {
  beforeAll(async () => {
    await withService((tx) =>
      tx.insert(profiles).values([
        {
          age: 30,
          gender: "female",
          height: "170.5",
          measurementSystem: "metric",
          userId: withProfile,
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
      tx
        .delete(profiles)
        .where(inArray(profiles.userId, [withProfile, imperial]))
    );
  });

  it("reads the signed-in User's Profile with its units", async () => {
    await expect(getProfile(withProfile)).resolves.toStrictEqual({
      body: {
        data: {
          age: 30,
          gender: "female",
          height: 170.5,
          measurement_system: "metric",
          units: { height: "cm", weight: "kg" },
          weight: 60.25,
          ...noTrainingPreferences,
        },
      },
      status: 200,
    });
    await expect(getProfile(imperial)).resolves.toStrictEqual({
      body: {
        data: {
          age: 41,
          gender: "male",
          height: 70,
          measurement_system: "us",
          units: { height: "in", weight: "lbs" },
          weight: 180,
          ...noTrainingPreferences,
        },
      },
      status: 200,
    });
  });

  it("answers { data: null } for a User without a Profile", async () => {
    await expect(getProfile(withoutProfile)).resolves.toStrictEqual({
      body: { data: null },
      status: 200,
    });
  });

  it("never answers another User's Profile, whatever the request names", async () => {
    const response = await app.request(
      `/v1/profile?user_id=${withProfile}&userId=${withProfile}`,
      {
        headers: {
          ...signedInAs(withoutProfile),
          "x-user-id": withProfile,
        },
      }
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toStrictEqual({ data: null });
  });
});

const editor = testUserId("editor");
const converter = testUserId("converter");
const ukConverter = testUserId("ukconverter");
const bystander = testUserId("bystander");
const editors = [editor, converter, ukConverter, bystander];

/** A metric User with a Profile and a Plan with one 60 kg set; the set's id. */
const seedMetricUser = (userId: string) =>
  withService(async (tx) => {
    await tx.insert(profiles).values({
      age: 30,
      gender: "female",
      height: "170",
      measurementSystem: "metric",
      userId,
      weight: "60",
    });

    const [plan] = await tx
      .insert(plans)
      .values({ frequency: 3, goal: "strength", place: "gym", userId })
      .returning({ id: plans.id });

    const [routine] = await tx
      .insert(routines)
      .values({ description: "Push", name: "A", order: 1, planId: plan.id })
      .returning({ id: routines.id });

    const [routineExercise] = await tx
      .insert(routineExercises)
      .values({
        exerciseSlug: "barbell-back-squat",
        order: 1,
        routineId: routine.id,
      })
      .returning({ id: routineExercises.id });

    const [set] = await tx
      .insert(routineExerciseSets)
      .values({
        order: 1,
        repsRecommended: 5,
        restRecommended: 120,
        weightRecommended: "60",
        routineExerciseId: routineExercise.id,
      })
      .returning({ id: routineExerciseSets.id });

    return set.id;
  });

/** A Plan set's stored weight, read past RLS. */
const storedSetWeight = (setId: string) =>
  withService(async (tx) => {
    const [set] = await tx
      .select({ weight: routineExerciseSets.weightRecommended })
      .from(routineExerciseSets)
      .where(eq(routineExerciseSets.id, setId));

    return set?.weight;
  });

/** The status and body of `PATCH /v1/profile` as `userId`. */
const patchProfile = async (userId: string, changes: ProfileChanges) => {
  const response = await app.request("/v1/profile", {
    body: JSON.stringify(changes),
    headers: { ...signedInAs(userId), "content-type": "application/json" },
    method: "PATCH",
  });

  return { body: await response.json(), status: response.status };
};

describe("pATCH /v1/profile against the local stack", () => {
  let converterSet: string;
  let ukConverterSet: string;
  let bystanderSet: string;

  beforeAll(async () => {
    await seedMetricUser(editor);
    converterSet = await seedMetricUser(converter);
    ukConverterSet = await seedMetricUser(ukConverter);
    bystanderSet = await seedMetricUser(bystander);
  });

  afterAll(async () => {
    await withService(async (tx) => {
      // A Plan's Routines, Exercises and sets cascade
      await tx.delete(plans).where(inArray(plans.userId, editors));
      await tx.delete(profiles).where(inArray(profiles.userId, editors));
    });
  });

  it("changes only the given field", async () => {
    await expect(patchProfile(editor, { age: 31 })).resolves.toStrictEqual({
      body: {
        data: {
          age: 31,
          gender: "female",
          height: 170,
          measurement_system: "metric",
          units: { height: "cm", weight: "kg" },
          weight: 60,
          ...noTrainingPreferences,
        },
      },
      status: 200,
    });
    const { body } = await getProfile(editor);
    expect(body.data.age).toBe(31);
  });

  it("converts every stored height and weight to a new measurement system, and nobody else's", async () => {
    await expect(
      patchProfile(converter, { measurement_system: "us" })
    ).resolves.toStrictEqual({
      body: {
        data: {
          age: 30,
          gender: "female",
          height: 66.93,
          measurement_system: "us",
          units: { height: "in", weight: "lbs" },
          weight: 132.28,
          ...noTrainingPreferences,
        },
      },
      status: 200,
    });
    // 60 kg * 2.20462, stored with 6 decimals
    await expect(storedSetWeight(converterSet)).resolves.toBe("132.277200");

    const { body } = await getProfile(bystander);
    expect(body.data).toStrictEqual({
      age: 30,
      gender: "female",
      height: 170,
      measurement_system: "metric",
      units: { height: "cm", weight: "kg" },
      weight: 60,
      ...noTrainingPreferences,
    });
    await expect(storedSetWeight(bystanderSet)).resolves.toBe("60.000000");
  });

  it("writes a given height and weight in the new system's units", async () => {
    const { body } = await patchProfile(ukConverter, {
      height: 67.5,
      measurement_system: "uk",
      weight: 140,
    });

    expect(body.data).toMatchObject({
      height: 67.5,
      measurement_system: "uk",
      units: { height: "in", weight: "lbs" },
      weight: 140,
      ...noTrainingPreferences,
    });
    // The Plan's weights converted, the given ones written as they are
    await expect(storedSetWeight(ukConverterSet)).resolves.toBe("132.277200");

    // us and uk share units: switching between them converts nothing again
    await patchProfile(ukConverter, { measurement_system: "us" });
    await expect(storedSetWeight(ukConverterSet)).resolves.toBe("132.277200");
    const { body: convertedBody } = await getProfile(ukConverter);
    expect(convertedBody.data).toMatchObject({
      height: 67.5,
      weight: 140,
    });
  });

  it("answers 404 profile_not_found without a Profile, creating none", async () => {
    await expect(
      patchProfile(withoutProfile, { age: 31 })
    ).resolves.toStrictEqual({
      body: {
        error: { code: "profile_not_found", message: expect.any(String) },
      },
      status: 404,
    });
    await expect(getProfile(withoutProfile)).resolves.toStrictEqual({
      body: { data: null },
      status: 200,
    });
  });
});

const creator = testUserId("creator");
const replacer = testUserId("replacer");
const switcher = testUserId("switcher");
const invalid = testUserId("invalid");
const putters = [creator, replacer, switcher, invalid];

/** The status and body of `PUT /v1/profile` as `userId`. */
const putProfile = async (userId: string, profile: Partial<WholeProfile>) => {
  const response = await app.request("/v1/profile", {
    body: JSON.stringify(profile),
    headers: { ...signedInAs(userId), "content-type": "application/json" },
    method: "PUT",
  });

  return { body: await response.json(), status: response.status };
};

/** How many Profiles `userId` has, read past RLS. */
const profileCount = (userId: string) =>
  withService(async (tx) => {
    const found = await tx
      .select()
      .from(profiles)
      .where(eq(profiles.userId, userId));

    return found.length;
  });

describe("pUT /v1/profile against the local stack", () => {
  let switcherSet: string;

  beforeAll(async () => {
    await seedMetricUser(replacer);
    switcherSet = await seedMetricUser(switcher);
  });

  afterAll(async () => {
    await deleteTestUsers(putters);
  });

  const metric: WholeProfile = {
    age: 28,
    gender: "male",
    height: 182.5,
    measurement_system: "metric",
    weight: 80.25,
  };

  const metricBody = {
    ...metric,
    units: { height: "cm", weight: "kg" },
    ...noTrainingPreferences,
  };

  it("creates a Profile (201), and a repeat replaces it without a second one (200)", async () => {
    await expect(putProfile(creator, metric)).resolves.toStrictEqual({
      body: { data: metricBody },
      status: 201,
    });
    await expect(getProfile(creator)).resolves.toStrictEqual({
      body: { data: metricBody },
      status: 200,
    });

    await expect(putProfile(creator, metric)).resolves.toStrictEqual({
      body: { data: metricBody },
      status: 200,
    });
    await expect(profileCount(creator)).resolves.toBe(1);
  });

  it("replaces every field of an existing Profile in the same system", async () => {
    await expect(putProfile(replacer, metric)).resolves.toStrictEqual({
      body: { data: metricBody },
      status: 200,
    });
    await expect(profileCount(replacer)).resolves.toBe(1);
  });

  it("converts the stored weights to another system and stores the given height and weight as they are", async () => {
    await expect(
      putProfile(switcher, {
        age: 30,
        gender: "female",
        height: 67.5,
        measurement_system: "us",
        weight: 140,
      })
    ).resolves.toStrictEqual({
      body: {
        data: {
          age: 30,
          gender: "female",
          height: 67.5,
          measurement_system: "us",
          units: { height: "in", weight: "lbs" },
          weight: 140,
          ...noTrainingPreferences,
        },
      },
      status: 200,
    });
    // 60 kg * 2.20462, stored with 6 decimals, as PATCH converts it
    await expect(storedSetWeight(switcherSet)).resolves.toBe("132.277200");

    // Again in the same system: nothing is converted twice
    await putProfile(switcher, {
      age: 30,
      gender: "female",
      height: 67.5,
      measurement_system: "us",
      weight: 140,
    });
    await expect(storedSetWeight(switcherSet)).resolves.toBe("132.277200");
  });

  it("writes nothing for an invalid Profile", async () => {
    const { measurement_system: _system, ...partial } = metric;
    const { status } = await putProfile(invalid, partial);
    expect(status).toBe(400);
    await expect(profileCount(invalid)).resolves.toBe(0);
  });
});

const setter = testUserId("prefsetter");
const keeper = testUserId("prefkeeper");
const newcomer = testUserId("prefnewcomer");
const oldBuild = testUserId("prefoldbuild");
const preferenceUsers = [setter, keeper, newcomer, oldBuild];

const trainingPreferences = {
  experience_level: "intermediate",
  frequency: 4,
  goal: "muscle-gain",
  place: "gym",
  workout_duration: 60,
} as const;

/** The Plan `seedMetricUser` made for `userId`: the details a Plan keeps. */
const storedPlanDetails = (userId: string) =>
  withService(async (tx) => {
    const [plan] = await tx
      .select({
        frequency: plans.frequency,
        goal: plans.goal,
        place: plans.place,
      })
      .from(plans)
      .where(eq(plans.userId, userId));

    return plan;
  });

/** The Weekly goal changes recorded for `userId`, read past RLS. */
const recordedWeeklyGoals = (userId: string) =>
  withService((tx) =>
    tx
      .select({ target: weeklyGoalChanges.target })
      .from(weeklyGoalChanges)
      .where(eq(weeklyGoalChanges.userId, userId))
  );

describe("training preferences in /v1/profile against the local stack", () => {
  beforeAll(async () => {
    await seedMetricUser(setter);
    await seedMetricUser(keeper);
  });

  afterAll(async () => {
    await deleteTestUsers(preferenceUsers);
  });

  it("sets them with PATCH, reads them back and leaves the Plan and the Weekly goal alone", async () => {
    const weeklyGoalsBefore = await recordedWeeklyGoals(setter);

    await expect(
      patchProfile(setter, trainingPreferences)
    ).resolves.toMatchObject({
      body: { data: { age: 30, ...trainingPreferences } },
      status: 200,
    });
    await expect(getProfile(setter)).resolves.toMatchObject({
      body: { data: trainingPreferences },
    });
    await expect(storedPlanDetails(setter)).resolves.toStrictEqual({
      frequency: 3,
      goal: "strength",
      place: "gym",
    });
    await expect(recordedWeeklyGoals(setter)).resolves.toStrictEqual(
      weeklyGoalsBefore
    );
  });

  it("clears one with null and keeps the rest", async () => {
    const { body } = await patchProfile(setter, { place: null });

    expect(body.data).toMatchObject({ ...trainingPreferences, place: null });
  });

  it.each([
    ["an unknown goal", { goal: "get_famous" }],
    ["a frequency over 7", { frequency: 8 }],
    ["a workout duration over 600", { workout_duration: 601 }],
    ["an unknown experience level", { age: 31, experience_level: "elite" }],
  ])("writes nothing for %s", async (_, changes) => {
    const before = await getProfile(setter);

    const response = await app.request("/v1/profile", {
      body: JSON.stringify(changes),
      headers: { ...signedInAs(setter), "content-type": "application/json" },
      method: "PATCH",
    });

    expect(response.status).toBe(400);
    await expect(getProfile(setter)).resolves.toStrictEqual(before);
  });

  it("creates a Profile with them through PUT", async () => {
    await expect(
      putProfile(newcomer, {
        age: 25,
        gender: "female",
        height: 165,
        measurement_system: "metric",
        weight: 58,
        ...trainingPreferences,
        place: null,
      })
    ).resolves.toStrictEqual({
      body: {
        data: {
          age: 25,
          gender: "female",
          height: 165,
          measurement_system: "metric",
          units: { height: "cm", weight: "kg" },
          weight: 58,
          ...trainingPreferences,
          place: null,
        },
      },
      status: 201,
    });
  });

  it("creates a Profile without them, as an older build sends it, with each one empty", async () => {
    const { body, status } = await putProfile(oldBuild, {
      age: 25,
      gender: "male",
      height: 180,
      measurement_system: "metric",
      weight: 75,
    });

    expect(status).toBe(201);
    expect(body.data).toMatchObject(noTrainingPreferences);
  });

  it("keeps them through a PUT that leaves them out, as an older build sends it", async () => {
    await patchProfile(keeper, trainingPreferences);

    const { body, status } = await putProfile(keeper, {
      age: 31,
      gender: "female",
      height: 171,
      measurement_system: "metric",
      weight: 61,
    });

    expect(status).toBe(200);
    expect(body.data).toMatchObject({ age: 31, ...trainingPreferences });
  });

  it("empties one a PUT sends as null", async () => {
    const { body } = await putProfile(keeper, {
      age: 31,
      gender: "female",
      height: 171,
      goal: null,
      measurement_system: "metric",
      weight: 61,
    });

    expect(body.data).toMatchObject({ ...trainingPreferences, goal: null });
  });
});
