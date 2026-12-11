import { describe, expect, it } from "vitest";

import { exerciseNameFromSlug } from "..";
import { splitName } from "../names";

describe("name splitting", () => {
  it("splits a full name on the first space", () => {
    expect(splitName("Mary Jane Watson")).toStrictEqual({
      firstName: "Mary",
      lastName: "Jane Watson",
    });
  });

  it("makes a single word the first name", () => {
    expect(splitName("Zendaya")).toStrictEqual({
      firstName: "Zendaya",
      lastName: "",
    });
  });

  it("ignores spaces around and between the names", () => {
    expect(splitName("  Peter   Parker ")).toStrictEqual({
      firstName: "Peter",
      lastName: "Parker",
    });
    expect(splitName(" Zendaya ")).toStrictEqual({
      firstName: "Zendaya",
      lastName: "",
    });
  });
});

describe("exercise names from slugs", () => {
  it.each([
    ["barbell-back-squat", "Barbell back squat"],
    ["pull-ups", "Pull ups"],
    ["squat", "Squat"],
    ["90-90-hip-switch", "90 90 hip switch"],
    ["--odd--slug-", "Odd slug"],
  ])("names %j %j", (slug, name) => {
    expect(exerciseNameFromSlug(slug)).toBe(name);
  });

  it("falls back to the slug itself when it has no words", () => {
    expect(exerciseNameFromSlug("---")).toBe("---");
  });
});
