import { afterEach, describe, expect, it, jest } from "@jest/globals";

import { analytics } from "~/lib/analytics";
import {
  overrideAnalyticsDecision,
  shouldSendAnalytics,
} from "~/lib/analytics-decision";
import { storage } from "~/lib/mmkv";
import { sentAnalytics } from "~/test-utils/fake-analytics";

const RELEASE = { hasKey: true, isDevelopment: false, isE2E: false };

describe("shouldSendAnalytics", () => {
  it("sends from a release build with a key", () => {
    expect(shouldSendAnalytics(RELEASE)).toBe(true);
  });

  it("sends nothing without a key", () => {
    expect(shouldSendAnalytics({ ...RELEASE, hasKey: false })).toBe(false);
  });

  it("sends nothing from a development build", () => {
    expect(shouldSendAnalytics({ ...RELEASE, isDevelopment: true })).toBe(
      false
    );
  });

  it("sends nothing from an E2E build", () => {
    expect(shouldSendAnalytics({ ...RELEASE, isE2E: true })).toBe(false);
  });
});

describe("analytics", () => {
  it("sends an event with its properties", async () => {
    await analytics.send("Plan Saved", { plan_id: "plan-1", source: "arnold" });
    await analytics.send("User Logged In");

    expect(sentAnalytics.events()).toEqual([
      {
        name: "Plan Saved",
        properties: { plan_id: "plan-1", source: "arnold" },
      },
      { name: "User Logged In", properties: undefined },
    ]);
  });

  it("identifies the User with their email and name", async () => {
    await analytics.identify("user_1", { email: "a@example.com", name: "Ann" });

    expect(sentAnalytics.identifies()).toEqual([
      { traits: { email: "a@example.com", name: "Ann" }, userId: "user_1" },
    ]);
  });

  it("resets the identity once per sign-out", async () => {
    await analytics.identify("user_1", { email: "a@example.com" });
    await analytics.reset();
    await analytics.reset();

    expect(sentAnalytics.resets()).toBe(1);
  });

  it("resets nothing while nobody is identified", async () => {
    await analytics.reset();

    expect(sentAnalytics.resets()).toBe(0);
  });

  it("sends an event held for after the reset anonymous", async () => {
    await analytics.identify("user_1", { email: "a@example.com" });
    await analytics.sendAfterReset("User Deleted Account");

    expect(sentAnalytics.events()).toEqual([]);

    await analytics.reset();

    expect(sentAnalytics.anonymousEvents()).toEqual(["User Deleted Account"]);
  });

  it("sends an event held for after the reset at once when nobody is identified", async () => {
    await analytics.sendAfterReset("User Deleted Account");

    expect(sentAnalytics.anonymousEvents()).toEqual(["User Deleted Account"]);
  });

  it("records a screen by its name", async () => {
    await analytics.screen("/plans/[planId]");

    expect(sentAnalytics.screens()).toEqual(["/plans/[planId]"]);
  });

  it("sends nothing while the decision is off", async () => {
    overrideAnalyticsDecision(false);

    await analytics.send("User Logged Out");
    await analytics.identify("user_1", { email: "a@example.com" });
    await analytics.reset();
    await analytics.screen("/");

    expect(sentAnalytics.events()).toEqual([]);
    expect(sentAnalytics.identifies()).toEqual([]);
    expect(sentAnalytics.resets()).toBe(0);
    expect(sentAnalytics.screens()).toEqual([]);
  });

  it("follows the build once no test overrides it: Jest is a development build", async () => {
    overrideAnalyticsDecision(null);
    process.env.EXPO_PUBLIC_POSTHOG_KEY = "phc_development";

    await analytics.send("User Logged Out");
    await analytics.screen("/");

    expect(sentAnalytics.clients()).toEqual([]);
    expect(sentAnalytics.events()).toEqual([]);
  });

  it("builds no client and sends nothing without a key", async () => {
    process.env.EXPO_PUBLIC_POSTHOG_KEY = "";

    await analytics.send("User Logged Out");
    await analytics.identify("user_1", { email: "a@example.com" });
    await analytics.reset();
    await analytics.screen("/");

    expect(sentAnalytics.clients()).toEqual([]);
    expect(sentAnalytics.events()).toEqual([]);
    expect(sentAnalytics.identifies()).toEqual([]);
    expect(sentAnalytics.resets()).toBe(0);
    expect(sentAnalytics.screens()).toEqual([]);
  });

  it("types every event from the map", () => {
    const typeChecksOnly = () => {
      // @ts-expect-error: not an event the app sends
      void analytics.send("Plan Renamed", { plan_id: "plan-1" });
      // @ts-expect-error: not a property of Plan Saved
      void analytics.send("Plan Saved", { plan: "plan-1", source: "arnold" });
      // @ts-expect-error: Plan Saved needs its properties
      void analytics.send("Plan Saved");
      // @ts-expect-error: User Logged In has no properties
      void analytics.send("User Logged In", { method: "email" });
      // @ts-expect-error: the source is one of two
      void analytics.send("Plan Saved", { plan_id: "plan-1", source: "web" });
      void analytics.send("Plan Proposal Accepted", {
        exercise_count: 3,
        kind: "change",
        // @ts-expect-error: a Plan Proposal's events carry counts, never a name
        name: "Push Pull Legs",
        routine_count: 1,
        set_count: 9,
      });

      const planUpdate = {
        add_exercise: 1,
        plan_id: "plan-1",
        remove_exercise: 0,
        replace_exercise: 0,
        routine_id: "routine-1",
        workout_id: "workout-1",
      };

      void analytics.send("Plan Update Suggested", planUpdate);
      void analytics.send("Plan Update Suggested", {
        ...planUpdate,
        // @ts-expect-error: the Plan Update offers no sets added to an Exercise
        add_sets: 0,
      });
      void analytics.send("Plan Update Suggested", {
        ...planUpdate,
        // @ts-expect-error: the Plan Update offers no sets removed from an Exercise
        remove_sets: 0,
      });
      void analytics.send("Plan Update Suggested", {
        ...planUpdate,
        // @ts-expect-error: the Workout goes by `workout_id` (ADR 0036)
        workout_session_id: "workout-1",
      });
      void analytics.send("Plan Update Accepted", {
        plan_id: "plan-1",
        routine_id: "routine-1",
        workout_id: "workout-1",
        // @ts-expect-error: the Workout goes by `workout_id` (ADR 0036)
        workout_session_id: "workout-1",
      });
      void analytics.send("Plan Update Declined", {
        plan_id: "plan-1",
        routine_id: "routine-1",
        workout_id: "workout-1",
        // @ts-expect-error: the Workout goes by `workout_id` (ADR 0036)
        workout_session_id: "workout-1",
      });
      void analytics.send("Exercise Added", {
        exercise_slug: "squat",
        // @ts-expect-error: the Workout goes by `workout_id` (ADR 0036)
        session_id: "workout-1",
        workout_id: "workout-1",
      });
      void analytics.send("Exercise Deleted", {
        exercise_id: "exercise-1",
        // @ts-expect-error: the Workout goes by `workout_id` (ADR 0036)
        session_id: "workout-1",
        workout_id: "workout-1",
      });
      void analytics.send("Exercise Replaced", {
        exercise_slug: "squat",
        // @ts-expect-error: the Workout goes by `workout_id` (ADR 0036)
        session_id: "workout-1",
        workout_id: "workout-1",
      });
      void analytics.send("Set Removed", {
        exercise_id: "exercise-1",
        logged: true,
        // @ts-expect-error: the Workout goes by `workout_id` (ADR 0036)
        session_id: "workout-1",
        workout_id: "workout-1",
      });
      // @ts-expect-error: the Routine goes by `routine_id` (ADR 0029)
      void analytics.send("Workout Started", { workout_id: "routine-1" });
      void analytics.send("Plan Proposal Suggested", {
        exercise_count: 3,
        kind: "new_plan",
        routine_count: 1,
        set_count: 9,
        // @ts-expect-error: the Routines are counted as `routine_count` (ADR 0029)
        workout_count: 1,
      });
      void analytics.send("Creator Code Refused", { reason: "unknown_code" });
      void analytics.send("Creator Code Refused", {
        reason: "unknown_code",
        // @ts-expect-error: a refusal carries its reason, never the text
        code: "MIKEE",
      });
      // @ts-expect-error: one of the refusals the step tells apart
      void analytics.send("Creator Code Refused", { reason: "typo" });
      // @ts-expect-error: not one of the Plan Proposal's events
      void analytics.send("Plan Proposal Saved", {
        exercise_count: 3,
        kind: "change",
        routine_count: 1,
        set_count: 9,
      });
    };

    expect(typeChecksOnly).toBeInstanceOf(Function);
  });
});

