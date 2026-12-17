/**
 * A promo code added later, and the offer on the Subscription card (FIT-1224,
 * ADR 0032), on the mounted-screen seam: the real Subscription screen with
 * the promo code sheet pushed over it through the router stub, and the real
 * Subscription card Profile shows, over the fake Public API's
 * `PUT /v1/creator-code`, the fake Clerk User (whose public metadata the app
 * reloads) and the fake RevenueCat customer (its attributes, offerings and
 * trial eligibility), RevenueCat's paywall stood in, in every App language.
 */
import { appLanguages } from "@fitme/core";
import { catalogs } from "@fitme/i18n";
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react-native";
import type { ReactNode } from "react";
import Purchases from "react-native-purchases";
import RevenueCatUI from "react-native-purchases-ui";

import PromoCodeSheet from "~/app/promo-code";
import SubscriptionScreen from "~/app/subscription";
import SubscriptionCard from "~/components/profile/subscription-card";
import { setDeviceLanguages } from "~/test-utils/device-locales";
import { sentAnalytics } from "~/test-utils/fake-analytics";
import { fakeClerk } from "~/test-utils/fake-clerk";
import { serveCreators } from "~/test-utils/fake-creator-codes";
import { fakePublicApi } from "~/test-utils/fake-public-api";
import { fakeRevenueCat } from "~/test-utils/fake-revenuecat";
import { InAppLanguage } from "~/test-utils/in-app-language";
import { createTestQueryClient, settle } from "~/test-utils/query-client";
import {
  PushedRoutes,
  pushedRoutes,
  resetStubRouter,
} from "~/test-utils/router-stub";

jest.mock("expo-router", () => {
  const stub = jest.requireActual<typeof import("~/test-utils/router-stub")>(
    "~/test-utils/router-stub"
  );

  return {
    router: stub.stubRouter,
    Stack: { Screen: stub.StackScreenStub },
    usePreventRemove: stub.usePreventRemoveStub,
    useRouter: () => stub.stubRouter,
  };
});

jest.mock("expo-router/react-navigation", () => ({ useHeaderHeight: () => 0 }));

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

/** The paywall, open until the test closes it (`paywall.close`). */
const paywall: { close: (() => void) | null } = { close: null };

jest.mock("react-native-purchases-ui", () => ({
  __esModule: true,
  default: {
    presentPaywall: jest.fn(
      () =>
        new Promise((resolve) => {
          paywall.close = () => resolve("CANCELLED");
        })
    ),
  },
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }),
}));

jest.mock("~/components/symbol-image", () => ({ SymbolImage: () => null }));

jest.mock("~/components/ui/button", () =>
  jest.requireActual("~/test-utils/button-stub")
);

const ROUTE = "PUT /v1/creator-code";

const COPY = {
  addPromoCode: "Add Promo Code",
  applied: "Mike's code applied",
  apply: "Apply",
  cancel: "Cancel",
  continue: "Continue",
  freeDescription: "Pro unlocks Arnold AI and AI-built plans.",
  freeMonth: "Your first month is free on the annual plan.",
  notFound: "We couldn't find that code. Check it and try again.",
  offer: "Mike's offer: first month free",
  restore: "Restore Purchases",
  sheetDescription:
    "If a creator gave you a code, enter it here. Once it's applied, it can't be changed.",
  sheetTitle: "Promo Code",
  unavailable:
    "We couldn't check your code. Check your connection and try again.",
};

const MIKE = { code: "TESTMIKE", name: "Mike" };

let client = createTestQueryClient();

/**
 * A User holding Mike's code, its RevenueCat attribute set as `auth-sync`
 * sets it whenever the User is identified.
 */
const holdMikesCode = async () => {
  fakeClerk.setUser({ creatorCode: MIKE });
  await Purchases.setAttributes({ creator_code: MIKE.code });
};

const mount = async (children: ReactNode) => {
  client = createTestQueryClient();
  await render(
    <QueryClientProvider client={client}>
      <InAppLanguage>{children}</InAppLanguage>
    </QueryClientProvider>
  );
  await settle(client);
};

/** The Subscription screen, with the promo code sheet mounted once pushed. */
const mountSubscription = () =>
  mount(
    <>
      <SubscriptionScreen />
      <PushedRoutes screens={{ "/promo-code": PromoCodeSheet }} />
    </>
  );

const openSheet = async () => {
  await fireEvent.press(screen.getByText(COPY.addPromoCode));
  await settle(client);
};

const apply = async (code: string) => {
  await fireEvent.changeText(screen.getByTestId("promo-code-input"), code);
  await fireEvent.press(screen.getByTestId("promo-code-apply"));
  await settle(client);
};

