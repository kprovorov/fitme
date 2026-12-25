/**
 * What comes after Get my plan (FIT-1335), behind the new onboarding's flag,
 * on the real expo-router with the real Arnold screen, over the fake Arnold,
 * RevenueCat customer, Public API and Clerk User: the paywall and its source,
 * and where each way it ends leads. Whoever has Fitme Pro then, bought,
 * restored or had already, lands in Arnold with the request from their
 * answers sent once; everyone else lands on the Workout tab under "Your
 * profile is saved". Onboarding is gone from behind both, with one set of
 * tabs, from a cold start and over tabs already there. In English and
 * Ukrainian.
 */
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";
import { QueryClientProvider } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import { act, fireEvent, screen } from "@testing-library/react-native";
import { router, Stack, Tabs, useNavigationContainerRef } from "expo-router";
import { useEffect } from "react";
import type { ReactNode } from "react";
import { AccessibilityInfo, Text } from "react-native";

import ArnoldScreen from "~/app/(tabs)/arnold/index";
import ProfileSavedSheet from "~/app/profile-saved";
import StartLayout from "~/app/start/_layout";
import WelcomeScreen from "~/app/start/index";
import SignedInScreen from "~/app/start/signed-in";
import SummaryScreen from "~/app/start/summary/index";
import OnboardingPromoCodeSheet from "~/app/start/summary/promo-code";
import AuthSync from "~/components/auth-sync";
import Authenticated from "~/components/authenticated";
import { Toaster } from "~/components/ui/toast";
import { useProfileSavedSheet } from "~/hooks/profile-saved";
import { useScreenEvents } from "~/hooks/screen-events";
import { storage } from "~/lib/mmkv";
import { overrideNewOnboarding } from "~/lib/new-onboarding";
import { setDeviceLanguages } from "~/test-utils/device-locales";
import { sentAnalytics } from "~/test-utils/fake-analytics";
import { FAKE_ARNOLD_REPLY, fakeArnold } from "~/test-utils/fake-arnold";
import { fakeClerk } from "~/test-utils/fake-clerk";
import { serveCreators } from "~/test-utils/fake-creator-codes";
import { FAKE_USER_ID } from "~/test-utils/fake-identity";
import { backend, fakePublicApi } from "~/test-utils/fake-public-api";
import { fakeRevenueCat } from "~/test-utils/fake-revenuecat";
import { InAppLanguage } from "~/test-utils/in-app-language";
import type * as InMemoryFileSystem from "~/test-utils/in-memory-file-system";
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

jest.mock(
  "react-native-purchases-ui",
  () =>
    jest.requireActual<typeof import("~/test-utils/fake-revenuecat")>(
      "~/test-utils/fake-revenuecat"
    ).purchasesUiModule
);

jest.mock("react-native-keyboard-controller", () =>
  jest.requireActual("react-native-keyboard-controller/jest")
);

jest.mock("react-native-worklets", () =>
  jest.requireActual("react-native-worklets/lib/module/mock")
);

jest.mock("react-native-reanimated", () =>
  jest.requireActual("~/test-utils/reanimated-stub")
);

jest.mock("react-native-gesture-handler", () =>
  jest.requireActual("~/test-utils/gesture-handler-stub")
);

// The list renders its rows without layout.
jest.mock("@legendapp/list/react-native", () => {
  const { View } =
    jest.requireActual<typeof import("react-native")>("react-native");

  return {
    LegendList: <T,>({
      data,
      keyExtractor,
      ListFooterComponent,
      renderItem,
    }: {
      data: readonly T[];
      keyExtractor: (item: T) => string;
      ListFooterComponent: ReactNode;
      renderItem: (info: { item: T }) => ReactNode;
    }) => (
      <View>
        {data.map((item) => (
          <View key={keyExtractor(item)}>{renderItem({ item })}</View>
        ))}
        {ListFooterComponent}
      </View>
    ),
  };
});

jest.mock("~/components/touchable-glass", () => {
  const { Pressable } =
    jest.requireActual<typeof import("react-native")>("react-native");

  return { TouchableGlass: Pressable };
});