describe("the client", () => {
  afterEach(() => {
    delete process.env.EXPO_PUBLIC_POSTHOG_HOST;

    // Nothing clears MMKV between tests, so the SDK entries these write go here.
    for (const key of storage.getAllKeys()) {
      if (key.startsWith(".posthog-rn")) {
        storage.remove(key);
      }
    }
  });

  it("is built once, with the key and host from the environment", async () => {
    process.env.EXPO_PUBLIC_POSTHOG_KEY = "phc_options";
    process.env.EXPO_PUBLIC_POSTHOG_HOST = "https://us.i.posthog.com";

    await analytics.send("User Logged In");
    await analytics.screen("/");

    expect(sentAnalytics.clients()).toHaveLength(1);
    expect(sentAnalytics.clients()[0]).toEqual({
      key: "phc_options",
      options: {
        captureAppLifecycleEvents: true,
        customStorage: expect.any(Object),
        enableSessionReplay: false,
        errorTracking: { autocapture: false },
        host: "https://us.i.posthog.com",
        preloadFeatureFlags: false,
      },
    });
  });

  it("leaves the host to the SDK when none is set", async () => {
    process.env.EXPO_PUBLIC_POSTHOG_KEY = "phc_no_host";

    await analytics.send("User Logged In");

    expect(sentAnalytics.clients()[0]?.options?.host).toBeUndefined();
  });

  it("keeps the SDK's state in the app's MMKV storage", async () => {
    process.env.EXPO_PUBLIC_POSTHOG_KEY = "phc_storage";

    await analytics.send("User Logged In");

    const customStorage = sentAnalytics.clients()[0]?.options?.customStorage;
    await customStorage?.setItem(".posthog-rn.json", '{"distinct_id":"x"}');

    expect(storage.getString(".posthog-rn.json")).toBe('{"distinct_id":"x"}');
    expect(customStorage?.getItem(".posthog-rn.json")).toBe(
      '{"distinct_id":"x"}'
    );
    expect(customStorage?.getItem("missing")).toBeNull();

    await customStorage?.removeItem?.(".posthog-rn.json");

    expect(storage.contains(".posthog-rn.json")).toBe(false);
  });

  it("carries a User's 4.x identity and unsent events over to the SDK's own entry", async () => {
    process.env.EXPO_PUBLIC_POSTHOG_KEY = "phc_upgrade";

    await analytics.send("User Logged In");

    const customStorage = sentAnalytics.clients()[0]?.options?.customStorage;

    if (!customStorage) {
      throw new Error("The client was built without its storage");
    }

    // What 4.x left in MMKV: one entry for every project token.
    const legacy = JSON.stringify({
      content: { distinct_id: "user_1", queue: [{ message: { event: "x" } }] },
      version: "v1",
    });

    storage.set(".posthog-rn.json", legacy);

    // The real 5.0 storage, as the SDK builds it over our custom storage. Its
    // `exports` serve only the entry, so the module is reached by its path in
    // the hoisted `node_modules`.
    const sdkStorage: {
      createEventsStorage: (
        custom: typeof customStorage,
        token: string
      ) => {
        getItem: (key: string) => unknown;
        preloadPromise?: Promise<void>;
      };
    } = jest.requireActual(
      "../../../../node_modules/posthog-react-native/dist/storage"
    );

    const events = sdkStorage.createEventsStorage(customStorage, "phc_upgrade");
    // The takeover runs one at a time across clients, so it lands async.
    await events.preloadPromise;

    expect(events.getItem("distinct_id")).toBe("user_1");
    expect(events.getItem("queue")).toEqual([{ message: { event: "x" } }]);
    expect(storage.getString(".posthog-rn-phc_upgrade.json")).toBe(legacy);
    expect(storage.contains(".posthog-rn.json")).toBe(false);
  });
});
