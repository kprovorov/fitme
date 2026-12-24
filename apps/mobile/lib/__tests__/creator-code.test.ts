/**
 * Where the app reads a Creator code from, and who has paid before, over
 * the fake RevenueCat customer's own customer info.
 */
import { afterEach, describe, expect, it, jest } from "@jest/globals";
import Purchases from "react-native-purchases";

import {
  CREATOR_OFFER_WAIT_MS,
  creatorCodeOf,
  hasPaidBefore,
  prepareCreatorOffer,
  shouldAskForCreatorCode,
} from "~/lib/creator-code";
import { fakeRevenueCat } from "~/test-utils/fake-revenuecat";

jest.mock(
  "react-native-purchases",
  () =>
    jest.requireActual<typeof import("~/test-utils/fake-revenuecat")>(
      "~/test-utils/fake-revenuecat"
    ).purchasesModule
);

const MIKE = { code: "TESTMIKE", name: "Mike" };

describe("creatorCodeOf", () => {
  it("reads the code and its Creator from the public metadata", () => {
    expect(creatorCodeOf({ publicMetadata: { creatorCode: MIKE } })).toEqual(
      MIKE
    );
  });

  it("answers none without one, or with one it can't read", () => {
    expect(creatorCodeOf(null)).toBeNull();
    expect(creatorCodeOf({ publicMetadata: {} })).toBeNull();
    expect(
      creatorCodeOf({ publicMetadata: { creatorCode: { code: "TESTMIKE" } } })
    ).toBeNull();
    expect(
      creatorCodeOf({ publicMetadata: { creatorCode: "TESTMIKE" } })
    ).toBeNull();
  });
});

describe("hasPaidBefore", () => {
  it("is false for a customer who never paid, or is in a free trial", async () => {
    expect(hasPaidBefore(await Purchases.getCustomerInfo())).toBe(false);

    fakeRevenueCat.setPro("trial");
    expect(hasPaidBefore(await Purchases.getCustomerInfo())).toBe(false);
  });

  it("is false for a promotional grant, which nobody paid for", async () => {
    fakeRevenueCat.setPro("promotional");

    expect(hasPaidBefore(await Purchases.getCustomerInfo())).toBe(false);
  });

  it("is true for a paid subscription, active or lapsed", async () => {
    fakeRevenueCat.setPro("renewing");
    expect(hasPaidBefore(await Purchases.getCustomerInfo())).toBe(true);

    fakeRevenueCat.setLapsed();
    expect(hasPaidBefore(await Purchases.getCustomerInfo())).toBe(true);
  });
});

describe("shouldAskForCreatorCode", () => {
  it("asks nobody who has a code", async () => {
    expect(
      shouldAskForCreatorCode(MIKE, await Purchases.getCustomerInfo())
    ).toBe(false);
  });

  it("asks a User whose payments can't be read", () => {
    expect(shouldAskForCreatorCode(null, undefined)).toBe(true);
    expect(shouldAskForCreatorCode(null, null)).toBe(true);
  });

  it("asks nobody who has paid before", async () => {
    fakeRevenueCat.setLapsed();

    expect(
      shouldAskForCreatorCode(null, await Purchases.getCustomerInfo())
    ).toBe(false);
  });
});

describe("prepareCreatorOffer", () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it("promises nothing when the store never answers, rather than wait forever", async () => {
    jest.useFakeTimers();
    fakeRevenueCat.holdTrialChecks();
    const offer = prepareCreatorOffer(MIKE.code);
    await jest.advanceTimersByTimeAsync(CREATOR_OFFER_WAIT_MS);

    await expect(offer).resolves.toBe("none");
    expect(fakeRevenueCat.attributes).toEqual({ creator_code: MIKE.code });
  });

  it("answers the free month, and leaves no timer behind", async () => {
    jest.useFakeTimers();

    await expect(prepareCreatorOffer(MIKE.code)).resolves.toBe("free_month");
    expect(jest.getTimerCount()).toBe(0);
  });
});
