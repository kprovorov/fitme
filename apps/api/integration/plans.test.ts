import { randomBytes, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

import { asUser, profiles, withService } from "@fitme/db";
import { deleteTestUsers } from "@fitme/services/delete-test-users";
import { createPlan, deletePlan } from "@fitme/services/plans";
import type { NewPlanWithRoutines } from "@fitme/services/plans";
import { updateProfile } from "@fitme/services/profile";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createApp } from "../src/create-app.js";
import { createServicesFromEnv } from "../src/services.js";
import { clerk, signedInAs } from "../src/test/harness.js";
import { routinesOf } from "./routines.js";
import type { ServicesPlan } from "./routines.js";

/**
 * The app with the real services facade, through `asUser` on the local
 * stack's pooler (FITME_DATABASE_URL, set by the vitest config), as made-up
 * Clerk-style User ids with test-signed session tokens. Plans are seeded
 * through the services as each User, so RLS applies to the seeding too.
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

const metric = testUserId("metric");
const imperial = testUserId("imperial");
const noProfile = testUserId("noprofile");
const noPlans = testUserId("noplans");
const converting = testUserId("converting");
const users = [metric, imperial, noProfile, noPlans, converting];

/** Day A's Cover, as the Public API's create will assign one (ADR 0014). */
const dayACover = randomUUID();

/** A Plan of two Workouts: Day A with a Cover, Day B without. */
const newPlan = (name: string): NewPlanWithRoutines => ({
  description: `${name} description`,
  experience_level: "intermediate",
  frequency: 3,
  goal: "build_muscle",
  name,
  place: "gym",
  routines: [
    {
      cover: dayACover,
      description: "Squats then deadlifts",
      exercises: [
        {
          exercise_slug: "barbell-back-squat",
          sets: [
            {
              reps_recommended: 8,
              rest_recommended: 120,
              weight_recommended: 80.5,
            },
            {
              reps_recommended: 6,
              rest_recommended: 150,
              weight_recommended: 90,
            },
          ],
        },
        {
          exercise_slug: "barbell-deadlift",
          sets: [
            {
              reps_recommended: 5,
              rest_recommended: 180,
              weight_recommended: 120,
            },
          ],
        },
      ],
      name: "Day A",
    },
    {
      description: "Deadlifts only",
      exercises: [
        {
          exercise_slug: "barbell-deadlift",
          sets: [
            {
              reps_recommended: 5,
              rest_recommended: 180,
              weight_recommended: 100,
            },
          ],
        },
      ],
      name: "Day B",
    },
  ],
  workout_duration: 60,
});

const seedPlan = (userId: string, name: string) =>
  asUser(userId, (tx) => createPlan(tx, userId, newPlan(name)));

/** How long the conversion test keeps its conversion uncommitted. */
const CONVERSION_HOLD_MS = 1000;

/** A field of the services' answer the contract never shows. */
const LEGACY_OR_INTERNAL_FIELD =
  /"(?:exercise_id|exercise|deleted_at|request_key|user_id)"/u;

/** The status and body of a GET as `userId`. */
const get = async (path: string, userId: string) => {
  const response = await app.request(path, { headers: signedInAs(userId) });

  return { body: await response.json(), status: response.status };
};

/**
 * The Plan as the contract shows it: Exercises by slug only, its Routines
 * under `routines` and, by their old name, `workouts` (ADR 0029), with
 * `changes` since it was created. Read off the services' answer itself, never a
 * spread copy, which leaves their `routines` twin behind.
 */
const expected = (
  plan: ServicesPlan,
  weightUnit: "kg" | "lbs",
  changes: Partial<ServicesPlan> = {}
) => {
  const routines = routinesOf(plan).map((routine) => ({
    ...routine,
    exercises: routine.exercises.map(({ exercise_slug, id, order, sets }) => ({
      exercise_slug,
      id,
      order,
      sets,
    })),
  }));

  return {
    ...plan,
    ...changes,
    routines,
    weight_unit: weightUnit,
    workouts: routines,
  };
};

let older: ServicesPlan;
let active: ServicesPlan;
let deleted: ServicesPlan;
let imperialPlan: ServicesPlan;
let noProfilePlan: ServicesPlan;
let convertingPlan: ServicesPlan;