jest.mock("~/components/markdown", () => {
  const { Text: NativeText } =
    jest.requireActual<typeof import("react-native")>("react-native");

  return {
    ChatMarkdown: ({ children }: { children: string }) => (
      <NativeText>{children}</NativeText>
    ),
  };
});

jest.mock("~/components/chat/workout-plan-card", () => ({
  WorkoutPlanCard: () => null,
}));

jest.mock("~/components/ui/button", () =>
  jest.requireActual("~/test-utils/button-stub")
);

jest.mock("~/components/ui/dropdown-menu", () =>
  jest.requireActual("~/test-utils/dropdown-menu-stub")
);

jest.mock("~/components/ui/picker", () =>
  jest.requireActual("~/test-utils/picker-stub")
);

jest.mock("~/lib/arnold-attachment-picker", () => ({
  pickLibraryPhotos: jest.fn(),
  readAttachmentDataUrl: jest.fn(),
  takePhoto: jest.fn(),
}));

jest.mock(
  "expo-file-system",
  () =>
    jest.requireActual<typeof InMemoryFileSystem>(
      "~/test-utils/in-memory-file-system"
    ).fileSystemModule
);

// Each test that reaches Arnold runs a whole turn through the real runtime.
jest.setTimeout(30_000);

const { EXPO_PUBLIC_ARNOLD_URL } = process.env;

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

const PATCH = "PATCH /v1/profile";

let queryClient: QueryClient;

/** The container's ref, as far as these tests read it. */
let navigation: {
  getCurrentRoute: () => { name: string } | undefined;
  getRootState: () => unknown;
};

const TabsLayout = () => {
  useProfileSavedSheet();

  return (
    <Authenticated>
      <Tabs screenOptions={{ headerShown: false }}>
        <Tabs.Screen name="index" />
        <Tabs.Screen name="arnold" />
      </Tabs>
    </Authenticated>
  );
};

const HomeStub = () => <Text>Workout tab</Text>;

const Layout = () => {
  const container = useNavigationContainerRef();
  useScreenEvents();

  useEffect(() => {
    navigation = container;
  }, [container]);

  return (
    <QueryClientProvider client={queryClient}>
      <AuthSync />
      <InAppLanguage>
        <Stack screenOptions={{ headerShown: false }} />
        <Toaster />
      </InAppLanguage>
    </QueryClientProvider>
  );
};

/** Opens the app at `path`. */
const launch = async (path: string) => {
  queryClient = createTestQueryClient();
  await renderRouter(
    {
      "(tabs)/_layout": TabsLayout,
      "(tabs)/arnold": ArnoldScreen,
      "(tabs)/index": HomeStub,
      _layout: Layout,
      "profile-saved": ProfileSavedSheet,
      "start/_layout": StartLayout,
      "start/index": WelcomeScreen,
      "start/signed-in": SignedInScreen,
      "start/summary/index": SummaryScreen,
      "start/summary/promo-code": OnboardingPromoCodeSheet,
    },
    path
  );
  await settle(queryClient);
};

/** Runs something outside the screen, whose requests may be held. */
const run = async (change: () => unknown) => {
  await act(async () => {
    await change();
  });
};

/** The summary as each User reaches it: signed up just now, or over Home. */
const STACKS = [
  { name: "with no tabs yet", open: () => launch("/start/summary") },
  {
    name: "over the tabs",
    open: async () => {
      await launch("/");
      await run(() => router.push("/start/summary"));
      await settle(queryClient);
    },
  },
] as const;

interface State {
  readonly routes: readonly { readonly name: string; readonly state?: State }[];
}

/** The screens of the root stack, bottom to top. */
const rootScreens = () => {
  // SAFETY: a nested state is only partial before its navigator has mounted, and it still has its `routes` then.
  const container = navigation.getRootState() as State;

  return container.routes.flatMap(
    ({ state }) => state?.routes.map(({ name }) => name) ?? []
  );
};

const shownScreen = () => navigation.getCurrentRoute()?.name;

const press = async (testID: string) => {
  await fireEvent.press(screen.getByTestId(testID));
  await settle(queryClient);
};

const getMyPlan = () => press("get-my-plan-button");

/** A User who isn't asked for a promo code: the trial is used. */
const skipPromoCode = () => fakeRevenueCat.setTrialEligibility("ineligible");

