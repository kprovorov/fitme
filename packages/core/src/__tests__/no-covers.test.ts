import { describe, expect, expectTypeOf, it } from "vitest";

import packageJson from "../../package.json" with { type: "json" };
import * as core from "../index";
import type { Routine, RoutineData } from "../models";

describe("core without Covers (ADR 0030)", () => {
  it("exports no Cover picker", () => {
    expect(Object.keys(core)).not.toContain("pickCovers");
    expect(Object.keys(packageJson.exports)).not.toContain("./covers");
  });

  it("has no Cover types", () => {
    // @ts-expect-error: the Cover picker's input type is gone
    expectTypeOf<core.CoverRoutine>().not.toBeNever();
    // @ts-expect-error: the Cover picker's option type is gone
    expectTypeOf<core.CoverOption>().not.toBeNever();
    // @ts-expect-error: the Cover picker's input is gone
    expectTypeOf<core.PickCoversInput>().not.toBeNever();
  });

  it("gives a Routine no Cover", () => {
    expectTypeOf<Routine>().not.toHaveProperty("cover");
    expectTypeOf<RoutineData>().not.toHaveProperty("cover");
  });
});
