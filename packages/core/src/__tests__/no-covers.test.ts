import { describe, expect, it } from "vitest";

import * as core from "../index";

describe("Covers (ADR 0030)", () => {
  it("leave core: no Cover picker is exported", () => {
    expect(Object.keys(core)).not.toContain("pickCovers");
  });
});
