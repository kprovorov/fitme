/**
 * Onboarding's promo code sheet (FIT-1333, ADR 0032), behind the new
 * onboarding's flag, on the real expo-router over the fake Public API, Clerk
 * User and RevenueCat customer: who Get my plan asks for a code, the App
 * Store slow, failing or unable to say included, each refusal on the field,
 * an accepted code with and without the free month, and the ways out of the
 * sheet. In English and Ukrainian.
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { QueryClientProvider } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import { act, fireEvent, screen } from "@testing-library/react-native";
import { router, Slot, Stack, useNavigationContainerRef } from "expo-router";
import { useEffect } from "react";
import { AccessibilityInfo, Text } from "react-native";

import AuthLayout from "~/app/auth/_layout";
import ProfileSavedSheet from "~/app/profile-saved";
import StartLayout from "~/app/start/_layout";
import WelcomeScreen from "~/app/start/index";
import SignedInScreen from "~/app/start/signed-in";
import SummaryAgeScreen from "~/app/start/summary/age";
import SummaryScreen from "~/app/start/summary/index";
import OnboardingPromoCodeSheet from "~/app/start/summary/promo-code";
import AuthSync from "~/components/auth-sync";
import Authenticated from "~/components/authenticated";
import { overrideNewOnboarding } from "~/lib/new-onboarding";
import { setDeviceLanguages } from "~/test-utils/device-locales";
import { fakeClerk } from "~/test-utils/fake-clerk";
import {
  fakeCreatorCodes,
  serveCreators,
} from "~/test-utils/fake-creator-codes";
import { FAKE_USER_ID } from "~/test-utils/fake-identity";
import { backend, fakePublicApi } from "~/test-utils/fake-public-api";
import { fakeRevenueCat } from "~/test-utils/fake-revenuecat";
import { InAppLanguage } from "~/test-utils/in-app-language";
import {
  createTestQueryClient,
  settle,
  until,
} from "~/test-utils/query-client";
import { renderRouter } from "~/test-utils/render-router";
import { signInAs } from "~/test-utils/signed-in-user";

// Jest's window answers a text scale of 2, an accessibility size.
jest.mock("~/hooks/stacked-layout", () => ({
  useStackedLayout: () => false,
}));

// The real router; only a screen's native header is drawn, as plain views.
jest.mock("expo-router", () => {
  const actual =
    jest.requireActual<typeof import("expo-router")>("expo-router");

  const { stackWithStubHeaders } = jest.requireActual<
    typeof import("~/test-utils/router-stub")
  >("~/test-utils/router-stub");

  return { ...actual, Stack: stackWithStubHeaders(actual.Stack) };
});

// There is no app manifest under Jest to read the scheme from.
jest.mock("expo-linking", () => ({
  ...jest.requireActual<typeof import("expo-linking")>("expo-linking"),
  createURL: (path: string) => `fitme://${path}`,
}));

jest.mock("expo-web-browser", () => ({
  openBrowserAsync: jest.fn(),
  WebBrowserPresentationStyle: { AUTOMATIC: "automatic" },
}));

jest.mock("@clerk/expo", () => ({
  ...jest.requireActual<typeof import("~/test-utils/fake-clerk")>(
    "~/test-utils/fake-clerk"
  ).clerkModule,
  ...jest.requireActual<typeof import("~/test-utils/fake-sign-up")>(
    "~/test-utils/fake-sign-up"
  ).signUpHooks,
}));

jest.mock(
  "@clerk/expo/legacy",
  () =>
    jest.requireActual<typeof import("~/test-utils/fake-sign-up")>(
      "~/test-utils/fake-sign-up"
    ).legacyModule
);

jest.mock(
  "@clerk/expo/apple",
  () =>
    jest.requireActual<typeof import("~/test-utils/fake-sign-up")>(
      "~/test-utils/fake-sign-up"
    ).appleModule
);

jest.mock(
  "@clerk/expo/google",
  () =>
    jest.requireActual<typeof import("~/test-utils/fake-sign-up")>(
      "~/test-utils/fake-sign-up"
    ).googleModule
);

// Apple's native button, as a plain button with its spoken label.
jest.mock("expo-apple-authentication", () => {
  const { Pressable, Text: NativeText } =
    jest.requireActual<typeof import("react-native")>("react-native");

  const { createElement } = jest.requireActual<typeof import("react")>("react");

  return {
    AppleAuthenticationButton: ({
      accessibilityLabel,
      onPress,
      testID,
    }: {
      accessibilityLabel: string;
      onPress: () => void;
      testID: string;
    }) =>
      createElement(
        Pressable,
        { accessibilityLabel, accessibilityRole: "button", onPress, testID },
        createElement(NativeText, null, accessibilityLabel)
      ),
    AppleAuthenticationButtonStyle: { WHITE: 2 },
    AppleAuthenticationButtonType: { CONTINUE: 2 },
  };
});

jest.mock("react-native-keyboard-controller", () =>
  jest.requireActual("react-native-keyboard-controller/jest")
);

jest.mock("~/components/ui/button", () =>
  jest.requireActual("~/test-utils/button-stub")
);

jest.mock("~/components/ui/dropdown-menu", () =>
  jest.requireActual("~/test-utils/dropdown-menu-stub")
);

jest.mock("~/components/ui/picker", () =>
  jest.requireActual("~/test-utils/picker-stub")
);

jest.mock(
  "react-native-purchases",
  () =>
    jest.requireActual<typeof import("~/test-utils/fake-revenuecat")>(
      "~/test-utils/fake-revenuecat"
    ).purchasesModule
);

jest.mock(
  "react-native-purchases-ui",
  () =>
    jest.requireActual<typeof import("~/test-utils/fake-revenuecat")>(
      "~/test-utils/fake-revenuecat"
    ).purchasesUiModule
);

const HOME = "(tabs)/index";
const PROFILE_SAVED = "profile-saved";
const SUMMARY = "start/summary/index";
const SHEET = "start/summary/promo-code";
const APPLY_CODE = "PUT /v1/creator-code";
const PATCH = "PATCH /v1/profile";

const MIKE = { code: "TESTMIKE", name: "Mike" };

const PROFILE = {
  age: 31,
  experience_level: "intermediate",
  frequency: 4,
  gender: "male",
  goal: "muscle-gain",
  height: 178,
  measurement_system: "metric",
  place: "gym",
  weight: 82.5,
  workout_duration: 60,
} as const;

let queryClient: QueryClient;
let navigation: ReturnType<typeof useNavigationContainerRef>;

const TabsStub = () => (
  <Authenticated>
    <Slot />
  </Authenticated>
);

const HomeStub = () => <Text>Workout tab</Text>;

const Layout = () => {
  const container = useNavigationContainerRef();

  useEffect(() => {
    navigation = container;
  }, [container]);

  return (
    <QueryClientProvider client={queryClient}>
      <AuthSync />
      <InAppLanguage>
        <Stack screenOptions={{ headerShown: false }} />
      </InAppLanguage>
    </QueryClientProvider>
  );
};

/** Opens the app at `path`, the summary unless given. */
const launch = async (path = "/start/summary") => {
  queryClient = createTestQueryClient();
  await renderRouter(
    {
      "(tabs)/_layout": TabsStub,
      "(tabs)/index": HomeStub,
      _layout: Layout,
      "auth/_layout": AuthLayout,
      "profile-saved": ProfileSavedSheet,
      "start/_layout": StartLayout,
      "start/index": WelcomeScreen,
      "start/signed-in": SignedInScreen,
      "start/summary/age": SummaryAgeScreen,
      "start/summary/index": SummaryScreen,
      "start/summary/promo-code": OnboardingPromoCodeSheet,
    },
    path
  );
  await settle(queryClient);
};