const paywallSources = () =>
  sentAnalytics
    .events()
    .filter((event) => event.name === "Paywall Opened")
    .map(({ properties }) => properties);

const sentTexts = () => fakeArnold.sent.map(({ text }) => text);

const answered = async () => {
  await until(() => screen.queryByText(FAKE_ARNOLD_REPLY) !== null);
  await settle(queryClient);
};

const LANGUAGES = [
  {
    composer: "Message Arnold",
    description:
      "Come back anytime: tap Ask Arnold on the Workout tab and he’ll build your plan.",
    device: "en-US",
    failed: "Couldn’t start your plan",
    gotIt: "Got it",
    name: "English",
    request: [
      "Please create a workout plan for me with the following details:",
      "- Goal: Gain Muscle",
      "- Experience: Intermediate",
      "- Workout duration: 60 minutes",
      "- Place: Gym",
      "- Frequency: 4 days per week",
    ].join("\n"),
    send: "Send message",
    title: "Your profile is saved",
    tryAgain: "Try Again",
  },
  {
    composer: "Повідомлення для Arnold",
    description:
      "Повертайтеся будь-коли: торкніться «Запитати Arnold» на вкладці «Тренування», і він складе ваш план.",
    device: "uk-UA",
    failed: "Не вдалося почати складати план",
    gotIt: "Зрозуміло",
    name: "Ukrainian",
    request: [
      "Будь ласка, створи для мене план тренувань із такими параметрами:",
      "- Ціль: Набір м’язової маси",
      "- Досвід: Середній рівень",
      "- Тривалість тренування: 60 хвилин",
      "- Місце: Спортзал",
      "- Частота: 4 дні на тиждень",
    ].join("\n"),
    send: "Надіслати повідомлення",
    title: "Ваш профіль збережено",
    tryAgain: "Спробувати ще раз",
  },
] as const;

const [ENGLISH] = LANGUAGES;

beforeEach(() => {
  storage.clearAll();
  backend.reset();
  overrideNewOnboarding(true);
  fakeClerk.setUser({ id: FAKE_USER_ID });
  signInAs(FAKE_USER_ID);
  backend.seedProfile(FAKE_USER_ID, PROFILE);
  fakeArnold.install();
  process.env.EXPO_PUBLIC_ARNOLD_URL = fakeArnold.baseUrl;
  serveCreators({ TESTMIKE: "Mike" });
  jest.spyOn(AccessibilityInfo, "sendAccessibilityEvent");
});

afterEach(() => {
  process.env.EXPO_PUBLIC_ARNOLD_URL = EXPO_PUBLIC_ARNOLD_URL;
});

/** Arnold in front, the request in the Conversation, nothing behind him. */
const expectArnoldAtWork = async (request: string = ENGLISH.request) => {
  await answered();

  expect(shownScreen()).toBe("arnold");
  expect(rootScreens()).toEqual(["(tabs)"]);
  expect(sentTexts()).toEqual([request]);
  expect(screen.getByText(request)).toBeTruthy();
  expect(screen.queryByText(ENGLISH.title)).toBeNull();
};

/** The native stack says the tabs are back, onboarding's screens gone. */
const tabsAppear = async () => {
  await fireEvent(screen.getByText("Workout tab"), "appear");
  await settle(queryClient);
};

/** The Workout tab, then the sheet over it, with nothing sent to Arnold. */
const expectProfileSaved = async (title: string = ENGLISH.title) => {
  // Not before: iOS drops a sheet presented while another is closing.
  expect(rootScreens()).toEqual(["(tabs)"]);
  await tabsAppear();

  expect(rootScreens()).toEqual(["(tabs)", "profile-saved"]);
  expect(screen.getByRole("heading", { name: title })).toBeTruthy();
  expect(sentTexts()).toEqual([]);
};

