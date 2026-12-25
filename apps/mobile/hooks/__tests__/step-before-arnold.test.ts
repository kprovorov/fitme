/**
 * How long Get my plan waits for RevenueCat and the App Store before it goes
 * on without them (FIT-1333), and Fitme Pro read once the paywall has closed
 * (FIT-1335), on a fake clock over the fake RevenueCat customer. Who is asked
 * for a promo code is in `__tests__/onboarding-promo-sheet.test.tsx`, and
 * where everyone lands in `__tests__/onboarding-paywall.test.tsx`.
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
  PRO_READ_WAIT_MS,
  readIsPro,
  stepBeforeArnold,
  useIsProQuery,
} from "~/hooks/revenueCat";
import type { StepBeforeArnold } from "~/hooks/revenueCat";
import { fakeClerk } from "~/test-utils/fake-clerk";
import { FAKE_USER_ID } from "~/test-utils/fake-identity";
import { fakeRevenueCat } from "~/test-utils/fake-revenuecat";
import { createTestQueryClient } from "~/test-utils/query-client";
import { signInAs } from "~/test-utils/signed-in-user";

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
  const said: { answer: StepBeforeArnold | null } = { answer: null };

  const listen = async () => {
    said.answer = await stepBeforeArnold();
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

    expect(said.answer).toBe("promo_code");
  });

  it("asks after the same wait when RevenueCat never answers", async () => {
    fakeRevenueCat.holdReads();
    const said = ask();
    await pass(ASK_BEFORE_PAYWALL_WAIT_MS);

    expect(said.answer).toBe("promo_code");
  });

  it("tells RevenueCat who the User is before it asks about the trial", async () => {
    fakeRevenueCat.startAnonymous();
    const said = ask();
    await pass(0);

    expect(said.answer).toBe("promo_code");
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

    expect(said.answer).toBe("paywall");
    expect(jest.getTimerCount()).toBe(0);
  });

  it("goes to the paywall after the wait for a User who has a code", async () => {
    fakeClerk.setUser({
      creatorCode: { code: "TESTMIKE", name: "Mike" },
      id: FAKE_USER_ID,
    });
    fakeRevenueCat.holdReads();
    const said = ask();
    await pass(ASK_BEFORE_PAYWALL_WAIT_MS);

    expect(said.answer).toBe("paywall");
  });

  it("doesn't ask the App Store about someone who has Fitme Pro", async () => {
    fakeRevenueCat.setPro("trial");
    const said = ask();
    await pass(0);

    expect(said.answer).toBe("none");
    expect(fakeRevenueCat.calls).toEqual([]);
  });
});

describe("Fitme Pro read once the paywall has closed", () => {
  const read = () => {
    const client = createTestQueryClient();
    // What the app read before the User bought it.
    client.setQueryData(useIsProQuery.getKey(), false);

    return {
      answer: readIsPro(client),
      shown: () => client.getQueryData(useIsProQuery.getKey()),
    };
  };

  it("puts a purchase where the Arnold screen reads it", async () => {
    fakeRevenueCat.setPro("trial");
    const { answer, shown } = read();

    await expect(answer).resolves.toBe(true);
    expect(shown()).toBe(true);
  });

  it("counts as none when it can't be read", async () => {
    fakeRevenueCat.failReads();
    const { answer, shown } = read();

    await expect(answer).resolves.toBe(false);
    expect(shown()).toBe(false);
  });

  it("counts as none once it has taken too long", async () => {
    jest.useFakeTimers();
    fakeRevenueCat.setPro("trial");
    fakeRevenueCat.holdReads();
    const { answer } = read();
    await pass(PRO_READ_WAIT_MS);
    jest.useRealTimers();

    await expect(answer).resolves.toBe(false);
  });

  // Signing out clears the cache, which one key serves for every User.
  it("shows nobody the Pro of a User who signed out meanwhile", async () => {
    const client = createTestQueryClient();
    fakeRevenueCat.setPro("trial");
    const release = fakeRevenueCat.holdReads();
    const answer = readIsPro(client);
    signInAs(null);
    client.clear();
    release();

    await expect(answer).resolves.toBe(false);
    expect(client.getQueryData(useIsProQuery.getKey())).toBeUndefined();
  });

  it("leaves the read of whoever signed in next alone", async () => {
    const client = createTestQueryClient();
    fakeRevenueCat.setPro("trial");
    const release = fakeRevenueCat.holdReads();
    const answer = readIsPro(client);
    signInAs("user_someone_else");
    client.clear();
    const theirs = Promise.withResolvers<boolean>();

    const theirRead = client.fetchQuery({
      queryFn: () => theirs.promise,
      queryKey: useIsProQuery.getKey(),
    });

    release();

    await expect(answer).resolves.toBe(false);
    theirs.resolve(false);
    await expect(theirRead).resolves.toBe(false);
    expect(client.getQueryData(useIsProQuery.getKey())).toBe(false);
  });

  it("writes nothing when the session ends as the older read is cancelled", async () => {
    const client = createTestQueryClient();
    fakeRevenueCat.setPro("trial");
    jest.spyOn(client, "cancelQueries").mockImplementation(async () => {
      signInAs("user_someone_else");
      await Promise.resolve();
    });

    await expect(readIsPro(client)).resolves.toBe(false);
    expect(client.getQueryData(useIsProQuery.getKey())).toBeUndefined();
  });
});
