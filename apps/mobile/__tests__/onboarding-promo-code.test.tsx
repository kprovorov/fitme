/**
 * Onboarding's promo code step (FIT-1222, ADR 0032) on the mounted-screen
 * seam: the real screen, its mutation and the Public API client over the
 * fake Public API's `PUT /v1/creator-code`, the fake Clerk User (whose
 * public metadata the app reloads), the fake RevenueCat customer (its
 * attributes, offerings and trial eligibility) and RevenueCat's paywall
 * stood in, in every App language.
 */
import { appLanguages } from "@fitme/core";
import { catalogs } from "@fitme/i18n";
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import * as Sentry from "@sentry/react-native";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { router } from "expo-router";
import { AccessibilityInfo } from "react-native";
import RevenueCatUI from "react-native-purchases-ui";

import PromoCodeScreen from "~/app/onboarding/promo-code";
import { setDeviceLanguages } from "~/test-utils/device-locales";
import { sentAnalytics } from "~/test-utils/fake-analytics";
import { fakeClerk } from "~/test-utils/fake-clerk";
import {
  fakeCreatorCodes,
  serveCreators,
} from "~/test-utils/fake-creator-codes";
import { FAKE_USER_ID, fakePublicApi } from "~/test-utils/fake-public-api";
import { fakeRevenueCat } from "~/test-utils/fake-revenuecat";
import { InAppLanguage } from "~/test-utils/in-app-language";
import { createTestQueryClient, settle } from "~/test-utils/query-client";

jest.mock("expo-router", () => ({
  router: { dismissTo: jest.fn(), push: jest.fn() },
  Stack: { Screen: () => null },
  usePreventRemove: (prevent: boolean) => {
    mockPreventsRemove.current = prevent;

    return () => {
      mockPreventsRemove.current = false;
    };
  },
}));

/** Whether the step holds the User there, as its last render asked. */
const mockPreventsRemove = { current: false };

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

/**
 * The paywall, which records what RevenueCat had been asked by the time it
 * was, and stays open until the test closes it (`closePaywall`).
 */
const paywall: {
  close: (() => void) | null;
  sawCalls: (readonly string[])[];
} = { close: null, sawCalls: [] };

jest.mock("react-native-purchases-ui", () => ({
  __esModule: true,
  default: {
    presentPaywall: jest.fn(() => {
      const { fakeRevenueCat: revenueCat } = jest.requireActual<
        typeof import("~/test-utils/fake-revenuecat")
      >("~/test-utils/fake-revenuecat");

      paywall.sawCalls.push([...revenueCat.calls]);

      return new Promise((resolve) => {
        paywall.close = () => resolve("CANCELLED");
      });
    }),
  },
}));

jest.mock("react-native-keyboard-controller", () => {
  const { ScrollView, View } =
    jest.requireActual<typeof import("react-native")>("react-native");

  return { KeyboardAwareScrollView: ScrollView, KeyboardStickyView: View };
});

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }),
}));

jest.mock("~/components/symbol-image", () => ({ SymbolImage: () => null }));

jest.mock("~/components/ui/button", () =>
  jest.requireActual("~/test-utils/button-stub")
);

const ROUTE = "PUT /v1/creator-code";

const COPY = {
  alreadyHasCodeFrom:
    "You already have Anna's promo code, and it can't be changed.",
  applied: "Mike's code applied",
  appliedCode: "Promo code TESTMIKE, applied",
  apply: "Apply",
  checking: "Checking your code",
  continue: "Continue",
  freeMonth: "Your first month is free on the annual plan.",
  notFound: "We couldn't find that code. Check it and try again.",
  skip: "Skip",
  title: "Do you have a promo code?",
  unavailable:
    "We couldn't check your code. Try again, or skip and add it later in Subscription.",
};

let client = createTestQueryClient();

const mount = async () => {
  client = createTestQueryClient();
  await render(
    <QueryClientProvider client={client}>
      <InAppLanguage>
        <PromoCodeScreen />
      </InAppLanguage>
    </QueryClientProvider>
  );
  await settle(client);
};

const field = () => screen.getByTestId("promo-code-input");

const apply = async (code: string) => {
  await fireEvent.changeText(field(), code);
  await fireEvent.press(screen.getByTestId("promo-code-apply"));
  await settle(client);
};

const isDisabled = (testID: string) =>
  screen.getByTestId(testID).props.accessibilityState?.disabled === true;