describe.each(STACKS)("Get my plan $name", ({ open }) => {
  beforeEach(skipPromoCode);

  it.each(["purchased", "restored"] as const)(
    "opens Arnold at work once Fitme Pro is %s",
    async (ending) => {
      fakeRevenueCat.endNextPaywall(ending);
      await open();
      await getMyPlan();

      await expectArnoldAtWork();
      expect(fakeRevenueCat.paywalls).toBe(1);
      expect(paywallSources()).toEqual([{ source: "onboarding" }]);
    }
  );

  it.each(["closed", "failed"] as const)(
    "says the profile is saved over the Workout tab once the paywall has %s",
    async (ending) => {
      fakeRevenueCat.endNextPaywall(ending);
      await open();
      await getMyPlan();

      await expectProfileSaved();
      expect(fakeRevenueCat.paywalls).toBe(1);

      await press("profile-saved-got-it");

      expect(rootScreens()).toEqual(["(tabs)"]);
      expect(shownScreen()).toBe("index");
    }
  );

  it.each(["trial", "promotional", "renewing"] as const)(
    "skips the promo code and the paywall for a User already on Pro: %s",
    async (state) => {
      fakeRevenueCat.setTrialEligibility("eligible");
      fakeRevenueCat.setPro(state);
      await open();
      await getMyPlan();

      await expectArnoldAtWork();
      expect(fakeRevenueCat.paywalls).toBe(0);
      expect(paywallSources()).toEqual([]);
    }
  );
});

describe("the paywall after the promo code sheet", () => {
  const openSheet = async () => {
    await launch("/start/summary");
    await getMyPlan();
  };

  const acceptCode = async () => {
    await fireEvent.changeText(
      screen.getByTestId("promo-code-input"),
      "TESTMIKE"
    );
    await press("promo-code-apply");
  };

  it.each([
    {
      accept: async () => {
        // No code.
      },
      name: "without a code",
      source: "onboarding",
      way: "promo-code-without",
    },
    {
      accept: acceptCode,
      name: "with an accepted code",
      source: "onboarding_creator_code",
      way: "promo-code-continue",
    },
  ])("names its source $name", async ({ accept, source, way }) => {
    fakeRevenueCat.endNextPaywall("purchased");
    await openSheet();
    await accept();
    await press(way);

    await expectArnoldAtWork();
    expect(paywallSources()).toEqual([{ source }]);
  });

  it("says the profile is saved once it's closed", async () => {
    await openSheet();
    await press("promo-code-without");

    await expectProfileSaved();
    expect(paywallSources()).toEqual([{ source: "onboarding" }]);
  });

  it("opens the paywall when the free month isn't sure too", async () => {
    fakeRevenueCat.setTrialEligibility("unknown");
    await openSheet();
    await acceptCode();
    await press("promo-code-continue");

    await expectProfileSaved();
    expect(paywallSources()).toEqual([{ source: "onboarding_creator_code" }]);
  });

  it("opens one paywall for a double tap, and the sheet holds meanwhile", async () => {
    const close = fakeRevenueCat.holdPaywall();
    await openSheet();
    await fireEvent.press(screen.getByTestId("promo-code-without"));
    await fireEvent.press(screen.getByTestId("promo-code-without"));
    await settle(queryClient);
    await run(() => router.back());

    expect(shownScreen()).toBe("summary/promo-code");
    expect(
      screen.getByTestId("promo-code-without").props.accessibilityState
    ).toMatchObject({ busy: true });
    // Nothing else to tap: a code typed now would come too late.
    expect(
      screen.getByTestId("promo-code-apply").props.accessibilityState
    ).toMatchObject({ disabled: true });

    await run(close);
    await settle(queryClient);

    await expectProfileSaved();
    expect(fakeRevenueCat.paywalls).toBe(1);
  });
});

describe("while the paywall is open", () => {
  beforeEach(skipPromoCode);

  it("keeps Get my plan busy, and opens it once", async () => {
    const close = fakeRevenueCat.holdPaywall();
    await launch("/start/summary");
    await getMyPlan();
    await getMyPlan();

    expect(
      screen.getByTestId("get-my-plan-button").props.accessibilityState
    ).toMatchObject({ busy: true });

    // Too late to change an answer, for VoiceOver too.
    expect(screen.queryByTestId("summary-age")).toBeNull();
    await fireEvent.press(
      screen.getByTestId("summary-age", { includeHiddenElements: true })
    );
    expect(shownScreen()).toBe("summary/index");

    await run(close);
    await settle(queryClient);

    await expectProfileSaved();
    expect(fakeRevenueCat.paywalls).toBe(1);
  });

  it("leaves nobody in Arnold when the session has ended meanwhile", async () => {
    fakeRevenueCat.endNextPaywall("purchased");
    const close = fakeRevenueCat.holdPaywall();
    await launch("/start/summary");
    await getMyPlan();
    await run(() => signInAs(null));
    await until(() => shownScreen() === "index");
    await run(close);
    await settle(queryClient);

    expect(rootScreens()).toEqual(["start"]);
    expect(sentTexts()).toEqual([]);
  });
});

