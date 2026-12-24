import { describe, expect, it } from "@jest/globals";

import { mixHexColors } from "~/lib/mix-colors";

describe("mixHexColors", () => {
  it("answers each end at 0 and 1", () => {
    expect(mixHexColors("#141414", "#1e1e1e", 0)).toBe("#141414");
    expect(mixHexColors("#141414", "#1e1e1e", 1)).toBe("#1e1e1e");
  });

  it("answers the color part of the way, per channel", () => {
    expect(mixHexColors("#000000", "#ff8000", 0.5)).toBe("#804000");
    expect(mixHexColors("#141414", "#1E1E1E", 0.6)).toBe("#1a1a1a");
  });

  it("holds the share between 0 and 1", () => {
    expect(mixHexColors("#141414", "#1e1e1e", -1)).toBe("#141414");
    expect(mixHexColors("#141414", "#1e1e1e", 2)).toBe("#1e1e1e");
  });

  it("answers the end color as it is for one that isn't a 6-digit hex", () => {
    expect(mixHexColors("red", "#1e1e1e", 0.5)).toBe("#1e1e1e");
    expect(mixHexColors("#141414", "#1e1e1e80", 0.5)).toBe("#1e1e1e80");
  });
});