const creatorCodeEvents = () =>
  sentAnalytics.events().filter(({ name }) => name.startsWith("Creator Code"));

describe("onboarding's promo code step", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    paywall.close = null;
    paywall.sawCalls = [];
    mockPreventsRemove.current = false;
    serveCreators({ ANNA: "Anna", TESTMIKE: "Mike" });
  });

  it("asks for a promo code, Apply off until something is typed", async () => {
    await mount();

    expect(screen.getByText(COPY.title)).toBeTruthy();
    expect(field().props.accessibilityLabel).toBe("Promo code");
    expect(isDisabled("promo-code-apply")).toBe(true);
    expect(isDisabled("promo-code-skip")).toBe(false);

    await fireEvent.changeText(field(), "MIKE");

    expect(isDisabled("promo-code-apply")).toBe(false);
  });

  it("goes straight on to Create Plan on Skip, asking nothing", async () => {
    await mount();

    await fireEvent.press(screen.getByText(COPY.skip));

    expect(router.dismissTo).toHaveBeenCalledWith("/plans/create");
    expect(fakePublicApi.count(ROUTE)).toBe(0);
    expect(RevenueCatUI.presentPaywall).not.toHaveBeenCalled();
  });

  describe("a code accepted", () => {
    it("says whose code it is with the free month, then the paywall, then Create Plan", async () => {
      await mount();

      await apply(" testmike ");

      // The code went trimmed, in whatever case it was typed: the API keeps
      // it in capitals.
      expect(fakePublicApi.requests.at(-1)).toMatchObject({
        body: { code: "testmike" },
        route: ROUTE,
      });
      // The Clerk User was reloaded, so the app reads the code from it.
      expect(fakeClerk.calls).toContainEqual({ method: "reload" });
      expect(screen.getByText(COPY.applied)).toBeTruthy();
      expect(screen.getByText(COPY.freeMonth)).toBeTruthy();
      expect(screen.getByLabelText(COPY.appliedCode)).toBeTruthy();
      expect(screen.queryByTestId("promo-code-input")).toBeNull();
      expect(screen.queryByText(COPY.skip)).toBeNull();
      expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith(
        `${COPY.applied}. ${COPY.freeMonth}`
      );
      expect(creatorCodeEvents()).toEqual([
        { name: "Creator Code Accepted", properties: { code: "TESTMIKE" } },
      ]);

      await fireEvent.press(screen.getByText(COPY.continue));
      await settle(client);

      expect(RevenueCatUI.presentPaywall).toHaveBeenCalledTimes(1);
      expect(sentAnalytics.events()).toContainEqual({
        name: "Paywall Opened",
        properties: { source: "onboarding_creator_code" },
      });
      // Create Plan once the paywall has closed, not under it.
      expect(router.dismissTo).not.toHaveBeenCalled();

      paywall.close?.();
      await settle(client);

      expect(router.dismissTo).toHaveBeenCalledWith("/plans/create");
    });

    it("sets the attribute and refreshes the offerings before the paywall is asked for", async () => {
      await mount();

      await apply("TESTMIKE");
      await fireEvent.press(screen.getByText(COPY.continue));
      await settle(client);

      expect(fakeRevenueCat.attributes).toEqual({ creator_code: "TESTMIKE" });

      const [saw] = paywall.sawCalls;
      expect(saw).toBeDefined();
      const attributeSet = saw?.indexOf("setAttributes") ?? -1;

      const refreshed =
        saw?.indexOf("syncAttributesAndOfferingsIfNeeded") ?? -1;

      expect(attributeSet).toBeGreaterThanOrEqual(0);
      expect(refreshed).toBeGreaterThan(attributeSet);
    });

    it("says only whose code it is, with no paywall, when no trial is left", async () => {
      fakeRevenueCat.setTrialEligibility("ineligible");
      await mount();

      await apply("TESTMIKE");

      expect(screen.getByText(COPY.applied)).toBeTruthy();
      expect(screen.queryByText(COPY.freeMonth)).toBeNull();

      await fireEvent.press(screen.getByText(COPY.continue));
      await settle(client);

      expect(RevenueCatUI.presentPaywall).not.toHaveBeenCalled();
      expect(router.dismissTo).toHaveBeenCalledWith("/plans/create");
    });

    it("promises no month when the store can't say whether a trial is left", async () => {
      fakeRevenueCat.setTrialEligibility("unknown");
      await mount();

      await apply("TESTMIKE");
      await fireEvent.press(screen.getByText(COPY.continue));
      await settle(client);

      expect(screen.queryByText(COPY.freeMonth)).toBeNull();
      expect(RevenueCatUI.presentPaywall).not.toHaveBeenCalled();
      expect(router.dismissTo).toHaveBeenCalledWith("/plans/create");
    });

    it("shows no paywall to a User who already has Fitme Pro", async () => {
      fakeRevenueCat.setPro("trial");
      await mount();

      await apply("TESTMIKE");

      expect(screen.getByText(COPY.applied)).toBeTruthy();
      expect(screen.queryByText(COPY.freeMonth)).toBeNull();

      await fireEvent.press(screen.getByText(COPY.continue));
      await settle(client);

      expect(RevenueCatUI.presentPaywall).not.toHaveBeenCalled();
      expect(router.dismissTo).toHaveBeenCalledWith("/plans/create");
    });

    it("shows no paywall with a shorter trial when RevenueCat doesn't serve the Creator offering", async () => {
      fakeRevenueCat.stopServingCreatorOffering();
      await mount();

      await apply("TESTMIKE");

      expect(screen.queryByText(COPY.freeMonth)).toBeNull();

      await fireEvent.press(screen.getByText(COPY.continue));
      await settle(client);

      expect(RevenueCatUI.presentPaywall).not.toHaveBeenCalled();
      expect(router.dismissTo).toHaveBeenCalledWith("/plans/create");
    });

    it("keeps the code and goes on without a paywall when RevenueCat can't be reached", async () => {
      fakeRevenueCat.failOfferings();
      await mount();

      await apply("TESTMIKE");

      expect(screen.getByText(COPY.applied)).toBeTruthy();
      expect(screen.queryByText(COPY.freeMonth)).toBeNull();
      expect(Sentry.captureException).toHaveBeenCalled();

      await fireEvent.press(screen.getByText(COPY.continue));
      await settle(client);

      expect(RevenueCatUI.presentPaywall).not.toHaveBeenCalled();
      expect(router.dismissTo).toHaveBeenCalledWith("/plans/create");
    });
  });

  describe("a code refused", () => {
    it("says a code no Creator has doesn't exist, keeping the text", async () => {
      await mount();

      await apply("MIKEE");

      expect(screen.getByText(COPY.notFound)).toBeTruthy();
      expect(field().props.value).toBe("MIKEE");
      // VoiceOver reads it on the field, and hears it as it lands.
      expect(field().props.accessibilityHint).toBe(COPY.notFound);
      expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith(
        COPY.notFound
      );
      expect(creatorCodeEvents()).toEqual([
        {
          name: "Creator Code Refused",
          properties: { reason: "unknown_code" },
        },
      ]);
      // The refused text never goes anywhere.
      expect(JSON.stringify(sentAnalytics.events())).not.toContain("MIKEE");
      expect(fakeCreatorCodes.heldBy(FAKE_USER_ID)).toBeNull();

      // Typing again clears it, and the next code is taken.
      await fireEvent.changeText(field(), "TESTMIKE");

      expect(screen.queryByText(COPY.notFound)).toBeNull();

      await fireEvent.press(screen.getByTestId("promo-code-apply"));
      await settle(client);

      expect(screen.getByText(COPY.applied)).toBeTruthy();
    });

    it("says whose code the User already has, Apply off and Skip still there", async () => {
      // Held on the server, not yet read by this device.
      fakeCreatorCodes.hold(FAKE_USER_ID, { code: "ANNA", name: "Anna" });
      await mount();

      await apply("TESTMIKE");

      expect(screen.getByText(COPY.alreadyHasCodeFrom)).toBeTruthy();
      expect(field().props.value).toBe("TESTMIKE");
      expect(isDisabled("promo-code-apply")).toBe(true);
      expect(creatorCodeEvents()).toEqual([
        {
          name: "Creator Code Refused",
          properties: { reason: "already_has_code" },
        },
      ]);

      await fireEvent.press(screen.getByText(COPY.skip));

      expect(router.dismissTo).toHaveBeenCalledWith("/plans/create");
    });

    it("lets a lost connection be tried again", async () => {
      fakePublicApi.failNext(ROUTE, "network");
      await mount();

      await apply("TESTMIKE");

      expect(screen.getByText(COPY.unavailable)).toBeTruthy();
      expect(field().props.value).toBe("TESTMIKE");
      expect(isDisabled("promo-code-skip")).toBe(false);
      expect(creatorCodeEvents()).toEqual([
        {
          name: "Creator Code Refused",
          properties: { reason: "unavailable" },
        },
      ]);
      expect(Sentry.captureException).not.toHaveBeenCalled();

      await fireEvent.press(screen.getByTestId("promo-code-apply"));
      await settle(client);

      expect(screen.getByText(COPY.applied)).toBeTruthy();
    });

    it("says a code that couldn't be checked can be tried again or skipped", async () => {
      fakePublicApi.failNext(ROUTE, {
        code: "creator_codes_unavailable",
        status: 503,
      });
      await mount();

      await apply("TESTMIKE");

      expect(screen.getByText(COPY.unavailable)).toBeTruthy();
      expect(Sentry.captureException).not.toHaveBeenCalled();
    });

    it("says how long to wait after too many tries", async () => {
      fakePublicApi.failNext(ROUTE, { retryAfterSeconds: 42, status: 429 });
      await mount();

      await apply("TESTMIKE");

      expect(
        screen.getByText("Too many requests: please try again in 42 s.")
      ).toBeTruthy();
      expect(creatorCodeEvents()).toEqual([
        {
          name: "Creator Code Refused",
          properties: { reason: "rate_limited" },
        },
      ]);
    });

    it("keeps Apply off until the wait has passed", async () => {
      fakePublicApi.failNext(ROUTE, { retryAfterSeconds: 1, status: 429 });
      await mount();

      await apply("TESTMIKE");
      await fireEvent.changeText(field(), "TESTMIKE ");

      expect(isDisabled("promo-code-apply")).toBe(true);
      expect(isDisabled("promo-code-skip")).toBe(false);

      await act(async () => {
        await new Promise((resolve) => {
          setTimeout(resolve, 1100);
        });
      });

      expect(isDisabled("promo-code-apply")).toBe(false);
    });
  });

  it("reads Apply as checking while the code is checked", async () => {
    const resume = fakePublicApi.pause(ROUTE);
    await mount();

    await fireEvent.changeText(field(), "TESTMIKE");
    await fireEvent.press(screen.getByTestId("promo-code-apply"));

    expect(screen.getByLabelText(COPY.checking)).toBeTruthy();
    expect(isDisabled("promo-code-skip")).toBe(true);
    // The claim can't be called back: the User stays until it's answered.
    expect(mockPreventsRemove.current).toBe(true);

    resume();
    await settle(client);

    expect(screen.getByText(COPY.applied)).toBeTruthy();
    // The accepted code's offer is shown here or nowhere.
    expect(mockPreventsRemove.current).toBe(true);
  });

  it("lets the User go back while nothing is being checked", async () => {
    await mount();

    expect(mockPreventsRemove.current).toBe(false);

    await apply("MIKEE");

    expect(mockPreventsRemove.current).toBe(false);
  });

  it("opens one paywall however fast Continue is pressed", async () => {
    await mount();

    await apply("TESTMIKE");
    await fireEvent.press(screen.getByText(COPY.continue));
    await fireEvent.press(screen.getByText(COPY.continue));
    await settle(client);

    expect(RevenueCatUI.presentPaywall).toHaveBeenCalledTimes(1);

    paywall.close?.();
    await settle(client);

    expect(mockPreventsRemove.current).toBe(false);
    expect(router.dismissTo).toHaveBeenCalledTimes(1);
  });

  describe.each(appLanguages)("in %s", (language) => {
    const copy = catalogs[language].promoCode;

    beforeEach(() => {
      setDeviceLanguages([language]);
    });

    it("asks, refuses and accepts in the App language", async () => {
      await mount();

      expect(screen.getByText(copy.title)).toBeTruthy();
      expect(screen.getByText(copy.description)).toBeTruthy();
      expect(screen.getByText(copy.skip)).toBeTruthy();
      expect(screen.getByText(copy.apply)).toBeTruthy();
      expect(field().props.accessibilityLabel).toBe(copy.label);

      await apply("MIKEE");

      expect(screen.getByText(copy.errors.notFound)).toBeTruthy();

      await fireEvent.changeText(field(), "TESTMIKE");
      await fireEvent.press(screen.getByTestId("promo-code-apply"));
      await settle(client);

      expect(
        screen.getByText(copy.applied.replace("{{name}}", "Mike"))
      ).toBeTruthy();
      expect(screen.getByText(copy.freeMonth)).toBeTruthy();
      expect(screen.getByText(copy.continue)).toBeTruthy();
    });
  });
});