interface State {
  readonly routes: readonly { readonly name: string; readonly state?: State }[];
}

const screensIn = (state: State, parent = ""): string[] =>
  state.routes.flatMap(({ name, state: nested }) => {
    const route = `${parent}/${name}`;

    return nested ? screensIn(nested, route) : [route];
  });

/** Every screen open in the app, bottom to top. */
const openScreens = () =>
  // SAFETY: a nested state is only partial before its navigator has mounted, and it still has its `routes` then.
  screensIn(navigation.getRootState() as State).map((route) =>
    route.replace("/__root/", "")
  );

/** Runs something outside the screen, whose requests may be held. */
const run = async (change: () => unknown) => {
  await act(async () => {
    await change();
  });
};

const press = async (testID: string) => {
  await fireEvent.press(screen.getByTestId(testID));
  await settle(queryClient);
};

const getMyPlan = () => press("get-my-plan-button");

beforeEach(() => {
  backend.reset();
  overrideNewOnboarding(true);
  fakeClerk.setUser({ id: FAKE_USER_ID });
  signInAs(FAKE_USER_ID);
  backend.seedProfile(FAKE_USER_ID, PROFILE);
  jest.spyOn(AccessibilityInfo, "announceForAccessibility");
  serveCreators({ ANNA: "Anna", TESTMIKE: "Mike" });
});

