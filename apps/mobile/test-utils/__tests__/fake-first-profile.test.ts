/**
 * The fake Public API's `PUT /v1/profile` creating a first Profile, through
 * the real client, as the API does it: every weight stored without a Profile
 * is in kilograms, so one in US or UK units converts them, once, while the
 * height and weight it was sent stay as they are.
 */
import { beforeEach, describe, expect, it } from "@jest/globals";

import { publicApi } from "~/lib/public-api";
import {
  backend,
  FAKE_USER_ID,
  fakePublicApi,
} from "~/test-utils/fake-public-api";

const ANSWERS = { age: 30, gender: "female", height: 67, weight: 132 } as const;

const putProfile = async (measurement_system: "metric" | "uk" | "us") => {
  const { data } = await publicApi().PUT("/v1/profile", {
    body: { ...ANSWERS, measurement_system },
  });

  return data?.data;
};

const plannedWeight = async () => {
  const { data } = await publicApi().GET("/v1/plans/{id}", {
    params: { path: { id: "plan-1" } },
  });

  return {
    unit: data?.data.weight_unit,
    weight: data?.data.routines[0]?.exercises[0]?.sets[0]?.weight_recommended,
  };
};

beforeEach(() => {
  backend.reset();
  fakePublicApi.reset();
  backend.seedPlan({
    id: "plan-1",
    name: "Strength",
    routines: [
      {
        exercises: [
          {
            sets: [
              {
                reps_recommended: 5,
                rest_recommended: 180,
                weight_recommended: 100,
              },
            ],
            slug: "barbell-back-squat",
          },
        ],
        id: "routine-1",
        name: "Leg Day",
      },
    ],
  });
});

describe("a first Profile", () => {
  it.each(["us", "uk"] as const)(
    "converts the stored weights in %s, once, and none of its own",
    async (system) => {
      await expect(plannedWeight()).resolves.toEqual({
        unit: "kg",
        weight: 100,
      });

      const created = await putProfile(system);
      await putProfile(system);

      expect(created).toMatchObject({ height: 67, weight: 132 });
      expect(backend.profile(FAKE_USER_ID)).toMatchObject({
        height: 67,
        weight: 132,
      });
      await expect(plannedWeight()).resolves.toEqual({
        unit: "lbs",
        weight: 220.46,
      });
    }
  );

  it("converts nothing in metric", async () => {
    await putProfile("metric");

    await expect(plannedWeight()).resolves.toEqual({ unit: "kg", weight: 100 });
  });
});
