/**
 * The Arnold redesign flag: off unless the build turns it on, switched by a
 * test with its setter and put back after each test.
 */
import { describe, expect, it } from "@jest/globals";

import {
  isArnoldRedesignEnabled,
  resetFeatureFlags,
  setArnoldRedesignEnabled,
} from "~/lib/feature-flags";

describe("the Arnold redesign flag", () => {
  it("is off by default", () => {
    expect(isArnoldRedesignEnabled()).toBe(false);
  });

  it("is switched on and off by its setter", () => {
    setArnoldRedesignEnabled(true);
    expect(isArnoldRedesignEnabled()).toBe(true);

    setArnoldRedesignEnabled(false);
    expect(isArnoldRedesignEnabled()).toBe(false);
  });

  it("goes back to the build's value on reset", () => {
    setArnoldRedesignEnabled(true);
    resetFeatureFlags();

    expect(isArnoldRedesignEnabled()).toBe(false);
  });

  it("is switched on here, for the next test to find off", () => {
    setArnoldRedesignEnabled(true);
    expect(isArnoldRedesignEnabled()).toBe(true);
  });

  it("is off again after the last test switched it on", () => {
    expect(isArnoldRedesignEnabled()).toBe(false);
  });
});
