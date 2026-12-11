import type { PlanUpdate } from "@fitme/services/plan-update";
import { describe, expect, it } from "vitest";

import type { PlanUpdateAnswer, UserServices } from "../services.js";
import { fakeServices, signedInAs, testApp } from "../test/harness.js";

const SESSION_ID = "6f1c0c9e-2b7a-4c1e-9a55-3c2d1e0f4a11";
const PATH = `/v1/workout-sessions/${SESSION_ID}/plan-update`;

/** A Plan Update as the facade answers it, its Routine under `routine`. */
const planUpdate: PlanUpdateAnswer = {
  changes: [
    {
      exercise_slug: "dumbbell-bench-press",
      kind: "replace_exercise",
      replaced_exercise_slug: "barbell-bench-press",
      sets: [
        { reps: 8, weight: 30 },
        { reps: 6, weight: 30 },
      ],
    },
    {
      exercise_slug: "cable-fly",
      kind: "add_exercise",
      sets: [{ reps: 12, weight: 15 }],
    },
    { exercise_slug: "dips", kind: "remove_exercise" },
  ],
  plan: { id: "0b9e1a52-7c1d-4f3e-8a2b-5d6c7e8f9a01", name: "Strength" },
  routine: {
    cover: "0b6f2a54-3c1d-4e8f-9a7b-2d5c6e1f8a90",
    id: "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f",
    name: "Push",
  },
  weight_unit: "lbs",
};

/**
 * What the routes answer for `update`: no set removals, ever, and no Cover on
 * its Routine (ADR 0030), though the services still answer one.
 */
const withoutRemovals = (update: PlanUpdateAnswer) => ({
  ...update,
  routine: update.routine && {
    id: update.routine.id,
    name: update.routine.name,
  },
  set_removals: [],
});

const noPlanUpdate: PlanUpdateAnswer = {
  changes: [],
  plan: null,
  routine: null,
  weight_unit: "kg",
};

type App = ReturnType<typeof testApp>["app"];

const send = (app: App, method: "GET" | "POST", path = PATH) =>
  app.request(path, { headers: signedInAs("user_alice"), method });

type PlanUpdateMethod = "applyPlanUpdate" | "previewPlanUpdate";

/**
 * A facade whose `method` answers `result`, recording every argument it's
 * called with; the other one fails the request.
 */
const answering = (
  method: PlanUpdateMethod,
  result: PlanUpdateAnswer | null
) => {
  const calls: Parameters<UserServices[PlanUpdateMethod]>[] = [];

  const faked: Partial<UserServices> = {
    [method]: (...args: Parameters<UserServices[PlanUpdateMethod]>) => {
      calls.push(args);

      return Promise.resolve(result);
    },
  };

  return { calls, services: fakeServices(faked) };
};