const isSheetOpen = () => screen.queryByTestId("promo-code-sheet") !== null;

describe("Add Promo Code on the Subscription screen", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    paywall.close = null;
    resetStubRouter();
    serveCreators({ ANNA: "Anna", TESTMIKE: "Mike" });
  });

  it("is offered to a User on Free with no code who has never paid, above Restore", async () => {
    await mountSubscription();

    expect(screen.getByText(COPY.addPromoCode)).toBeTruthy();
    expect(screen.getByText(COPY.restore)).toBeTruthy();
  });

  it("isn't offered to a User who has a code", async () => {
    await holdMikesCode();
    await mountSubscription();

    expect(screen.queryByText(COPY.addPromoCode)).toBeNull();
    expect(screen.getByText(COPY.restore)).toBeTruthy();
  });

  it("isn't offered to a User who has paid before", async () => {
    fakeRevenueCat.setLapsed();
    await mountSubscription();

    expect(screen.queryByText(COPY.addPromoCode)).toBeNull();
    expect(screen.getByText(COPY.restore)).toBeTruthy();
  });

  it("isn't offered on Fitme Pro", async () => {
    fakeRevenueCat.setPro("trial");
    await mountSubscription();

    expect(screen.queryByText(COPY.addPromoCode)).toBeNull();
  });

  it("opens the promo code form, and Cancel returns to the Subscription screen", async () => {
    await mountSubscription();

    await openSheet();

    expect(pushedRoutes().map(({ pathname }) => pathname)).toEqual([
      "/promo-code",
    ]);
    expect(screen.getByRole("header", { name: COPY.sheetTitle })).toBeTruthy();
    expect(screen.getByText(COPY.sheetDescription)).toBeTruthy();
    expect(
      screen.getByTestId("promo-code-input").props.accessibilityLabel
    ).toBe("Promo code");

    await fireEvent.press(screen.getByLabelText(COPY.cancel));

    expect(isSheetOpen()).toBe(false);
    expect(screen.getByText(COPY.addPromoCode)).toBeTruthy();
    expect(fakePublicApi.count(ROUTE)).toBe(0);
  });

  it("accepts a code, shows the paywall, then returns with the row gone and the offer on the card", async () => {
    await mountSubscription();
    await openSheet();

    await apply("testmike");

    expect(screen.getByText(COPY.applied)).toBeTruthy();
    expect(screen.getByText(COPY.freeMonth)).toBeTruthy();
    // Held: the claim can't be called back, so Cancel is gone.
    expect(screen.queryByLabelText(COPY.cancel)).toBeNull();
    expect(fakeRevenueCat.attributes).toEqual({ creator_code: "TESTMIKE" });

    await fireEvent.press(screen.getByText(COPY.continue));
    await settle(client);

    expect(RevenueCatUI.presentPaywall).toHaveBeenCalledTimes(1);
    expect(sentAnalytics.events()).toContainEqual({
      name: "Paywall Opened",
      properties: { source: "subscription_creator_code" },
    });
    // Back to the Subscription screen once the paywall has closed.
    expect(isSheetOpen()).toBe(true);

    paywall.close?.();
    await settle(client);

    expect(isSheetOpen()).toBe(false);
    expect(screen.queryByText(COPY.addPromoCode)).toBeNull();
    expect(screen.getByTestId("creator-offer")).toHaveTextContent(COPY.offer);
  });

  it("returns with no paywall when no trial is left", async () => {
    fakeRevenueCat.setTrialEligibility("ineligible");
    await mountSubscription();
    await openSheet();

    await apply("TESTMIKE");

    expect(screen.getByText(COPY.applied)).toBeTruthy();
    expect(screen.queryByText(COPY.freeMonth)).toBeNull();

    await fireEvent.press(screen.getByText(COPY.continue));
    await settle(client);

    expect(RevenueCatUI.presentPaywall).not.toHaveBeenCalled();
    expect(isSheetOpen()).toBe(false);
    expect(screen.queryByText(COPY.addPromoCode)).toBeNull();
    expect(screen.queryByTestId("creator-offer")).toBeNull();
  });

  it("refuses an unknown code on the field, keeping the text", async () => {
    await mountSubscription();
    await openSheet();

    await apply("MIKEE");

    const field = screen.getByTestId("promo-code-input");

    expect(screen.getByText(COPY.notFound)).toBeTruthy();
    expect(field.props.value).toBe("MIKEE");
    expect(field.props.accessibilityHint).toBe(COPY.notFound);
    expect(screen.getByLabelText(COPY.cancel)).toBeTruthy();
  });

  it("says a code that couldn't be checked can be tried again, without pointing at Skip", async () => {
    fakePublicApi.failNext(ROUTE, "network");
    await mountSubscription();
    await openSheet();

    await apply("TESTMIKE");

    expect(screen.getByText(COPY.unavailable)).toBeTruthy();

    await fireEvent.press(screen.getByTestId("promo-code-apply"));
    await settle(client);

    expect(screen.getByText(COPY.applied)).toBeTruthy();
  });

  it("holds the sheet while the code is checked", async () => {
    const resume = fakePublicApi.pause(ROUTE);
    await mountSubscription();
    await openSheet();

    await fireEvent.changeText(
      screen.getByTestId("promo-code-input"),
      "TESTMIKE"
    );
    await fireEvent.press(screen.getByTestId("promo-code-apply"));

    expect(screen.queryByLabelText(COPY.cancel)).toBeNull();

    resume();
    await settle(client);

    expect(screen.getByText(COPY.applied)).toBeTruthy();
  });
});

