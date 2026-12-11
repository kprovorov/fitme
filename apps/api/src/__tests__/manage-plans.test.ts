import type { PlanChanges } from "@fitme/services/plans";
import { describe, expect, it } from "vitest";

import type { PlanInFull, UserServices } from "../services.js";
import { fakeServices, signedInAs, testApp } from "../test/harness.js";

const planId = "6f0c1d7e-3b1a-4d7e-9a43-2f6b0c1e5a10";
const routineId = "a1d6c0b2-7e3f-4f0a-9c1d-3b5e7a9c1d20";

/** A Plan in full as the facade answers it: its Routines under `routines`. */
const plan: PlanInFull = {
  created_at: "2026-10-20T09:00:00+00:00",
  description: "Three full-body days",
  experience_level: "intermediate",
  frequency: 3,
  goal: "muscle-gain",
  id: planId,
  is_active: true,
  name: "Full body",
  note: null,
  place: "gym",
  routines: [
    {
      description: "Legs and pulls",
      exercises: [
        {
          exercise_slug: "barbell-back-squat",
          id: "c3f8e2d4-9a51-4b2c-9e3f-5d7a9c1e3f40",
          order: 1,
          sets: [
            {
              id: "d4a9f3e5-0b62-4c3d-8f4a-6e8b0d2f4a50",
              order: 1,
              reps_recommended: 8,
              rest_recommended: 120,
              weight_recommended: 80.5,
            },
          ],
        },
      ],
      id: routineId,
      name: "Day A",
      order: 1,
    },
  ],
  updated_at: "2026-10-21T09:00:00+00:00",
  workout_duration: 60,
};

/** The Plan in full as the contract shows it, without its `weight_unit`. */
const detail = plan;

/** A Cover the services still answer for a Routine (ADR 0030): never shown. */
const STORED_COVER = "0b6f2a54-3c1d-4e8f-9a7b-2d5c6e1f8a90";

/** `plan` as the facade answers it, with fields the contract never shows. */
const weighed = (
  changes: Partial<PlanInFull> = {},
  weightUnit: "kg" | "lbs" = "kg"
) => ({
  value: {
    ...plan,
    deleted_at: null,
    routines: plan.routines.map((routine) => ({
      ...routine,
      cover: STORED_COVER,
    })),
    user_id: "user_alice",
    ...changes,
  },
  weightUnit,
});

// Includes the extra fields sent to check rejection of unknown metadata and of
// a Plan's days under their old name, which the API no longer takes.
interface PlanPatchBody extends PlanChanges {
  owner?: string;
  workouts?: unknown;
}

const json = (method: string, body: PlanPatchBody) => ({
  body: JSON.stringify(body),
  headers: { ...signedInAs("user_alice"), "content-type": "application/json" },
  method,
});

const patch = (
  services: Partial<UserServices>,
  body: PlanPatchBody,
  id = planId
) => {
  const harness = testApp({ services: fakeServices(services) });

  return {
    ...harness,
    response: harness.app.request(`/v1/plans/${id}`, json("PATCH", body)),
  };
};

describe("pATCH /v1/plans/{id}", () => {
  it("changes only the given fields and answers the Plan in full", async () => {
    const asked: unknown[] = [];

    const { reported, response, servicesFor } = patch(
      {
        updatePlan: (id, changes) => {
          asked.push([id, changes]);

          return Promise.resolve(
            weighed({ name: "Renamed", note: "Deload" }, "lbs")
          );
        },
      },
      { name: "Renamed", note: "Deload" }
    );

    const answered = await response;

    expect(answered.status).toBe(200);
    await expect(answered.json()).resolves.toStrictEqual({
      data: { ...detail, name: "Renamed", note: "Deload", weight_unit: "lbs" },
    });
    expect(asked).toStrictEqual([
      [planId, { name: "Renamed", note: "Deload" }],
    ]);
    expect(servicesFor).toStrictEqual(["user_alice"]);
    expect(reported).toStrictEqual([]);
  });

  it("takes every metadata field, and note null clears the note", async () => {
    const changes = {
      description: "Four days",
      experience_level: "advanced",
      frequency: 4,
      goal: "strength-performance",
      name: "Strength",
      note: null,
      place: "home",
      workout_duration: 45,
    };

    const asked: unknown[] = [];

    const { response } = patch(
      {
        updatePlan: (_id, given) => {
          asked.push(given);

          return Promise.resolve(weighed(changes));
        },
      },
      changes
    );

    const answered = await response;

    expect(answered.status).toBe(200);
    expect(asked).toStrictEqual([changes]);
  });

  it.each([
    ["routines", { routines: [] }],
    ["workouts", { workouts: [] }],
    ["an unknown field", { name: "Renamed", owner: "user_bob" }],
    ["an empty body", {}],
    ["an invalid value", { frequency: 0 }],
    ["an unknown goal", { goal: "fly" }],
    ["a blank name", { name: "  " }],
  ])(
    "answers 400 invalid_request, nothing changed, for %s",
    async (_label, body) => {
      const { reported, response } = patch({}, body);

      const answered = await response;

      expect(answered.status).toBe(400);
      const result = await answered.json();

      expect(result.error.code).toBe("invalid_request");
      expect(reported).toStrictEqual([]);
    }
  );

  it.each(["routines", "workouts"])("names %s in its 400", async (field) => {
    const { response } = patch({}, { name: "Renamed", [field]: [] });

    const answered = await response;
    const body = await answered.json();

    expect(body.error.message).toContain(field);
  });

  it("answers 404 not_found, unreported, for a Plan the services don't find", async () => {
    const { reported, response } = patch(
      { updatePlan: () => Promise.resolve(null) },
      { name: "Renamed" }
    );

    const answered = await response;

    expect(answered.status).toBe(404);
    await expect(answered.json()).resolves.toStrictEqual({
      error: { code: "not_found", message: "Plan not found" },
    });
    expect(reported).toStrictEqual([]);
  });

  it("answers 400 invalid_request for an id that isn't a uuid", async () => {
    const { response } = patch({}, { name: "Renamed" }, "not-a-uuid");

    const answered = await response;

    expect(answered.status).toBe(400);
  });

  it("answers 401 without a session token", async () => {
    const { app } = testApp();

    const response = await app.request(`/v1/plans/${planId}`, {
      body: JSON.stringify({ name: "Renamed" }),
      headers: { "content-type": "application/json" },
      method: "PATCH",
    });

    expect(response.status).toBe(401);
  });
});

