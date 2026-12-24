/**
 * The new onboarding's flag (FIT-1316): on only in a development build
 * given `EXPO_PUBLIC_NEW_ONBOARDING=true`, so a released build can't switch
 * it on whatever its environment.
 */
import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";

import {
  isNewOnboardingOn,
  overrideNewOnboarding,
  signedOutStart,
} from "~/lib/new-onboarding";

const globals = globalThis as { __DEV__?: boolean };
const developmentBuild = globals.__DEV__;

beforeEach(() => {
  // The build's own answer, not the Jest setup's.
  overrideNewOnboarding(null);
});

afterEach(() => {
  globals.__DEV__ = developmentBuild;
  delete process.env.EXPO_PUBLIC_NEW_ONBOARDING;
});

describe("the new onboarding's flag", () => {
  it("is on in a development build that asks for it", () => {
    globals.__DEV__ = true;
    process.env.EXPO_PUBLIC_NEW_ONBOARDING = "true";

    expect(isNewOnboardingOn()).toBe(true);
    expect(signedOutStart()).toBe("/start");
  });

  it("is off in a released build, whatever its environment", () => {
    globals.__DEV__ = false;
    process.env.EXPO_PUBLIC_NEW_ONBOARDING = "true";

    expect(isNewOnboardingOn()).toBe(false);
    expect(signedOutStart()).toBe("/auth");
  });

  it.each([undefined, "false", "1", ""])(
    "is off in a development build given %p",
    (value) => {
      globals.__DEV__ = true;

      if (value === undefined) {
        delete process.env.EXPO_PUBLIC_NEW_ONBOARDING;
      } else {
        process.env.EXPO_PUBLIC_NEW_ONBOARDING = value;
      }

      expect(isNewOnboardingOn()).toBe(false);
    }
  );

  it("follows a test's override over the build", () => {
    globals.__DEV__ = false;
    overrideNewOnboarding(true);

    expect(isNewOnboardingOn()).toBe(true);
  });
});