describe.each([
  { method: "GET", service: "previewPlanUpdate" },
  { method: "POST", service: "applyPlanUpdate" },
] as const)(
  "$method /v1/workout-sessions/:id/plan-update",
  ({ method, service }) => {
    it(`answers the Plan Update through ${service} only`, async () => {
      const { calls, services } = answering(service, planUpdate);
      const { app, servicesFor } = testApp({ services });

      const response = await send(app, method);

      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toStrictEqual({
        data: withoutRemovals(planUpdate),
      });
      expect(calls).toStrictEqual([[SESSION_ID]]);
      expect(servicesFor).toStrictEqual(["user_alice"]);
    });

    it.each([
      [
        "its Routine, without its Cover",
        planUpdate,
        { id: planUpdate.routine?.id, name: planUpdate.routine?.name },
      ],
      ["`null`, its Routine gone", noPlanUpdate, null],
    ])("answers %s under `routine` alone", async (_, answer, routine) => {
      const { services } = answering(service, answer);
      const { app } = testApp({ services });

      const response = await send(app, method);
      const { data } = await response.json();

      expect(data.routine).toStrictEqual(routine);
      expect(data).not.toHaveProperty("workout");
    });

    it("answers 200 with no changes for a Workout Session without a Plan Update", async () => {
      const { services } = answering(service, noPlanUpdate);
      const { app } = testApp({ services });

      const response = await send(app, method);

      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toStrictEqual({
        data: withoutRemovals(noPlanUpdate),
      });
    });

    it("answers 200 with no changes once applied, its Plan and Routine still named", async () => {
      const applied = { ...planUpdate, changes: [] };
      const { services } = answering(service, applied);
      const { app } = testApp({ services });

      const response = await send(app, method);

      await expect(response.json()).resolves.toStrictEqual({
        data: withoutRemovals(applied),
      });
    });

    it.each(["true", "false"])(
      "accepts and ignores include_set_removals=%s",
      async (value) => {
        const { calls, services } = answering(service, planUpdate);
        const { app } = testApp({ services });

        const response = await send(
          app,
          method,
          `${PATH}?include_set_removals=${value}`
        );

        expect(response.status).toBe(200);
        await expect(response.json()).resolves.toStrictEqual({
          data: withoutRemovals(planUpdate),
        });
        expect(calls).toStrictEqual([[SESSION_ID]]);
      }
    );

    it.each([
      "include_set_removals=",
      "include_set_removals=1",
      "include_set_removals=yes",
      "include_set_removals=TRUE",
      "include_set_removals=true&include_set_removals=false",
    ])(
      "answers 400 invalid_request for ?%s, without calling the services",
      async (query) => {
        const { calls, services } = answering(service, planUpdate);
        const { app, reported } = testApp({ services });

        const response = await send(app, method, `${PATH}?${query}`);

        expect(response.status).toBe(400);
        const { error } = await response.json();
        expect(error.code).toBe("invalid_request");
        expect(error.message).toContain("include_set_removals");
        expect(calls).toStrictEqual([]);
        expect(reported).toStrictEqual([]);
      }
    );

    it("answers 404 not_found for a Workout Session that's missing or another User's, unreported", async () => {
      const { services } = answering(service, null);
      const { app, reported } = testApp({ services });

      const response = await send(app, method);

      expect(response.status).toBe(404);
      await expect(response.json()).resolves.toStrictEqual({
        error: { code: "not_found", message: "Workout Session not found" },
      });
      expect(reported).toStrictEqual([]);
    });

    it("strips fields beyond the contract", async () => {
      const { services } = answering(service, {
        ...planUpdate,
        changes: [
          // SAFETY: All remove_exercise fields are valid; the extra field tests stripping.
          {
            exercise_slug: "dips",
            kind: "remove_exercise",
            routineExerciseId: "2d3e4f5a-6b7c-4d8e-9f0a-1b2c3d4e5f6a",
          } as PlanUpdate["changes"][number],
        ],
        // SAFETY: The fixture plan has id and name; the extra field tests stripping.
        plan: {
          ...planUpdate.plan,
          user_id: "user_alice",
        } as PlanUpdateAnswer["plan"],
      });

      const { app } = testApp({ services });

      const response = await send(app, method);
      const { data } = await response.json();

      expect(data.changes).toStrictEqual([
        { exercise_slug: "dips", kind: "remove_exercise" },
      ]);
      expect(data.plan).toStrictEqual(planUpdate.plan);
    });

    it("answers 400 invalid_request for an id that isn't a uuid, without calling the services", async () => {
      const { calls, services } = answering(service, planUpdate);
      const { app, reported } = testApp({ services });

      const response = await send(
        app,
        method,
        "/v1/workout-sessions/not-a-uuid/plan-update"
      );

      expect(response.status).toBe(400);
      const { error } = await response.json();
      expect(error.code).toBe("invalid_request");
      expect(calls).toStrictEqual([]);
      expect(reported).toStrictEqual([]);
    });

    it("answers 401 without a token", async () => {
      const { app } = testApp();

      const response = await app.request(PATH, { method });

      expect(response.status).toBe(401);
    });
  }
);