const post = (services: Partial<UserServices>, id = planId) => {
  const harness = testApp({ services: fakeServices(services) });

  return {
    ...harness,
    response: harness.app.request(`/v1/plans/${id}/activate`, {
      headers: signedInAs("user_alice"),
      method: "POST",
    }),
  };
};

describe("pOST /v1/plans/{id}/activate", () => {
  it("activates the Plan and answers it in full", async () => {
    const asked: string[] = [];

    const { reported, response, servicesFor } = post({
      activatePlan: (id) => {
        asked.push(id);

        return Promise.resolve(weighed({ is_active: true }, "lbs"));
      },
    });

    const answered = await response;

    expect(answered.status).toBe(200);
    await expect(answered.json()).resolves.toStrictEqual({
      data: { ...detail, is_active: true, weight_unit: "lbs" },
    });
    expect(asked).toStrictEqual([planId]);
    expect(servicesFor).toStrictEqual(["user_alice"]);
    expect(reported).toStrictEqual([]);
  });

  it("answers 404 not_found, unreported, for a Plan the services don't find", async () => {
    const { reported, response } = post({
      activatePlan: () => Promise.resolve(null),
    });

    const answered = await response;

    expect(answered.status).toBe(404);
    await expect(answered.json()).resolves.toStrictEqual({
      error: { code: "not_found", message: "Plan not found" },
    });
    expect(reported).toStrictEqual([]);
  });

  it("answers 400 invalid_request for an id that isn't a uuid", async () => {
    const { response } = post({}, "not-a-uuid");

    const answered = await response;

    expect(answered.status).toBe(400);
    const body = await answered.json();

    expect(body.error.code).toBe("invalid_request");
  });

  it("answers 401 without a session token", async () => {
    const { app } = testApp();

    const response = await app.request(`/v1/plans/${planId}/activate`, {
      method: "POST",
    });

    expect(response.status).toBe(401);
  });
});

const remove = (services: Partial<UserServices>, id = planId) => {
  const harness = testApp({ services: fakeServices(services) });

  return {
    ...harness,
    response: harness.app.request(`/v1/plans/${id}`, {
      headers: signedInAs("user_alice"),
      method: "DELETE",
    }),
  };
};

const deleted = (alreadyDeleted: boolean) => ({
  alreadyDeleted,
  deleted: true as const,
  plan: { id: planId, name: "Full body" },
});

describe("dELETE /v1/plans/{id}", () => {
  it.each([
    ["deletes the Plan", false],
    ["answers the same for a Plan already deleted", true],
  ])("%s: 204 with no body", async (_label, alreadyDeleted) => {
    const asked: string[] = [];

    const { reported, response, servicesFor } = remove({
      deletePlan: (id) => {
        asked.push(id);

        return Promise.resolve(deleted(alreadyDeleted));
      },
    });

    const answered = await response;

    expect(answered.status).toBe(204);
    await expect(answered.text()).resolves.toBe("");
    expect(asked).toStrictEqual([planId]);
    expect(servicesFor).toStrictEqual(["user_alice"]);
    expect(reported).toStrictEqual([]);
  });

  it("answers 404 not_found, unreported, for a Plan the User never had", async () => {
    const { reported, response } = remove({
      deletePlan: () => Promise.resolve(null),
    });

    const answered = await response;

    expect(answered.status).toBe(404);
    await expect(answered.json()).resolves.toStrictEqual({
      error: { code: "not_found", message: "Plan not found" },
    });
    expect(reported).toStrictEqual([]);
  });

  it("answers 400 invalid_request for an id that isn't a uuid", async () => {
    const { response } = remove({}, "not-a-uuid");

    const answered = await response;

    expect(answered.status).toBe(400);
  });

  it("answers 401 without a session token", async () => {
    const { app } = testApp();

    const response = await app.request(`/v1/plans/${planId}`, {
      method: "DELETE",
    });

    expect(response.status).toBe(401);
  });
});