const without = () => press("promo-code-without");

const typeCode = async (code: string) => {
  await fireEvent.changeText(screen.getByTestId("promo-code-input"), code);
};

const apply = async (code: string) => {
  await typeCode(code);
  await press("promo-code-apply");
};

/** The summary with the sheet open over it. */
const openSheet = async (path?: string) => {
  await launch(path);
  await getMyPlan();
  expect(openScreens().at(-1)).toBe(SHEET);
};

const swipeDown = async () => {
  await run(() => router.back());
  await settle(queryClient);
};

const stateOf = (testID: string) =>
  screen.getByTestId(testID).props.accessibilityState;

const announced = () =>
  jest
    .mocked(AccessibilityInfo.announceForAccessibility)
    .mock.calls.map(([text]) => text);

describe("who Get my plan asks for a promo code", () => {
  it("asks a new User, over the summary", async () => {
    await launch();
    await getMyPlan();

    expect(openScreens()).toEqual([SUMMARY, SHEET]);
  });

  it.each([
    {
      name: "the App Store can't say whether the trial is used",
      set: () => fakeRevenueCat.setTrialEligibility("unknown"),
    },
    {
      name: "the App Store can't be asked",
      set: () => fakeRevenueCat.failOfferings(),
    },
    {
      name: "their purchases can't be read",
      set: () => fakeRevenueCat.failReads(),
    },
  ])("asks when $name", async ({ set }) => {
    set();
    await launch();
    await getMyPlan();

    expect(openScreens()).toEqual([SUMMARY, SHEET]);
  });

  it.each([
    {
      name: "has a promo code already",
      set: () => fakeClerk.setUser({ creatorCode: MIKE, id: FAKE_USER_ID }),
    },
    { name: "has paid before", set: () => fakeRevenueCat.setLapsed() },
    {
      name: "has used the free trial",
      set: () => fakeRevenueCat.setTrialEligibility("ineligible"),
    },
  ])("goes on without asking a User who $name", async ({ set }) => {
    set();
    await launch();
    await getMyPlan();

    expect(openScreens()).toEqual([HOME, PROFILE_SAVED]);
  });

  it("shows it's working while the App Store is asked", async () => {
    const answer = fakeRevenueCat.holdTrialChecks();
    await launch();
    await getMyPlan();

    expect(openScreens()).toEqual([SUMMARY]);
    expect(stateOf("get-my-plan-button")).toMatchObject({ busy: true });

    await run(answer);
    await settle(queryClient);

    expect(openScreens()).toEqual([SUMMARY, SHEET]);
  });

  it("is taken back by opening a wheel while the App Store is asked", async () => {
    const answer = fakeRevenueCat.holdTrialChecks();
    await launch();
    await getMyPlan();
    await press("summary-age");
    await run(answer);
    await settle(queryClient);

    expect(openScreens()).toEqual([SUMMARY, "start/summary/age"]);
  });

  it("waits for a change made while the App Store is asked", async () => {
    const answer = fakeRevenueCat.holdTrialChecks();
    await launch();
    await getMyPlan();
    const save = fakePublicApi.pause(PATCH);
    await fireEvent.press(screen.getByTestId("training-goal-menu"));
    await fireEvent.press(
      screen.getByRole("menuitem", { name: "Lose Weight" })
    );
    await run(answer);
    await until(() => fakePublicApi.count(PATCH) === 1);

    expect(openScreens()).toEqual([SUMMARY]);

    await run(save);
    await settle(queryClient);

    expect(backend.profile(FAKE_USER_ID)).toMatchObject({ goal: "fat-loss" });
    expect(openScreens()).toEqual([SUMMARY, SHEET]);
  });
});