describe("Fitme Pro that can't be read", () => {
  it("is read again before the paywall opens", async () => {
    fakeClerk.setUser({
      creatorCode: { code: "TESTMIKE", name: "Mike" },
      id: FAKE_USER_ID,
    });
    fakeRevenueCat.failReads();
    await launch("/start/summary");
    const save = fakePublicApi.pause(PATCH);
    await fireEvent.press(screen.getByTestId("training-goal-menu"));
    await fireEvent.press(
      screen.getByRole("menuitem", { name: "Lose Weight" })
    );
    await fireEvent.press(screen.getByTestId("get-my-plan-button"));
    await until(() => fakePublicApi.count(PATCH) === 1);

    // RevenueCat answers again by the time the answers are saved.
    await run(() => fakeRevenueCat.setPro("renewing"));
    await run(save);
    await settle(queryClient);

    await expectArnoldAtWork(
      ENGLISH.request.replace("Gain Muscle", "Lose Weight")
    );
    expect(fakeRevenueCat.paywalls).toBe(0);
  });

  it("counts as not subscribed", async () => {
    fakeRevenueCat.failReads();
    await launch("/start/summary");
    await getMyPlan();
    await press("promo-code-without");

    await expectProfileSaved();
    expect(sentTexts()).toEqual([]);
  });
});

describe("the request handed to Arnold", () => {
  beforeEach(() => {
    skipPromoCode();
    fakeRevenueCat.endNextPaywall("purchased");
  });

  const subscribe = async () => {
    await launch("/start/summary");
    await getMyPlan();
    await expectArnoldAtWork();
  };

  it("has the answers as the summary left them", async () => {
    await launch("/start/summary");
    const save = fakePublicApi.pause(PATCH);
    await fireEvent.press(screen.getByTestId("training-goal-menu"));
    await fireEvent.press(
      screen.getByRole("menuitem", { name: "Lose Weight" })
    );
    await fireEvent.press(screen.getByTestId("get-my-plan-button"));
    await until(() => fakePublicApi.count(PATCH) === 1);
    expect(fakeRevenueCat.paywalls).toBe(0);

    await run(save);
    await settle(queryClient);

    await expectArnoldAtWork(
      ENGLISH.request.replace("Gain Muscle", "Lose Weight")
    );
  });

  it("isn't sent again by leaving Arnold and coming back", async () => {
    await subscribe();
    await run(() => router.navigate("/"));
    await settle(queryClient);
    expect(shownScreen()).toBe("index");

    await run(() => router.navigate("/arnold"));
    await settle(queryClient);

    expect(shownScreen()).toBe("arnold");
    expect(sentTexts()).toEqual([ENGLISH.request]);
  });

  it("isn't sent again after a restart, which opens the Workout tab", async () => {
    await subscribe();
    await screen.unmount();
    await launch("/");
    expect(shownScreen()).toBe("index");

    await run(() => router.navigate("/arnold"));
    await answered();

    expect(sentTexts()).toEqual([ENGLISH.request]);
  });

  it("isn't sent again when the same User signs out and back in", async () => {
    await subscribe();
    await run(() => signInAs(null));
    await settle(queryClient);
    expect(shownScreen()).toBe("index");

    await run(() => signInAs(FAKE_USER_ID));
    await run(() => router.dismissTo("/"));
    await settle(queryClient);
    await run(() => router.navigate("/arnold"));
    await settle(queryClient);

    expect(sentTexts()).toEqual([ENGLISH.request]);
  });

  it("opens no second paywall when Arnold hasn't heard of the purchase", async () => {
    fakeArnold.failNextSend("pro-required");
    await launch("/start/summary");
    await getMyPlan();
    await until(() => screen.queryByText(ENGLISH.failed) !== null);

    expect(shownScreen()).toBe("arnold");
    expect(fakeRevenueCat.paywalls).toBe(1);

    await fireEvent.press(
      screen.getByRole("button", { name: ENGLISH.tryAgain })
    );

    await expectArnoldAtWork();
    expect(fakeRevenueCat.paywalls).toBe(1);
    expect(paywallSources()).toEqual([{ source: "onboarding" }]);
  });

  it("opens none for a message typed while the request still waits either", async () => {
    fakeArnold.failNextSend("pro-required");
    await launch("/start/summary");
    await getMyPlan();
    await until(() => screen.queryByText(ENGLISH.failed) !== null);

    fakeArnold.failNextSend("pro-required");
    await fireEvent.changeText(
      screen.getByPlaceholderText(ENGLISH.composer),
      "Hi"
    );
    await fireEvent.press(screen.getByLabelText(ENGLISH.send));
    await settle(queryClient);

    // Back in the composer, with Try Again still there.
    expect(screen.getByDisplayValue("Hi")).toBeTruthy();
    expect(screen.getByText(ENGLISH.failed)).toBeTruthy();
    expect(fakeRevenueCat.paywalls).toBe(1);
    expect(sentTexts()).toEqual([]);
  });
});

