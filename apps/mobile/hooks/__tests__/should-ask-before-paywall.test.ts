/**
 * How long Get my plan waits for RevenueCat and the App Store before it asks
 * for a promo code anyway (FIT-1333), on a fake clock over the fake
 * RevenueCat customer. Who is asked is in
 * `__tests__/onboarding-promo-sheet.test.tsx`.
 */
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";

import {
  ASK_BEFORE_PAYWALL_WAIT_MS,
  shouldAskBeforePaywall,
} from "~/hooks/revenueCat";
import { fakeRevenueCat } from "~/test-utils/fake-revenuecat";

jest.mock(
  "@clerk/expo",
  () =>
    jest.requireActual<typeof import("~/test-utils/fake-clerk")>(
      "~/test-utils/fake-clerk"
    ).clerkModule
);

jest.mock(
  "react-native-purchases",
  () =>
    jest.requireActual<typeof import("~/test-utils/fake-revenuecat")>(
      "~/test-utils/fake-revenuecat"
    ).purchasesModule
);

/** Asks, and answers what it has said so far (`null` while it waits). */
const ask = () => {
  const said: { answer: boolean | null } = { answer: null };

  const listen = async () => {
    said.answer = await shouldAskBeforePaywall();
  };

  void listen();

  return said;
};

const pass = (ms: number) => jest.advanceTimersByTimeAsync(ms);

describe("the wait for who is asked for a promo code", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("asks after a few seconds when the App Store never answers", async () => {
    fakeRevenueCat.holdTrialChecks();
    const said = ask();
    await pass(ASK_BEFORE_PAYWALL_WAIT_MS - 1);

    expect(said.answer).toBeNull();

    await pass(1);

    expect(said.answer).toBe(true);
  });

  it("asks after the same wait when RevenueCat never answers", async () => {
    fakeRevenueCat.holdReads();
    const said = ask();
    await pass(ASK_BEFORE_PAYWALL_WAIT_MS);

    expect(said.answer).toBe(true);
  });

  it("tells RevenueCat who the User is before it asks about the trial", async () => {
    fakeRevenueCat.startAnonymous();
    const said = ask();
    await pass(0);

    expect(said.answer).toBe(true);
    expect(fakeRevenueCat.calls).toEqual([
      "logIn",
      "getOfferings",
      "checkTrialOrIntroductoryPriceEligibility",
    ]);
  });

  it("doesn't wait for the App Store about someone who has paid", async () => {
    fakeRevenueCat.setLapsed();
    fakeRevenueCat.holdTrialChecks();
    const said = ask();
    await pass(0);

    expect(said.answer).toBe(false);
    expect(jest.getTimerCount()).toBe(0);
  });
});
