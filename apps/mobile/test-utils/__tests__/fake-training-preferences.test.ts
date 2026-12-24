/**
 * The fake Public API's Training preferences (ADR 0034) on `/v1/profile`,
 * through the real client, as the API answers them: read as `null` until
 * given, changed and cleared with `PATCH`, optional on `PUT` (left out is
 * empty on a new Profile and kept on an existing one, `null` empties it),
 * each with a Plan's lists and bounds.
 */
import { ApiError } from "@fitme/api-client";
import type { paths } from "@fitme/api-client";
import { beforeEach, describe, expect, it } from "@jest/globals";

import { publicApi } from "~/lib/public-api";
import {
  backend,
  FAKE_USER_ID,
  fakePublicApi,
} from "~/test-utils/fake-public-api";

type ProfileChanges =
  paths["/v1/profile"]["patch"]["requestBody"]["content"]["application/json"];

const ANSWERS = {
  age: 30,
  gender: "female",
  height: 170,
  measurement_system: "metric",
  weight: 60,
} as const;

const failure = async (pending: Promise<unknown>) => {
  try {
    await pending;
  } catch (error) {
    return error;
  }

  return null;
};

const readProfile = async () => {
  const { data } = await publicApi().GET("/v1/profile");

  return data?.data;
};

const patchProfile = async (body: ProfileChanges) => {
  const { data } = await publicApi().PATCH("/v1/profile", { body });

  return data?.data;
};

beforeEach(() => {
  backend.reset();
  fakePublicApi.reset();
});

describe("reading", () => {
  it("answers every Training preference as null until it's given", async () => {
    backend.seedProfile(FAKE_USER_ID);

    await expect(readProfile()).resolves.toMatchObject({
      experience_level: null,
      frequency: null,
      goal: null,
      place: null,
      workout_duration: null,
    });
  });

  it("answers what was seeded, a value off the menus included", async () => {
    backend.seedProfile(FAKE_USER_ID, {
      goal: "fat-loss",
      workout_duration: 50,
    });

    await expect(readProfile()).resolves.toMatchObject({
      goal: "fat-loss",
      workout_duration: 50,
    });
  });
});

describe("PATCH /v1/profile", () => {
  it("changes and clears them, leaving the rest alone", async () => {
    backend.seedProfile(FAKE_USER_ID, { place: "gym" });

    await patchProfile({
      experience_level: "beginner",
      frequency: 4,
      goal: "muscle-gain",
      workout_duration: 60,
    });

    const cleared = await patchProfile({ goal: null, place: null });

    expect(cleared).toMatchObject({
      age: 30,
      experience_level: "beginner",
      frequency: 4,
      goal: null,
      place: null,
      workout_duration: 60,
    });
    expect(backend.profile(FAKE_USER_ID)).toMatchObject({
      goal: null,
      place: null,
    });
  });

  it.each([
    ["goal", "bulking"],
    ["experience_level", "expert"],
    ["place", "park"],
    ["frequency", 0],
    ["frequency", 8],
    ["frequency", 2.5],
    ["workout_duration", 0],
    ["workout_duration", 601],
  ])("refuses %s %p as the API does", async (field, value) => {
    backend.seedProfile(FAKE_USER_ID);

    const error = await failure(
      // SAFETY: the test sends what the contract refuses, on purpose.
      publicApi().PATCH("/v1/profile", { body: { [field]: value } as never })
    );

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ code: "invalid_request", status: 400 });
    expect(backend.profile(FAKE_USER_ID)).toMatchObject({ [field]: null });
  });

  it("refuses null for the answers about the User", async () => {
    backend.seedProfile(FAKE_USER_ID);

    const error = await failure(
      // SAFETY: the test sends what the contract refuses, on purpose.
      publicApi().PATCH("/v1/profile", { body: { age: null } as never })
    );

    expect(error).toMatchObject({ code: "invalid_request", status: 400 });
    expect(backend.profile(FAKE_USER_ID)?.age).toBe(30);
  });
});

describe("PUT /v1/profile", () => {
  it("creates a Profile without them, each one empty", async () => {
    const { data } = await publicApi().PUT("/v1/profile", { body: ANSWERS });

    expect(data?.data).toMatchObject({
      experience_level: null,
      frequency: null,
      goal: null,
      place: null,
      workout_duration: null,
    });
  });

  it("creates a Profile with the ones it sends", async () => {
    const { data } = await publicApi().PUT("/v1/profile", {
      body: { ...ANSWERS, frequency: 3, goal: "recomposition" },
    });

    expect(data?.data).toMatchObject({ frequency: 3, goal: "recomposition" });
  });

  it("keeps an existing Profile's when left out and empties them with null", async () => {
    backend.seedProfile(FAKE_USER_ID, { goal: "fat-loss", place: "home" });

    const { data } = await publicApi().PUT("/v1/profile", {
      body: { ...ANSWERS, place: null },
    });

    expect(data?.data).toMatchObject({ goal: "fat-loss", place: null });
  });

  it("still needs every answer about the User", async () => {
    const { age: _age, ...withoutAge } = ANSWERS;

    const error = await failure(
      // SAFETY: the test sends what the contract refuses, on purpose.
      publicApi().PUT("/v1/profile", { body: withoutAge as never })
    );

    expect(error).toMatchObject({ code: "invalid_request", status: 400 });
    expect(backend.profile(FAKE_USER_ID)).toBeUndefined();
  });
});
