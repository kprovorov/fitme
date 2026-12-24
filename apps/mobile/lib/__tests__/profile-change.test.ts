import { describe, expect, it } from "@jest/globals";

import type { Profile } from "~/hooks/queries/profiles";
import { withProfileChange } from "~/lib/profile-change";

const PROFILE: Profile = {
  age: 31,
  experience_level: "intermediate",
  frequency: 4,
  gender: "male",
  goal: "muscle-gain",
  height: 178,
  measurement_system: "metric",
  place: "gym",
  units: { height: "cm", weight: "kg" },
  weight: 82.5,
  workout_duration: 60,
};

describe("a change on top of the Profile", () => {
  it("puts an answer in and leaves the rest", () => {
    expect(withProfileChange(PROFILE, { goal: "fat-loss" })).toEqual({
      ...PROFILE,
      goal: "fat-loss",
    });
  });

  it("converts the other of height and weight with the units, as the API does", () => {
    expect(
      withProfileChange(PROFILE, { height: 71, measurement_system: "us" })
    ).toEqual({
      ...PROFILE,
      height: 71,
      measurement_system: "us",
      units: { height: "in", weight: "lbs" },
      weight: 181.88,
    });
  });

  it("converts back to metric", () => {
    const imperial = withProfileChange(PROFILE, {
      height: 70,
      measurement_system: "uk",
    });

    expect(
      withProfileChange(imperial, { measurement_system: "metric", weight: 80 })
    ).toMatchObject({
      height: 177.8,
      units: { height: "cm", weight: "kg" },
      weight: 80,
    });
  });

  it("converts nothing between us and uk, or in the same units", () => {
    const us = withProfileChange(PROFILE, {
      height: 70,
      measurement_system: "us",
    });

    expect(withProfileChange(us, { measurement_system: "uk" })).toEqual({
      ...us,
      measurement_system: "uk",
    });
    expect(
      withProfileChange(PROFILE, { measurement_system: "metric", weight: 90 })
    ).toEqual({ ...PROFILE, weight: 90 });
  });

  it("leaves an empty height or weight empty", () => {
    expect(
      withProfileChange(
        { ...PROFILE, height: null },
        { measurement_system: "us", weight: 180 }
      )
    ).toMatchObject({ height: null, weight: 180 });
  });

  it("shows the same once the API has saved it: applying it twice changes nothing", () => {
    const change = { height: 70, measurement_system: "us" } as const;
    const once = withProfileChange(PROFILE, change);

    expect(withProfileChange(once, change)).toEqual(once);
  });
});