describe("the offer on the Subscription card", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetStubRouter();
  });

  it("names the Creator's offer for a User on Free with a code and a trial left", async () => {
    await holdMikesCode();
    await mount(<SubscriptionCard />);

    expect(screen.getByText(COPY.offer)).toBeTruthy();
    expect(screen.queryByText(COPY.freeDescription)).toBeNull();

    // The upgrade opens the paywall, as it always has.
    await fireEvent.press(screen.getByText("Upgrade to Pro"));

    expect(RevenueCatUI.presentPaywall).toHaveBeenCalledTimes(1);
    expect(sentAnalytics.events()).toContainEqual({
      name: "Paywall Opened",
      properties: { source: "profile" },
    });
  });

  it.each([
    [
      "no trial is left",
      () => fakeRevenueCat.setTrialEligibility("ineligible"),
    ],
    [
      "the store can't say",
      () => fakeRevenueCat.setTrialEligibility("unknown"),
    ],
    [
      "RevenueCat doesn't serve the Creator offering",
      () => fakeRevenueCat.stopServingCreatorOffering(),
    ],
    ["the offerings can't be read", () => fakeRevenueCat.failOfferings()],
  ])("is the Free card as before when %s", async (_, arrange) => {
    await holdMikesCode();
    arrange();
    await mount(<SubscriptionCard />);

    expect(screen.getByText(COPY.freeDescription)).toBeTruthy();
    expect(screen.queryByText(COPY.offer)).toBeNull();
  });

  it("is the Free card as before without a code, asking RevenueCat nothing", async () => {
    await mount(<SubscriptionCard />);

    expect(screen.getByText(COPY.freeDescription)).toBeTruthy();
    expect(screen.queryByTestId("creator-offer")).toBeNull();
    expect(fakeRevenueCat.calls).not.toContain(
      "checkTrialOrIntroductoryPriceEligibility"
    );
  });

  it("is never on Fitme Pro", async () => {
    await holdMikesCode();
    fakeRevenueCat.setPro("renewing");
    await mount(<SubscriptionCard />);

    expect(screen.queryByText(COPY.offer)).toBeNull();
    expect(screen.getByText("Fitme Pro")).toBeTruthy();
  });
});

describe.each(appLanguages)("in %s", (language) => {
  const copy = catalogs[language].promoCode;
  const name = (text: string) => text.replace("{{name}}", "Mike");

  beforeEach(() => {
    jest.clearAllMocks();
    paywall.close = null;
    resetStubRouter();
    serveCreators({ TESTMIKE: "Mike" });
    setDeviceLanguages([language]);
  });

  it("offers, asks for and accepts a code in the App language", async () => {
    await mountSubscription();

    await fireEvent.press(screen.getByText(copy.addPromoCode));
    await settle(client);

    expect(screen.getByRole("header", { name: copy.sheet.title })).toBeTruthy();
    expect(screen.getByText(copy.sheet.description)).toBeTruthy();
    expect(screen.getByText(copy.apply)).toBeTruthy();
    expect(
      screen.getByTestId("promo-code-input").props.accessibilityLabel
    ).toBe(copy.label);

    await apply("MIKEE");

    expect(screen.getByText(copy.errors.notFound)).toBeTruthy();

    await apply("TESTMIKE");

    expect(screen.getByText(name(copy.applied))).toBeTruthy();
    expect(screen.getByText(copy.freeMonth)).toBeTruthy();
    expect(screen.getByText(copy.continue)).toBeTruthy();
  });

  it("names the offer on the card in the App language", async () => {
    await holdMikesCode();
    await mount(<SubscriptionCard />);

    expect(screen.getByText(name(copy.offer))).toBeTruthy();
  });
});
