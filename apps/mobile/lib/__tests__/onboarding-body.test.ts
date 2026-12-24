/**
 * The rules of onboarding's body questions (FIT-1328): the units the phone's
 * region starts in, which imperial system a tab picks, where height and
 * weight start, and the whole values the wheels stand on.
 */
import { describe, expect, it } from "@jest/globals";

import {
  deviceMeasurementSystem,
  feetAndInchesOf,
  inchesOf,
  startingBodyValue,
  systemForUnits,
  wheelValue,
} from "~/lib/onboarding-body";

describe("units", () => {
  it("starts from the phone's region", () => {
    expect(deviceMeasurementSystem("US")).toBe("us");
    expect(deviceMeasurementSystem("GB")).toBe("uk");
    expect(deviceMeasurementSystem("DE")).toBe("metric");
    expect(deviceMeasurementSystem("UA")).toBe("metric");
    expect(deviceMeasurementSystem(null)).toBe("metric");
  });

  it("picks uk in the United Kingdom and us anywhere else for imperial", () => {
    expect(systemForUnits("imperial", "metric", "GB")).toBe("uk");
    expect(systemForUnits("imperial", "metric", "DE")).toBe("us");
    expect(systemForUnits("imperial", "uk", "US")).toBe("uk");
    expect(systemForUnits("metric", "us", "US")).toBe("metric");
  });
});

describe("starting values", () => {
  it("start by gender, in either units, the men's without one", () => {
    expect(startingBodyValue("height", "male", "metric")).toBe(178);
    expect(startingBodyValue("weight", "male", "us")).toBe(176);
    expect(startingBodyValue("height", "female", "uk")).toBe(65);
    expect(startingBodyValue("weight", "female", "metric")).toBe(65);
    expect(startingBodyValue("height", null, "us")).toBe(70);
  });
});

describe("the wheels", () => {
  it("stand on the whole value nearest the answer, within the bounds", () => {
    expect(wheelValue("height", 70.866)).toBe(71);
    expect(wheelValue("weight", 0.3)).toBe(1);
    expect(wheelValue("weight", 2204.6)).toBe(1000);
    expect(wheelValue("age", 9)).toBe(10);
  });

  it("add feet and inches up to a height the Profile takes", () => {
    expect(feetAndInchesOf(70)).toEqual({ feet: 5, inches: 10 });
    expect(inchesOf(0, 0)).toBe(1);
    expect(inchesOf(25, 6)).toBe(300);
    expect(inchesOf(6, 2)).toBe(74);
  });
});