describe('"Your profile is saved"', () => {
  beforeEach(skipPromoCode);

  it("closes with a swipe, and doesn't come back", async () => {
    await launch("/start/summary");
    await getMyPlan();
    await expectProfileSaved();
    await run(() => router.back());
    await settle(queryClient);

    expect(rootScreens()).toEqual(["(tabs)"]);

    await run(() => router.navigate("/arnold"));
    await run(() => router.navigate("/"));
    await tabsAppear();

    expect(rootScreens()).toEqual(["(tabs)"]);
    expect(
      sentAnalytics.screens().filter((name) => name === "/profile-saved")
    ).toHaveLength(1);
  });

  it("goes to Welcome when the session ends under it", async () => {
    await launch("/start/summary");
    await getMyPlan();
    await expectProfileSaved();
    await run(() => signInAs(null));
    await settle(queryClient);

    expect(rootScreens()).not.toContain("profile-saved");
    expect(shownScreen()).toBe("index");
    expect(screen.queryByText("Workout tab")).toBeNull();
  });

  it("is never shown to whoever signs in next", async () => {
    await launch("/start/summary");
    await getMyPlan();
    await run(() => signInAs(null));
    await settle(queryClient);
    fakeClerk.setUser({ id: "user_someone_else" });
    await run(() => signInAs("user_someone_else"));
    await run(() => router.dismissTo("/"));
    await settle(queryClient);
    await tabsAppear();

    expect(rootScreens()).toEqual(["(tabs)"]);
  });

  it("isn't there with the new onboarding off", async () => {
    overrideNewOnboarding(false);
    await launch("/profile-saved");

    expect(screen.queryByText(ENGLISH.title)).toBeNull();
    expect(screen.getByText("Workout tab")).toBeTruthy();
  });
});

describe.each(LANGUAGES)("after the paywall in $name", (language) => {
  beforeEach(() => {
    setDeviceLanguages([language.device]);
    skipPromoCode();
  });

  it("sends the request in the App language", async () => {
    fakeRevenueCat.endNextPaywall("purchased");
    await launch("/start/summary");
    await getMyPlan();

    await expectArnoldAtWork(language.request);
    expect(sentTexts()).toEqual([language.request]);
  });

  it("points to Ask Arnold, with VoiceOver on the title", async () => {
    await launch("/start/summary");
    await getMyPlan();

    await expectProfileSaved(language.title);
    expect(screen.getByText(language.description)).toBeTruthy();
    expect(screen.getByText(language.gotIt)).toBeTruthy();

    // The native stack says the sheet has come up.
    await fireEvent(screen.getByTestId("profile-saved-sheet"), "appear");

    expect(AccessibilityInfo.sendAccessibilityEvent).toHaveBeenCalledTimes(1);
    expect(AccessibilityInfo.sendAccessibilityEvent).toHaveBeenCalledWith(
      expect.anything(),
      "focus"
    );
  });
});
