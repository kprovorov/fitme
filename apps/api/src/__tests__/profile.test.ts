import { describe, expect, it } from "vitest";

import { fakeServices, signedInAs, testApp } from "../test/harness.js";

/** Training preferences the User hasn't given. */
const noTrainingPreferences = {
  experience_level: null,
  frequency: null,
  goal: null,
  place: null,
  workout_duration: null,
};

const trainingPreferences = {
  experience_level: "intermediate",
  frequency: 4,
  goal: "muscle-gain",
  place: "gym",
  workout_duration: 60,
};

const profile = {
  age: 30,
  gender: "female",
  height: 170.5,
  measurement_system: "metric",
  units: { height: "cm", weight: "kg" },
  weight: 60.25,
  ...noTrainingPreferences,
};

describe("gET /v1/profile", () => {
  it("answers the signed-in User's Profile with its units", async () => {
    const { app, servicesFor } = testApp({
      services: fakeServices({ getProfile: () => Promise.resolve(profile) }),
    });

    const response = await app.request("/v1/profile", {
      headers: signedInAs("user_alice"),
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toStrictEqual({ data: profile });
    expect(servicesFor).toStrictEqual(["user_alice"]);
  });

  it("answers the User's Training preferences", async () => {
    const withPreferences = { ...profile, ...trainingPreferences };

    const { app } = testApp({
      services: fakeServices({
        getProfile: () => Promise.resolve(withPreferences),
      }),
    });

    const response = await app.request("/v1/profile", {
      headers: signedInAs("user_alice"),
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toStrictEqual({
      data: withPreferences,
    });
  });

  it("answers a stored value outside today's lists as it is", async () => {
    const outside = {
      ...profile,
      experience_level: "elite",
      goal: "flexibility",
      place: "park",
    };

    const { app } = testApp({
      services: fakeServices({ getProfile: () => Promise.resolve(outside) }),
    });

    const response = await app.request("/v1/profile", {
      headers: signedInAs("user_alice"),
    });

    await expect(response.json()).resolves.toStrictEqual({ data: outside });
  });

  it("answers each Training preference a Profile doesn't carry as null", async () => {
    const {
      experience_level: _level,
      frequency: _frequency,
      goal: _goal,
      place: _place,
      workout_duration: _duration,
      ...withoutPreferences
    } = profile;

    const { app, reported } = testApp({
      services: fakeServices({
        getProfile: () => Promise.resolve(withoutPreferences),
      }),
    });

    const response = await app.request("/v1/profile", {
      headers: signedInAs("user_alice"),
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toStrictEqual({ data: profile });
    expect(reported).toStrictEqual([]);
  });

  it("answers { data: null } before onboarding", async () => {
    const { app, reported } = testApp({
      services: fakeServices({ getProfile: () => Promise.resolve(null) }),
    });

    const response = await app.request("/v1/profile", {
      headers: signedInAs("user_alice"),
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toStrictEqual({ data: null });
    expect(reported).toStrictEqual([]);
  });

  it("never shows fields beyond the contract", async () => {
    const { app } = testApp({
      services: fakeServices({
        getProfile: () =>
          Promise.resolve({
            ...profile,
            units: { ...profile.units, volume: "l" },
            user_id: "user_alice",
          }),
      }),
    });

    const response = await app.request("/v1/profile", {
      headers: signedInAs("user_alice"),
    });

    await expect(response.json()).resolves.toStrictEqual({ data: profile });
  });
});

/** `PATCH /v1/profile` as `userId` with a serialized JSON body. */
const patchProfile = (
  app: ReturnType<typeof testApp>["app"],
  body: string,
  userId = "user_alice"
) =>
  app.request("/v1/profile", {
    body,
    headers: { ...signedInAs(userId), "content-type": "application/json" },
    method: "PATCH",
  });

describe("pATCH /v1/profile", () => {
  it("changes only the given field and answers the updated Profile", async () => {
    const changes: unknown[] = [];

    const { app, reported, servicesFor } = testApp({
      services: fakeServices({
        updateProfile: (given) => {
          changes.push(given);

          return Promise.resolve({ ...profile, age: 31 });
        },
      }),
    });

    const response = await patchProfile(app, JSON.stringify({ age: 31 }));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toStrictEqual({
      data: { ...profile, age: 31 },
    });
    expect(changes).toStrictEqual([{ age: 31 }]);
    expect(servicesFor).toStrictEqual(["user_alice"]);
    expect(reported).toStrictEqual([]);
  });

  it("answers a new measurement system with the converted values and its units", async () => {
    const changes: unknown[] = [];

    const converted = {
      ...profile,
      height: 67.13,
      measurement_system: "us",
      units: { height: "in", weight: "lbs" },
      weight: 132.83,
    };

    const { app } = testApp({
      services: fakeServices({
        updateProfile: (given) => {
          changes.push(given);

          return Promise.resolve(converted);
        },
      }),
    });

    const response = await patchProfile(
      app,
      JSON.stringify({ measurement_system: "us" })
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toStrictEqual({ data: converted });
    expect(changes).toStrictEqual([{ measurement_system: "us" }]);
  });

  it("passes every field it accepts", async () => {
    const changes: unknown[] = [];

    const { app } = testApp({
      services: fakeServices({
        updateProfile: (given) => {
          changes.push(given);

          return Promise.resolve(profile);
        },
      }),
    });

    const every = {
      age: 30,
      gender: "female",
      height: 170.5,
      measurement_system: "metric",
      weight: 60.25,
    };

    const response = await patchProfile(app, JSON.stringify(every));

    expect(response.status).toBe(200);
    expect(changes).toStrictEqual([every]);
  });

  it("sets the Training preferences given and answers them", async () => {
    const changes: unknown[] = [];

    const { app } = testApp({
      services: fakeServices({
        updateProfile: (given) => {
          changes.push(given);

          return Promise.resolve({ ...profile, ...trainingPreferences });
        },
      }),
    });

    const response = await patchProfile(
      app,
      JSON.stringify(trainingPreferences)
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toStrictEqual({
      data: { ...profile, ...trainingPreferences },
    });
    expect(changes).toStrictEqual([trainingPreferences]);
  });

  it("passes null through to clear a Training preference", async () => {
    const changes: unknown[] = [];

    const { app } = testApp({
      services: fakeServices({
        updateProfile: (given) => {
          changes.push(given);

          return Promise.resolve(profile);
        },
      }),
    });

    const response = await patchProfile(
      app,
      JSON.stringify({ goal: null, workout_duration: null })
    );

    expect(response.status).toBe(200);
    expect(changes).toStrictEqual([{ goal: null, workout_duration: null }]);
  });

  it("answers 404 profile_not_found without a Profile, unreported", async () => {
    const { app, reported } = testApp({
      services: fakeServices({ updateProfile: () => Promise.resolve(null) }),
    });

    const response = await patchProfile(app, JSON.stringify({ age: 31 }));

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toStrictEqual({
      error: { code: "profile_not_found", message: expect.any(String) },
    });
    expect(reported).toStrictEqual([]);
  });

  it("never shows fields beyond the contract", async () => {
    const { app } = testApp({
      services: fakeServices({
        updateProfile: () =>
          Promise.resolve({ ...profile, user_id: "user_alice" }),
      }),
    });

    const response = await patchProfile(app, JSON.stringify({ age: 30 }));

    await expect(response.json()).resolves.toStrictEqual({ data: profile });
  });

  it.each([
    ["an unknown gender", { gender: "other" }],
    ["an unknown measurement system", { measurement_system: "imperial" }],
    ["a fractional age", { age: 30.5 }],
    ["an age under 10", { age: 9 }],
    ["an age over 120", { age: 121 }],
    ["a zero height", { height: 0 }],
    ["a negative weight", { weight: -1 }],
    ["a height over the maximum", { height: 301 }],
    ["a weight over the maximum", { weight: 1001 }],
    ["more than 2 decimals", { weight: 60.255 }],
    ["a string number", { age: "30" }],
    ["a null weight", { weight: null }],
    ["a null age", { age: null }],
    ["a null gender", { gender: null }],
    ["a null height", { height: null }],
    ["a null measurement system", { measurement_system: null }],
    ["an unknown goal", { goal: "get_famous" }],
    ["an unknown place", { place: "park" }],
    ["an unknown experience level", { experience_level: "elite" }],
    ["a frequency of 0", { frequency: 0 }],
    ["a frequency over 7", { frequency: 8 }],
    ["a fractional frequency", { frequency: 3.5 }],
    ["a workout duration of 0", { workout_duration: 0 }],
    ["a workout duration over 600", { workout_duration: 601 }],
    ["a fractional workout duration", { workout_duration: 45.5 }],
    ["a string frequency", { frequency: "3" }],
    ["an empty body", {}],
    ["an unknown field", { age: 30, user_id: "user_bob" }],
    ["an array", [{ age: 30 }]],
  ])("answers 400 invalid_request for %s, writing nothing", async (_, body) => {
    const { app, reported } = testApp({
      services: fakeServices({}),
    });

    const response = await patchProfile(app, JSON.stringify(body));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toStrictEqual({
      error: { code: "invalid_request", message: expect.any(String) },
    });
    expect(reported).toStrictEqual([]);
  });

  it("answers 415 for a body that isn't JSON, unreported", async () => {
    const { app, reported } = testApp({ services: fakeServices({}) });

    const response = await app.request("/v1/profile", {
      body: "age=30",
      headers: {
        ...signedInAs("user_alice"),
        "content-type": "application/x-www-form-urlencoded",
      },
      method: "PATCH",
    });

    expect(response.status).toBe(415);
    await expect(response.json()).resolves.toStrictEqual({
      error: { code: "http_error", message: "Unsupported Media Type" },
    });
    expect(reported).toStrictEqual([]);
  });

  it("answers 400 invalid_request without a body, unreported", async () => {
    const { app, reported } = testApp({ services: fakeServices({}) });

    const response = await app.request("/v1/profile", {
      headers: signedInAs("user_alice"),
      method: "PATCH",
    });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toStrictEqual({
      error: { code: "invalid_request", message: expect.any(String) },
    });
    expect(reported).toStrictEqual([]);
  });

  it("answers 401 without a token", async () => {
    const { app } = testApp({ services: fakeServices({}) });

    const response = await app.request("/v1/profile", {
      body: JSON.stringify({ age: 30 }),
      headers: { "content-type": "application/json" },
      method: "PATCH",
    });

    expect(response.status).toBe(401);
  });
});

/** `PUT /v1/profile` as `user_alice` with a serialized JSON body. */
const putProfile = (app: ReturnType<typeof testApp>["app"], body: string) =>
  app.request("/v1/profile", {
    body,
    headers: {
      ...signedInAs("user_alice"),
      "content-type": "application/json",
    },
    method: "PUT",
  });

const wholeProfile = {
  age: 30,
  gender: "female",
  height: 170.5,
  measurement_system: "metric",
  weight: 60.25,
};

describe("pUT /v1/profile", () => {
  it("answers 201 with the Profile it created", async () => {
    const given: unknown[] = [];

    const { app, reported, servicesFor } = testApp({
      services: fakeServices({
        replaceProfile: (whole) => {
          given.push(whole);

          return Promise.resolve({ created: true, profile });
        },
      }),
    });

    const response = await putProfile(app, JSON.stringify(wholeProfile));

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toStrictEqual({ data: profile });
    expect(given).toStrictEqual([wholeProfile]);
    expect(servicesFor).toStrictEqual(["user_alice"]);
    expect(reported).toStrictEqual([]);
  });

  it("answers 200 with the Profile it replaced", async () => {
    const converted = {
      age: 31,
      gender: "male",
      height: 67,
      measurement_system: "us",
      units: { height: "in", weight: "lbs" },
      weight: 140,
      ...trainingPreferences,
    };

    const { app } = testApp({
      services: fakeServices({
        replaceProfile: () =>
          Promise.resolve({ created: false, profile: converted }),
      }),
    });

    const response = await putProfile(
      app,
      JSON.stringify({
        age: 31,
        gender: "male",
        height: 67,
        measurement_system: "us",
        weight: 140,
      })
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toStrictEqual({ data: converted });
  });

  it("never shows fields beyond the contract", async () => {
    const { app } = testApp({
      services: fakeServices({
        replaceProfile: () =>
          Promise.resolve({
            created: true,
            profile: { ...profile, user_id: "user_alice" },
          }),
      }),
    });

    const response = await putProfile(app, JSON.stringify(wholeProfile));

    await expect(response.json()).resolves.toStrictEqual({ data: profile });
  });

  it("takes the Training preferences, and null for one left empty", async () => {
    const given: unknown[] = [];

    const { app } = testApp({
      services: fakeServices({
        replaceProfile: (whole) => {
          given.push(whole);

          return Promise.resolve({
            created: true,
            profile: { ...profile, ...trainingPreferences, place: null },
          });
        },
      }),
    });

    const body = { ...wholeProfile, ...trainingPreferences, place: null };

    const response = await putProfile(app, JSON.stringify(body));

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toStrictEqual({
      data: { ...profile, ...trainingPreferences, place: null },
    });
    expect(given).toStrictEqual([body]);
  });

  it("leaves out the Training preferences an older build doesn't send", async () => {
    const given: unknown[] = [];

    const { app } = testApp({
      services: fakeServices({
        replaceProfile: (whole) => {
          given.push(whole);

          return Promise.resolve({
            created: false,
            profile: { ...profile, ...trainingPreferences },
          });
        },
      }),
    });

    const response = await putProfile(app, JSON.stringify(wholeProfile));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toStrictEqual({
      data: { ...profile, ...trainingPreferences },
    });
    expect(given).toStrictEqual([wholeProfile]);
  });

  const { age: _age, ...withoutAge } = wholeProfile;
  const { measurement_system: _system, ...withoutSystem } = wholeProfile;

  it.each([
    ["an empty body", {}],
    ["a missing age", withoutAge],
    ["a missing measurement system", withoutSystem],
    ["an unknown field", { ...wholeProfile, user_id: "user_bob" }],
    ["an unknown gender", { ...wholeProfile, gender: "other" }],
    [
      "an unknown measurement system",
      { ...wholeProfile, measurement_system: "imperial" },
    ],
    ["a fractional age", { ...wholeProfile, age: 30.5 }],
    ["an age under 10", { ...wholeProfile, age: 9 }],
    ["an age over 120", { ...wholeProfile, age: 121 }],
    ["a zero height", { ...wholeProfile, height: 0 }],
    ["a height over the maximum", { ...wholeProfile, height: 301 }],
    ["a weight over the maximum", { ...wholeProfile, weight: 1001 }],
    ["more than 2 decimals", { ...wholeProfile, weight: 60.255 }],
    ["a null weight", { ...wholeProfile, weight: null }],
    ["a null age", { ...wholeProfile, age: null }],
    ["a null gender", { ...wholeProfile, gender: null }],
    ["a null height", { ...wholeProfile, height: null }],
    ["an unknown goal", { ...wholeProfile, goal: "get_famous" }],
    ["an unknown place", { ...wholeProfile, place: "park" }],
    [
      "an unknown experience level",
      { ...wholeProfile, experience_level: "elite" },
    ],
    ["a frequency of 0", { ...wholeProfile, frequency: 0 }],
    ["a frequency over 7", { ...wholeProfile, frequency: 8 }],
    ["a workout duration of 0", { ...wholeProfile, workout_duration: 0 }],
    ["a workout duration over 600", { ...wholeProfile, workout_duration: 601 }],
    ["an array", [wholeProfile]],
  ])("answers 400 invalid_request for %s, writing nothing", async (_, body) => {
    const { app, reported } = testApp({ services: fakeServices({}) });

    const response = await putProfile(app, JSON.stringify(body));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toStrictEqual({
      error: { code: "invalid_request", message: expect.any(String) },
    });
    expect(reported).toStrictEqual([]);
  });

  it("answers 415 for a body that isn't JSON, unreported", async () => {
    const { app, reported } = testApp({ services: fakeServices({}) });

    const response = await app.request("/v1/profile", {
      body: "age=30",
      headers: {
        ...signedInAs("user_alice"),
        "content-type": "application/x-www-form-urlencoded",
      },
      method: "PUT",
    });

    expect(response.status).toBe(415);
    expect(reported).toStrictEqual([]);
  });

  it("answers 401 without a token", async () => {
    const { app } = testApp({ services: fakeServices({}) });

    const response = await app.request("/v1/profile", {
      body: JSON.stringify(wholeProfile),
      headers: { "content-type": "application/json" },
      method: "PUT",
    });

    expect(response.status).toBe(401);
  });
});