describe("plans against the local stack", () => {
  beforeAll(async () => {
    await withService((tx) =>
      tx.insert(profiles).values([
        {
          age: 30,
          gender: "female",
          height: "170",
          measurementSystem: "metric",
          userId: metric,
          weight: "60",
        },
        {
          age: 41,
          gender: "male",
          height: "70",
          measurementSystem: "us",
          userId: imperial,
          weight: "180",
        },
        {
          age: 35,
          gender: "female",
          height: "65",
          measurementSystem: "us",
          userId: converting,
          weight: "140",
        },
      ])
    );
    older = await seedPlan(metric, "Older");
    deleted = await seedPlan(metric, "Deleted");
    await asUser(metric, (tx) => deletePlan(tx, metric, deleted.id));
    // Created last, so it's the newest and (createPlan activates) the active one
    active = await seedPlan(metric, "Active");
    imperialPlan = await seedPlan(imperial, "Imperial");
    noProfilePlan = await seedPlan(noProfile, "No Profile");
    convertingPlan = await seedPlan(converting, "Converting");
  });

  afterAll(async () => {
    await deleteTestUsers(users);
  });

  describe("gET /v1/plans against the local stack", () => {
    it("lists the User's live Plans newest first with Routine summaries, under both names", async () => {
      const { body, status } = await get("/v1/plans", metric);

      expect(status).toBe(200);
      expect(
        body.data.map((plan: { id: string; is_active: boolean }) => [
          plan.id,
          plan.is_active,
        ])
      ).toStrictEqual([
        [active.id, true],
        [older.id, false],
      ]);
      expect(body.data[0].workouts).toStrictEqual([
        {
          cover: dayACover,
          exercise_count: 2,
          id: routinesOf(active)[0]?.id,
          name: "Day A",
          order: 1,
        },
        {
          cover: null,
          exercise_count: 1,
          id: routinesOf(active)[1]?.id,
          name: "Day B",
          order: 2,
        },
      ]);
      expect(body.data[0].routines).toStrictEqual(body.data[0].workouts);
    });

    it("answers an empty list for a User without Plans", async () => {
      await expect(get("/v1/plans", noPlans)).resolves.toStrictEqual({
        body: { data: [] },
        status: 200,
      });
    });
  });

  describe("gET /v1/plans/{id} against the local stack", () => {
    it("reads a Plan in full, in order, Exercises by slug only, in kg for metric", async () => {
      const { body, status } = await get(`/v1/plans/${older.id}`, metric);

      expect(status).toBe(200);
      expect(body).toStrictEqual({
        data: expected(older, "kg", { is_active: false }),
      });
      expect(
        body.data.workouts[0].exercises.map(
          (exercise: { exercise_slug: string; sets: { order: number }[] }) => [
            exercise.exercise_slug,
            exercise.sets.map((set) => set.order),
          ]
        )
      ).toStrictEqual([
        ["barbell-back-squat", [1, 2]],
        ["barbell-deadlift", [1]],
      ]);
      expect(
        body.data.workouts.map(
          (workout: { cover: string | null }) => workout.cover
        )
      ).toStrictEqual([dayACover, null]);
      expect(JSON.stringify(body)).not.toMatch(LEGACY_OR_INTERNAL_FIELD);
    });

    it("says lbs for a us Profile and kg without a Profile, weights as stored", async () => {
      const imperialRead = await get(`/v1/plans/${imperialPlan.id}`, imperial);
      expect(imperialRead.body).toStrictEqual({
        data: expected(imperialPlan, "lbs"),
      });
      expect(
        imperialRead.body.data.workouts[0].exercises[0].sets[0]
          .weight_recommended
      ).toBe(80.5);

      const noProfileRead = await get(
        `/v1/plans/${noProfilePlan.id}`,
        noProfile
      );

      expect(noProfileRead.body).toStrictEqual({
        data: expected(noProfilePlan, "kg"),
      });
    });

    it("answers 404 for a soft-deleted or missing Plan", async () => {
      const reads = await Promise.all(
        [deleted.id, randomUUID()].map((id) => get(`/v1/plans/${id}`, metric))
      );

      expect(
        reads.map(({ body, status }) => [status, body.error.code])
      ).toStrictEqual([
        [404, "not_found"],
        [404, "not_found"],
      ]);
    });

    it("answers 400 for a malformed id", async () => {
      const { body, status } = await get("/v1/plans/1", metric);
      expect(status).toBe(400);
      expect(body.error.code).toBe("invalid_request");
    });
  });

  describe("gET /v1/plans/active against the local stack", () => {
    it("reads the active Plan in full", async () => {
      await expect(get("/v1/plans/active", metric)).resolves.toStrictEqual({
        body: { data: expected(active, "kg") },
        status: 200,
      });
    });

    it("answers { data: null } without an active Plan", async () => {
      await expect(get("/v1/plans/active", noPlans)).resolves.toStrictEqual({
        body: { data: null },
        status: 200,
      });
    });
  });

  describe("plans across Users", () => {
    it("never shows another User's Plan, by id, in the list or as active", async () => {
      const byId = await get(`/v1/plans/${active.id}`, imperial);
      expect(byId.status).toBe(404);
      expect(byId.body.error.code).toBe("not_found");

      const list = await get("/v1/plans", imperial);
      expect(
        list.body.data.map((plan: { id: string }) => plan.id)
      ).toStrictEqual([imperialPlan.id]);

      const imperialActive = await get("/v1/plans/active", imperial);
      expect(imperialActive.body.data.id).toBe(imperialPlan.id);
      const noPlansActive = await get("/v1/plans/active", noPlans);
      expect(noPlansActive.body).toStrictEqual({
        data: null,
      });
    });
  });

  describe("a Plan read during a measurement-system conversion", () => {
    it("waits for the conversion, then answers its weights in the new unit", async () => {
      let answered = false;

      const readPlan = async () => {
        const response = await get(
          `/v1/plans/${convertingPlan.id}`,
          converting
        );

        answered = true;

        return response;
      };

      const { read, answeredBeforeCommit } = await asUser(
        converting,
        async (tx) => {
          // us → metric: 80.5 and 90 lbs are stored as 36.51 and 40.82 kg once this commits
          await updateProfile(tx, converting, { measurement_system: "metric" });
          const pendingRead = readPlan();
          await delay(CONVERSION_HOLD_MS);

          return { answeredBeforeCommit: answered, read: pendingRead };
        }
      );

      const { body, status } = await read;

      expect(answeredBeforeCommit).toBeFalsy();
      expect(status).toBe(200);
      expect(body.data.weight_unit).toBe("kg");
      expect(
        body.data.workouts[0].exercises[0].sets.map(
          (set: { weight_recommended: number }) => set.weight_recommended
        )
      ).toStrictEqual([36.51, 40.82]);
    });
  });
});