const LANGUAGES = [
  {
    alreadyHasCode:
      "You already have Anna's promo code, and it can't be changed.",
    applied: "Mike's code applied",
    apply: "Apply",
    checking: "Checking your code",
    continue: "Continue",
    description: "Enter it now to get the offer.",
    device: "en-US",
    field: "Promo code",
    freeMonth: "Your first month is free on the annual plan.",
    name: "English",
    notFound: "We couldn't find that code. Check it and try again.",
    rateLimited: "Too many requests: please try again in 30 s.",
    title: "Got a promo code?",
    unavailable:
      "We couldn't check your code. Check your connection and try again.",
    without: "Continue without a code",
  },
  {
    alreadyHasCode: "У вас уже є промокод (Anna), і його не можна змінити.",
    applied: "Mike: промокод застосовано",
    apply: "Застосувати",
    checking: "Перевіряємо код",
    continue: "Продовжити",
    description: "Введіть його зараз, щоб отримати пропозицію.",
    device: "uk-UA",
    field: "Промокод",
    freeMonth: "Перший місяць річного плану безкоштовний.",
    name: "Ukrainian",
    notFound: "Такого коду немає. Перевірте його і спробуйте ще раз.",
    rateLimited: "Забагато запитів: спробуйте ще раз через 30 с.",
    title: "Маєте промокод?",
    unavailable:
      "Не вдалося перевірити код. Перевірте з’єднання і спробуйте ще раз.",
    without: "Продовжити без коду",
  },
] as const;

describe.each(LANGUAGES)("the promo code sheet in $name", (language) => {
  beforeEach(() => {
    setDeviceLanguages([language.device]);
  });

  it("asks for a code, with Apply off until there's text", async () => {
    await openSheet();

    expect(screen.getByRole("heading", { name: language.title })).toBeTruthy();
    expect(screen.getByText(language.description)).toBeTruthy();
    expect(
      screen.getByTestId("promo-code-input").props.accessibilityLabel
    ).toBe(language.field);
    expect(screen.getByText(language.apply)).toBeTruthy();
    expect(screen.getByText(language.without)).toBeTruthy();
    expect(screen.getByTestId("promo-code-without").props.variant).toBe(
      "secondary"
    );
    expect(stateOf("promo-code-apply")).toMatchObject({ disabled: true });

    await typeCode("  ");
    expect(stateOf("promo-code-apply")).toMatchObject({ disabled: true });

    await typeCode("MIKE");
    expect(stateOf("promo-code-apply")).toMatchObject({ disabled: false });
  });

  it.each([
    {
      code: "NOBODY",
      refusal: "notFound",
      set: () => {
        // No Creator has it.
      },
    },
    {
      code: "TESTMIKE",
      refusal: "alreadyHasCode",
      set: () =>
        fakeCreatorCodes.hold(FAKE_USER_ID, { code: "ANNA", name: "Anna" }),
    },
    {
      code: "TESTMIKE",
      refusal: "unavailable",
      set: () => fakePublicApi.failNext(APPLY_CODE, "network"),
    },
    {
      code: "TESTMIKE",
      refusal: "rateLimited",
      set: () => fakePublicApi.failNext(APPLY_CODE, { status: 429 }),
    },
  ] as const)(
    "says $refusal under the field, the text kept, and reads it out",
    async ({ code, refusal, set }) => {
      await openSheet();
      set();
      await apply(code);

      expect(screen.getByText(language[refusal])).toBeTruthy();
      expect(announced()).toContain(language[refusal]);
      expect(screen.getByTestId("promo-code-input").props.value).toBe(code);
      // A wait, or a code nothing can replace, keeps Apply off.
      expect(stateOf("promo-code-apply")).toMatchObject({
        disabled: refusal === "rateLimited" || refusal === "alreadyHasCode",
      });

      await without();
      expect(openScreens()).toEqual([HOME, PROFILE_SAVED]);
    }
  );

  it("shows the free month and whose code it is, then goes on", async () => {
    await openSheet();
    await apply("testmike");

    expect(
      screen.getByRole("heading", { name: language.freeMonth })
    ).toBeTruthy();
    expect(screen.getByText(language.applied)).toBeTruthy();
    expect(announced()).toContain(`${language.applied}. ${language.freeMonth}`);
    expect(screen.queryByTestId("promo-code-without")).toBeNull();

    await fireEvent.press(screen.getByText(language.continue));
    await settle(queryClient);

    expect(openScreens()).toEqual([HOME, PROFILE_SAVED]);
  });

  it("says only whose code was applied when the free month isn't sure", async () => {
    fakeRevenueCat.setTrialEligibility("unknown");
    await openSheet();
    await apply("TESTMIKE");

    expect(
      screen.getByRole("heading", { name: language.applied })
    ).toBeTruthy();
    expect(screen.queryByText(language.freeMonth)).toBeNull();
    expect(announced()).toContain(language.applied);

    await press("promo-code-continue");

    expect(openScreens()).toEqual([HOME, PROFILE_SAVED]);
  });

  it("shows it's checking, and can't be closed meanwhile", async () => {
    const resume = fakePublicApi.pause(APPLY_CODE);
    await openSheet();
    await typeCode("TESTMIKE");
    await fireEvent.press(screen.getByTestId("promo-code-apply"));

    expect(stateOf("promo-code-apply")).toMatchObject({ busy: true });
    expect(
      screen.getByTestId("promo-code-apply").props.accessibilityLabel
    ).toBe(language.checking);
    expect(stateOf("promo-code-without")).toMatchObject({ disabled: true });

    await run(() => router.back());
    expect(openScreens()).toEqual([SUMMARY, SHEET]);

    await run(resume);
    await settle(queryClient);

    expect(screen.getByText(language.applied)).toBeTruthy();
  });
});

