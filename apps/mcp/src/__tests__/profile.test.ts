import { reportError as appReportError } from "@fitme/observability/node";
import { defaultStackParser, NodeClient, withScope } from "@sentry/node";
import { DrizzleQueryError } from "drizzle-orm";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";

import { call, connectWithServices, recordingReporter } from "./harness.js";

const metricProfile = {
  age: 30,
  experience_level: "intermediate",
  frequency: 4,
  gender: "female",
  goal: "build_muscle",
  height: 170.5,
  measurement_system: "metric",
  place: "gym",
  units: { height: "cm", weight: "kg" },
  weight: 60.25,
  workout_duration: 60,
};

const noAnswers = {
  age: null,
  experience_level: null,
  frequency: null,
  gender: null,
  goal: null,
  height: null,
  place: null,
  weight: null,
  workout_duration: null,
};

describe("get_profile", () => {
  afterEach(() => {
    vi.clearAllMocks();
    vi.restoreAllMocks();
  });

  it("returns the Profile with its units and Training preferences", async () => {
    const client = await connectWithServices({
      getProfile: () => Promise.resolve(metricProfile),
    });

    const outcome = await call(client, "get_profile");

    expect(outcome.isError).toBeFalsy();
    expect(outcome.json).toStrictEqual(metricProfile);
  });

  it("answers every missing answer as null for a Profile with only a measurement system", async () => {
    const client = await connectWithServices({
      getProfile: () =>
        Promise.resolve({
          ...noAnswers,
          measurement_system: "uk",
          units: { height: "in", weight: "lbs" },
        }),
    });

    const outcome = await call(client, "get_profile");

    expect(outcome.isError).toBeFalsy();
    expect(outcome.json).toStrictEqual({
      ...noAnswers,
      measurement_system: "uk",
      units: { height: "in", weight: "lbs" },
    });
  });

  it("answers a Training preference the service left out as null", async () => {
    const {
      experience_level,
      frequency,
      goal,
      place,
      workout_duration,
      ...older
    } = metricProfile;

    const client = await connectWithServices({
      getProfile: () => Promise.resolve(older),
    });

    const outcome = await call(client, "get_profile");

    expect(outcome.json).toStrictEqual({
      ...older,
      experience_level: null,
      frequency: null,
      goal: null,
      place: null,
      workout_duration: null,
    });
  });

  it("says what the Training preferences are and that a missing answer is never guessed", async () => {
    const client = await connectWithServices({});

    const { tools } = await client.listTools();

    const description = tools.find(
      (tool) => tool.name === "get_profile"
    )?.description;

    expect(description).toMatch(/how the user wants to train/u);
    expect(description).toMatch(/starting point for a new plan/iu);
    expect(description).toMatch(/plan keeps its own/iu);
    expect(description).toMatch(/`null`/u);
    expect(description).toMatch(/never guess/iu);
  });

  it("returns imperial units as the service reports them", async () => {
    const usProfile = {
      ...metricProfile,
      measurement_system: "us",
      units: { height: "in", weight: "lbs" },
    };

    const client = await connectWithServices({
      getProfile: () => Promise.resolve(usProfile),
    });

    const outcome = await call(client, "get_profile");

    expect(outcome.json).toStrictEqual(usProfile);
  });

  it("answers a User without a Profile with a tool error, unreported", async () => {
    const { reportError, reported } = recordingReporter();

    const client = await connectWithServices(
      { getProfile: () => Promise.resolve(null) },
      reportError
    );

    const outcome = await call(client, "get_profile");

    expect(outcome.isError).toBeTruthy();
    expect(outcome.text).toBe(
      "No profile found: the user has not completed onboarding in the Fitme app yet."
    );
    expect(reported).toStrictEqual([]);
  });

  it("reports a database failure without its SQL, params or Postgres message", async () => {
    const log = vi.spyOn(console, "error").mockReturnValue(undefined);
    const reported: { error: unknown; tags: unknown }[] = [];

    const sentry = new NodeClient({
      beforeSend: (event, hint) => {
        reported.push({ error: hint.originalException, tags: event.tags });

        return null;
      },
      dsn: "https://public@sentry.test/1",
      integrations: [],
      stackParser: defaultStackParser,
      transport: () => ({
        flush: () => Promise.resolve(true),
        send: () => Promise.resolve({}),
      }),
    });

    onTestFinished(async () => {
      await sentry.close();
    });

    const failure = new DrizzleQueryError(
      'insert into "plans" ("description") values ($1)',
      ["my knee hurts"],
      Object.assign(
        new Error('invalid input syntax for type uuid: "my knee hurts"'),
        { code: "22P02" }
      )
    );

    // The app's own reporter, with a real Sentry client kept in memory.
    const client = await connectWithServices(
      { getProfile: () => Promise.reject(failure) },
      (error, tags) =>
        withScope(async (scope) => {
          scope.setClient(sentry);
          await appReportError(error, tags);
        })
    );

    const outcome = await call(client, "get_profile");

    expect(outcome).toMatchObject({
      isError: true,
      text: 'invalid input syntax for type uuid: "my knee hurts"',
    });
    expect(reported).toStrictEqual([
      { error: expect.any(Error), tags: { sqlstate: "22P02" } },
    ]);
    const sent = reported[0]?.error;

    if (!(sent instanceof Error)) {
      throw new TypeError("Expected Sentry to receive an Error");
    }

    const { cause, message, stack } = sent;
    expect({ cause, logged: log.mock.calls.flat(), message }).toStrictEqual({
      cause: undefined,
      logged: [sent],
      message: "Database query failed (SQLSTATE 22P02)",
    });

    expect(`${stack}\n${JSON.stringify(sent)}`).not.toMatch(
      /insert into|my knee hurts|params/u
    );

    // The frames still point at where the query failed
    expect(stack).toContain("profile.test.ts");
  });

  it("reports an unexpected failure and answers a tool error without its details", async () => {
    const { reportError, reported } = recordingReporter();
    const failure = new Error("connect ECONNREFUSED");

    const client = await connectWithServices(
      { getProfile: () => Promise.reject(failure) },
      reportError
    );

    const outcome = await call(client, "get_profile");

    expect(outcome.isError).toBeTruthy();
    expect(outcome.text).toBe("The database request failed.");
    expect(reported).toStrictEqual([failure]);
  });
});