describe("leaving the promo code sheet", () => {
  it("goes back to the summary when swiped down, and nothing is remembered", async () => {
    await openSheet();
    await apply("NOBODY");
    await swipeDown();

    expect(openScreens()).toEqual([SUMMARY]);

    // The summary itself still has no way back.
    await swipeDown();
    expect(openScreens()).toEqual([SUMMARY]);

    await getMyPlan();

    expect(openScreens()).toEqual([SUMMARY, SHEET]);
    expect(screen.getByTestId("promo-code-input").props.value).toBe("");
  });

  it("stays once a code is accepted, until Continue", async () => {
    await openSheet();
    await apply("TESTMIKE");
    await swipeDown();

    expect(openScreens()).toEqual([SUMMARY, SHEET]);
  });

  it.each(["promo-code-without", "promo-code-continue"])(
    "leads to the one set of tabs underneath with %s",
    async (way) => {
      await launch("/");
      await run(() => router.push("/start/summary"));
      await settle(queryClient);
      await getMyPlan();
      expect(openScreens()).toEqual([HOME, SUMMARY, SHEET]);

      if (way === "promo-code-continue") {
        await apply("TESTMIKE");
      }

      await press(way);

      expect(openScreens()).toEqual([HOME, PROFILE_SAVED]);
    }
  );

  it.each([
    { name: "open", type: () => Promise.resolve() },
    {
      name: "checking a code",
      type: async () => {
        fakePublicApi.pause(APPLY_CODE);
        await typeCode("TESTMIKE");
        await fireEvent.press(screen.getByTestId("promo-code-apply"));
      },
    },
  ])(
    "goes to Welcome when the session ends with it $name",
    async ({ type }) => {
      await openSheet();
      await type();
      await run(() => signInAs(null));
      await until(() => openScreens().at(-1) !== SHEET);

      expect(openScreens()).toEqual(["start/index"]);
    }
  );

  it("is the summary for a link to it", async () => {
    await launch("/start/summary/promo-code");

    expect(openScreens()).toEqual([SUMMARY]);
  });
});
