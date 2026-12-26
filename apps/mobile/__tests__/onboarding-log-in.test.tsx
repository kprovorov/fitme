/**
 * An existing account meeting the new onboarding (FIT-1332), behind its flag,
 * on the real expo-router over the fake Public API and the fake Clerk User,
 * signing in with Apple, Google and email (today's Log In). With a Profile:
 * the answers given before signing in fill only its empty ones, in its own
 * units, from the account step and from Welcome's Already registered alike,
 * then the Workout tab, with no summary; a failure can be tried again, now or
 * at the next launch. With no Profile: the questions open over the Workout
 * tab, from the first one, with no intro and no account step after the last,
 * once per launch, and never for someone who skipped today's onboarding. Its
 * summary's promo code sheet (FIT-1333) then closes the questions under it
 * too. A session ending on the summary leaves only Welcome, whichever way they
 * got there (FIT-1397). In English and Ukrainian.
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
import { act, cleanup, fireEvent, screen } from "@testing-library/react-native";
import { router, Slot, Stack, useNavigationContainerRef } from "expo-router";
import { useEffect } from "react";
import { Text } from "react-native";

import AuthLayout from "~/app/auth/_layout";
import LoginScreen from "~/app/auth/login";
import RegisterScreen from "~/app/auth/register";
import StartLayout from "~/app/start/_layout";
import AccountScreen from "~/app/start/account";
import AgeQuestionScreen from "~/app/start/age";
import DaysQuestionScreen from "~/app/start/days";
import ExperienceQuestionScreen from "~/app/start/experience";
import GenderQuestionScreen from "~/app/start/gender";
import GoalQuestionScreen from "~/app/start/goal";
import HeightQuestionScreen from "~/app/start/height";
import WelcomeScreen from "~/app/start/index";
import LengthQuestionScreen from "~/app/start/length";
import PlaceQuestionScreen from "~/app/start/place";
import SignedInScreen from "~/app/start/signed-in";
import SummaryAgeScreen from "~/app/start/summary/age";
import SummaryHeightScreen from "~/app/start/summary/height";
import SummaryScreen from "~/app/start/summary/index";
import PromoCodeSheet from "~/app/start/summary/promo-code";
import SummaryWeightScreen from "~/app/start/summary/weight";
import WeightQuestionScreen from "~/app/start/weight";
import AuthSync from "~/components/auth-sync";
import Authenticated from "~/components/authenticated";
import { useOpenOnboarding } from "~/hooks/open-onboarding";
import { useProfileQuery } from "~/hooks/queries/profiles";
import { useScreenEvents } from "~/hooks/screen-events";
import { storage } from "~/lib/mmkv";
import { overrideNewOnboarding } from "~/lib/new-onboarding";
import { forgetOpenedOnboarding, markOnboardingSeen } from "~/lib/onboarding";
import {
  forgetOnboardingDraft,
  readOnboardingDraft,
  updateOnboardingDraft,
  withAnswer,
  withMeasurementSystem,
} from "~/lib/onboarding-draft";
import type { OnboardingDraft } from "~/lib/onboarding-draft";
import { setDeviceLanguages } from "~/test-utils/device-locales";
import { sentAnalytics } from "~/test-utils/fake-analytics";
import { clerkModule, FAKE_PASSWORD, fakeClerk } from "~/test-utils/fake-clerk";
import { serveCreators } from "~/test-utils/fake-creator-codes";
import { FAKE_USER_ID } from "~/test-utils/fake-identity";
import { backend, fakePublicApi } from "~/test-utils/fake-public-api";
import { InAppLanguage } from "~/test-utils/in-app-language";
import {
  createTestQueryClient,
  settle,
  until,
} from "~/test-utils/query-client";
import { renderRouter } from "~/test-utils/render-router";
import { signInAs } from "~/test-utils/signed-in-user";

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

// A build with Google's client ids, so Google shows next to Apple.
jest.mock("~/lib/google-client-ids", () => ({
  googleClientIds: () => ({
    iosClientId: "123-ios.apps.googleusercontent.com",
    iosUrlScheme: "com.googleusercontent.apps.123-ios",
    webClientId: "123-web.apps.googleusercontent.com",
  }),
}));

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

jest.mock("~/components/ui/button", () =>
  jest.requireActual("~/test-utils/button-stub")
);

jest.mock("~/components/ui/dropdown-menu", () =>
  jest.requireActual("~/test-utils/dropdown-menu-stub")
);

jest.mock("~/components/ui/picker", () =>
  jest.requireActual("~/test-utils/picker-stub")
);

const HOME = "(tabs)/index";
const WELCOME = "start/index";
const GOAL = "start/goal";
const LANDING = "start/signed-in";
const SUMMARY = "start/summary/index";
const PROMO_SHEET = "start/summary/promo-code";

const QUESTIONS = [
  GOAL,
  "start/experience",
  "start/days",
  "start/length",
  "start/place",
  "start/gender",
  "start/age",
  "start/height",
  "start/weight",
];

const EMAIL = "tony@example.com";

const LANGUAGES = [
  {
    alreadyRegistered: "Already registered",
    apple: "Continue with Apple",
    back: "Back",
    continue: "Continue",
    device: "en-US",
    email: "Email",
    emailButton: "Continue with Email",
    getStarted: "Get started",
    goal: "What’s your main goal?",
    google: "Continue with Google",
    logIn: "Log In",
    logInLink: "Log in",
    name: "English",
    password: "Password",
    saveError:
      "Couldn't save your profile. Please check your connection and try again.",
    saveRateLimited:
      "Couldn't save your profile. Too many requests: please try again in 30 s.",
    summary: "You’re all set",
    tryAgain: "Try Again",
  },
  {
    alreadyRegistered: "Уже маю акаунт",
    apple: "Продовжити з Apple",
    back: "Назад",
    continue: "Продовжити",
    device: "uk-UA",
    email: "Ел. пошта",
    emailButton: "Продовжити з ел. поштою",
    getStarted: "Почати",
    goal: "Яка ваша головна мета?",
    google: "Продовжити з Google",
    logIn: "Увійти",
    logInLink: "Увійти",
    name: "Ukrainian",
    password: "Пароль",
    saveError:
      "Не вдалося зберегти профіль. Перевірте з’єднання й спробуйте ще раз.",
    saveRateLimited:
      "Не вдалося зберегти профіль. Забагато запитів: спробуйте ще раз через 30 с.",
    summary: "Усе готово",
    tryAgain: "Спробувати ще раз",
  },
] as const;

type Language = (typeof LANGUAGES)[number];

const [ENGLISH] = LANGUAGES;

const WAYS = ["apple", "google", "email"] as const;

type Way = (typeof WAYS)[number];

let queryClient: QueryClient;
let navigation: ReturnType<typeof useNavigationContainerRef>;

const TabsStub = () => (
  <Authenticated>
    <Slot />
  </Authenticated>
);

/** The Workout tab, with Home's own rule for opening onboarding. */
const HomeStub = () => {
  // The app reads it from `@clerk/expo`, which is this.
  const { user } = clerkModule.useUser();
  const { data: profile } = useProfileQuery({ enabled: !!user });

  useOpenOnboarding(user?.id, profile);

  return <Text>Workout tab</Text>;
};

const ProfileStub = () => <Text>Profile</Text>;
const TodaysOnboardingStub = () => <Text>Today’s onboarding</Text>;
const IntroStub = () => <Text>Intro</Text>;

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
      </InAppLanguage>
    </QueryClientProvider>
  );
};

/** Opens the app: on Welcome signed out, on the Workout tab signed in. */
const launch = async () => {
  queryClient = createTestQueryClient();
  await renderRouter(
    {
      "(tabs)/_layout": TabsStub,
      "(tabs)/index": HomeStub,
      _layout: Layout,
      "auth/_layout": AuthLayout,
      "auth/login": LoginScreen,
      "auth/register": RegisterScreen,
      "onboarding/index": TodaysOnboardingStub,
      profile: ProfileStub,
      "start/_layout": StartLayout,
      "start/account": AccountScreen,
      "start/age": AgeQuestionScreen,
      "start/days": DaysQuestionScreen,
      "start/experience": ExperienceQuestionScreen,
      "start/gender": GenderQuestionScreen,
      "start/goal": GoalQuestionScreen,
      "start/height": HeightQuestionScreen,
      "start/index": WelcomeScreen,
      "start/intro/tracking": IntroStub,
      "start/length": LengthQuestionScreen,
      "start/place": PlaceQuestionScreen,
      "start/signed-in": SignedInScreen,
      "start/summary/age": SummaryAgeScreen,
      "start/summary/height": SummaryHeightScreen,
      "start/summary/index": SummaryScreen,
      "start/summary/promo-code": PromoCodeSheet,
      "start/summary/weight": SummaryWeightScreen,
      "start/weight": WeightQuestionScreen,
    },
    "/"
  );
  await settle(queryClient);
};

/** The app closed and opened again: nothing in memory outlives it. */
const relaunch = async () => {
  await cleanup();
  forgetOpenedOnboarding();
  await launch();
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

const press = async (name: string | RegExp) => {
  await fireEvent.press(screen.getByRole("button", { name }));
  await settle(queryClient);
};

const pressLink = async (name: string) => {
  await fireEvent.press(screen.getByRole("link", { name }));
  await settle(queryClient);
};

const type = async (label: string, value: string) => {
  await fireEvent.changeText(screen.getByLabelText(label), value);
  await settle(queryClient);
};

const goBack = async () => {
  await act(async () => {
    router.back();
    await Promise.resolve();
  });
  await settle(queryClient);
};

/** The session ends elsewhere: signed out there, or the account deleted. */
const endSession = async () => {
  await act(async () => {
    signInAs(null);
    await Promise.resolve();
  });
};

/** Signs in to the account that exists, from the account step or Log In. */
const signInWith = async (way: Way, language: Language) => {
  if (way !== "email") {
    await press(language[way]);

    return;
  }

  // The account step opens Sign Up, which leads on to Log In.
  if (screen.queryByRole("button", { name: language.emailButton })) {
    await press(language.emailButton);
    await pressLink(language.logInLink);
  }

  await type(language.email, EMAIL);
  await type(language.password, FAKE_PASSWORD);
  await press(language.logIn);
};

/** Welcome's Already registered, then Log In's `way`. */
const logInFromWelcome = async (way: Way, language: Language = ENGLISH) => {
  await press(language.alreadyRegistered);
  await signInWith(way, language);
};

/** The eight questions before weight confirmed, height in `system`'s units. */
const answerUpToHeight = (
  system: "metric" | "uk" | "us" = "metric",
  height = 178
) => {
  updateOnboardingDraft(null, (current) => {
    let answered: OnboardingDraft = withAnswer(
      current,
      "goal",
      "strength-performance",
      { confirmed: true }
    );

    answered = withAnswer(answered, "experience_level", "intermediate", {
      confirmed: true,
    });
    answered = withAnswer(answered, "frequency", 4, { confirmed: true });
    answered = withAnswer(answered, "workout_duration", 75, {
      confirmed: true,
    });
    answered = withAnswer(answered, "place", "home", { confirmed: true });
    answered = withAnswer(answered, "gender", "male", { confirmed: true });
    answered = withAnswer(answered, "age", 31, { confirmed: true });
    answered = withMeasurementSystem(answered, system);

    return withAnswer(answered, "height", height, { confirmed: true });
  });
};

/**
 * Answers every question signed out, weight on its own screen (Continue on
 * the starting value), which opens the account step.
 */
const answerToAccount = async (
  language: Language = ENGLISH,
  ...height: Parameters<typeof answerUpToHeight>
) => {
  answerUpToHeight(...height);
  await launch();
  await press(language.getStarted);
  await press(language.continue);
  expect(openScreens().at(-1)).toBe("start/account");
};

/** What the draft above holds, with the weight wheel's starting value. */
const TRAINING_ANSWERS = {
  experience_level: "intermediate",
  frequency: 4,
  goal: "strength-performance",
  place: "home",
  workout_duration: 75,
};

/** A Profile with every answer, each other than the draft's. */
const FULL_PROFILE = {
  age: 44,
  experience_level: "advanced",
  frequency: 2,
  gender: "female",
  goal: "fat-loss",
  height: 160,
  measurement_system: "uk",
  place: "gym",
  weight: 120,
  workout_duration: 30,
} as const;

/** The same with none of the nine. */
const EMPTY_PROFILE = {
  age: null,
  experience_level: null,
  frequency: null,
  gender: null,
  goal: null,
  height: null,
  place: null,
  weight: null,
  workout_duration: null,
} as const;

const profile = () => {
  const row = backend.profile(FAKE_USER_ID);

  return row && { ...row };
};

const fills = () => fakePublicApi.count("PATCH /v1/profile");
const creates = () => fakePublicApi.count("PUT /v1/profile");

/** The body of the last fill sent. */
const lastFill = () =>
  fakePublicApi.requests.findLast(({ route }) => route === "PATCH /v1/profile")
    ?.body;

const eventNames = () => sentAnalytics.events().map(({ name }) => name);

beforeEach(() => {
  backend.reset();
  storage.remove(`onboarding.seen.${FAKE_USER_ID}`);
  // The account that exists, signed out.
  fakeClerk.setUser({ emailAddresses: [EMAIL], id: FAKE_USER_ID });
  signInAs(null);
  forgetOnboardingDraft();
  forgetOpenedOnboarding();
  overrideNewOnboarding(true);
});

afterEach(() => {
  forgetOnboardingDraft();
});

describe.each(LANGUAGES)("an existing account in $name", (language) => {
  beforeEach(() => {
    setDeviceLanguages([language.device]);
  });

  describe.each(WAYS)("signing in with %s", (way) => {
    it("leaves a full Profile as it is after other answers", async () => {
      backend.seedProfile(FAKE_USER_ID, FULL_PROFILE);
      const before = profile();
      await answerToAccount(language);
      await signInWith(way, language);

      expect(openScreens()).toEqual([HOME]);
      expect(profile()).toEqual(before);
      expect(fills() + creates()).toBe(0);
      expect(readOnboardingDraft(FAKE_USER_ID)).toBeNull();
      expect(eventNames()).not.toContain("Profile Filled");
    });

    it("gives an older Profile the five Training preferences only", async () => {
      backend.seedProfile(FAKE_USER_ID, {
        ...FULL_PROFILE,
        experience_level: null,
        frequency: null,
        goal: null,
        place: null,
        workout_duration: null,
      });
      const before = profile();
      await answerToAccount(language);
      await signInWith(way, language);

      expect(profile()).toEqual({ ...before, ...TRAINING_ANSWERS });
      expect(lastFill()).toEqual(TRAINING_ANSWERS);
      expect(fills()).toBe(1);
      expect(openScreens()).toEqual([HOME]);
      expect(screen.queryByText(language.summary)).toBeNull();
      expect(sentAnalytics.screens()).not.toContain("/start/summary");
    });

    it("opens the Workout tab from Welcome with a Profile and no answers", async () => {
      backend.seedProfile(FAKE_USER_ID, FULL_PROFILE);
      await launch();
      await logInFromWelcome(way, language);

      expect(openScreens()).toEqual([HOME]);
      expect(fills() + creates()).toBe(0);
      expect(sentAnalytics.screens()).not.toContain("/start/signed-in");
    });

    it("asks the first question from Welcome with no Profile", async () => {
      await launch();
      await logInFromWelcome(way, language);

      expect(openScreens()).toEqual([HOME, GOAL]);
      expect(screen.getByRole("heading", { name: language.goal })).toBeTruthy();
      expect(screen.queryByText("Today’s onboarding")).toBeNull();
      expect(
        sentAnalytics.screens().some((name) => name.startsWith("/start/intro"))
      ).toBe(false);
    });
  });

  it("goes from the last question to the summary, with no account step", async () => {
    signInAs(FAKE_USER_ID);
    answerUpToHeight();
    await launch();

    expect(openScreens()).toEqual([HOME, ...QUESTIONS]);

    await press(language.continue);

    expect(openScreens()).toEqual([HOME, ...QUESTIONS, SUMMARY]);
    expect(
      screen.getByRole("heading", { name: language.summary })
    ).toBeTruthy();
    expect(profile()).toMatchObject({
      ...TRAINING_ANSWERS,
      age: 31,
      gender: "male",
      height: 178,
      measurement_system: "metric",
      weight: 80,
    });
    expect(creates()).toBe(1);
    expect(sentAnalytics.screens()).not.toContain("/start/account");
  });

  it("goes back from the first question to the Workout tab, until the next launch", async () => {
    signInAs(FAKE_USER_ID);
    await launch();
    expect(openScreens()).toEqual([HOME, GOAL]);

    // The first screen of its stack, so its back button is one of its own.
    await press(language.back);

    expect(openScreens()).toEqual([HOME]);

    // Clerk's new `user` objects and another Profile read don't open it again.
    await act(async () => {
      fakeClerk.setUser({ id: FAKE_USER_ID });
      await queryClient.invalidateQueries({ queryKey: ["profile"] });
    });
    await settle(queryClient);
    expect(openScreens()).toEqual([HOME]);

    await relaunch();
    expect(openScreens()).toEqual([HOME, GOAL]);
  });

  it("says a failed fill, keeps what was saved, and tries again", async () => {
    backend.seedProfile(FAKE_USER_ID, { ...FULL_PROFILE, goal: null });
    const before = profile();
    await answerToAccount(language);
    fakePublicApi.failNext("PATCH /v1/profile", { status: 500 });
    await signInWith("apple", language);

    expect(screen.getByText(language.saveError)).toBeTruthy();
    expect(openScreens().at(-1)).toBe(LANDING);
    expect(profile()).toEqual(before);
    expect(readOnboardingDraft(FAKE_USER_ID)).not.toBeNull();

    await press(language.tryAgain);

    expect(profile()).toEqual({ ...before, goal: "strength-performance" });
    expect(readOnboardingDraft(FAKE_USER_ID)).toBeNull();
    expect(openScreens()).toEqual([HOME]);
  });

  it("gives the wait for a rate-limited fill", async () => {
    backend.seedProfile(FAKE_USER_ID, { ...FULL_PROFILE, goal: null });
    await answerToAccount(language);
    fakePublicApi.failNext("PATCH /v1/profile", { status: 429 });
    await signInWith("apple", language);

    expect(screen.getByText(language.saveRateLimited)).toBeTruthy();
  });
});

describe("filling an existing Profile's empty answers", () => {
  it("fills all nine kinds, a metric height and weight into pounds and inches", async () => {
    backend.seedProfile(FAKE_USER_ID, {
      ...EMPTY_PROFILE,
      measurement_system: "us",
    });
    await answerToAccount();
    await signInWith("apple", ENGLISH);

    expect(profile()).toMatchObject({
      ...TRAINING_ANSWERS,
      age: 31,
      gender: "male",
      height: 70.08,
      measurement_system: "us",
      weight: 176.37,
    });
    expect(lastFill()).not.toHaveProperty("measurement_system");
    expect(creates()).toBe(0);
  });

  it("fills an imperial height into a metric Profile, its weight untouched", async () => {
    backend.seedProfile(FAKE_USER_ID, {
      ...FULL_PROFILE,
      height: null,
      measurement_system: "metric",
      weight: 61.5,
    });
    await answerToAccount(ENGLISH, "us", 70);
    await signInWith("apple", ENGLISH);

    expect(lastFill()).toEqual({ height: 177.8 });
    expect(profile()).toMatchObject({
      height: 177.8,
      measurement_system: "metric",
      weight: 61.5,
    });
  });

  it("keeps the number between the two imperial systems", async () => {
    backend.seedProfile(FAKE_USER_ID, { ...FULL_PROFILE, height: null });
    await answerToAccount(ENGLISH, "us", 70);
    await signInWith("apple", ENGLISH);

    expect(profile()).toMatchObject({ height: 70, measurement_system: "uk" });
  });

  it("never fills with an answer only picked, not confirmed", async () => {
    backend.seedProfile(FAKE_USER_ID, {
      ...FULL_PROFILE,
      goal: null,
      place: null,
    });
    updateOnboardingDraft(null, (current) =>
      withAnswer(
        withAnswer(current, "goal", "muscle-gain", { confirmed: true }),
        "place",
        "home",
        { confirmed: false }
      )
    );
    await launch();
    await logInFromWelcome("apple");

    expect(lastFill()).toEqual({ goal: "muscle-gain" });
    expect(profile()).toMatchObject({ goal: "muscle-gain", place: null });
  });

  it("finishes on Try Again when the fill's answer was lost", async () => {
    backend.seedProfile(FAKE_USER_ID, { ...FULL_PROFILE, goal: null });
    await answerToAccount();
    fakePublicApi.failNext("PATCH /v1/profile", "lost");
    await signInWith("apple", ENGLISH);
    expect(screen.getByText(ENGLISH.saveError)).toBeTruthy();

    await press("Try Again");

    expect(fills()).toBe(1);
    expect(profile()).toMatchObject({ goal: "strength-performance" });
    expect(openScreens()).toEqual([HOME]);
  });

  it("fills the answers given before logging in from Welcome", async () => {
    backend.seedProfile(FAKE_USER_ID, { ...FULL_PROFILE, goal: null });
    answerUpToHeight();
    await launch();
    await logInFromWelcome("email");

    expect(lastFill()).toEqual({ goal: "strength-performance" });
    expect(openScreens()).toEqual([HOME]);
    expect(readOnboardingDraft(FAKE_USER_ID)).toBeNull();
  });

  it("drops the answers when a full Profile logs in from Welcome", async () => {
    backend.seedProfile(FAKE_USER_ID, FULL_PROFILE);
    answerUpToHeight();
    await launch();
    await logInFromWelcome("apple");

    expect(fills()).toBe(0);
    expect(openScreens()).toEqual([HOME]);
    expect(readOnboardingDraft(FAKE_USER_ID)).toBeNull();
    expect(sentAnalytics.screens()).not.toContain("/start/signed-in");
  });

  describe("with the Profile read before Welcome closes", () => {
    /**
     * Signed in with the Profile read while Welcome is still open, then on to
     * the tabs: Home mounts with the Profile there, as Welcome is closing.
     * Under Jest the stack Home reads then still holds Welcome (expo-router
     * updates it in a passive effect here, before Home's effects on a device).
     */
    const readProfileThenLeaveWelcome = async () => {
      answerUpToHeight();
      await launch();
      await act(async () => {
        signInAs(FAKE_USER_ID);
        await Promise.resolve();
      });
      await settle(queryClient);
      expect(openScreens()).toEqual([WELCOME]);
      expect(fakePublicApi.count("GET /v1/profile")).toBeGreaterThan(0);

      await press(ENGLISH.alreadyRegistered);
      expect(openScreens()).toEqual([HOME]);
    };

    it("drops the answers of a full Profile once Welcome has closed", async () => {
      backend.seedProfile(FAKE_USER_ID, FULL_PROFILE);
      await readProfileThenLeaveWelcome();

      expect(fills()).toBe(0);
      expect(readOnboardingDraft(FAKE_USER_ID)).toBeNull();
      expect(sentAnalytics.screens()).not.toContain("/start/signed-in");
    });

    it("still fills an empty answer first", async () => {
      backend.seedProfile(FAKE_USER_ID, { ...FULL_PROFILE, goal: null });
      await readProfileThenLeaveWelcome();

      expect(fills()).toBe(1);
      expect(lastFill()).toEqual({ goal: "strength-performance" });
      expect(readOnboardingDraft(FAKE_USER_ID)).toBeNull();
    });
  });

  it("fills them at the next launch when the app closed on a failure", async () => {
    backend.seedProfile(FAKE_USER_ID, { ...FULL_PROFILE, goal: null });
    await answerToAccount();
    fakePublicApi.failNext("PATCH /v1/profile", "network");
    await signInWith("apple", ENGLISH);
    expect(openScreens().at(-1)).toBe(LANDING);

    await relaunch();

    expect(profile()).toMatchObject({ goal: "strength-performance" });
    expect(openScreens()).toEqual([HOME]);
  });

  it("shows a failed read with Try Again, sending nothing", async () => {
    backend.seedProfile(FAKE_USER_ID, { ...FULL_PROFILE, goal: null });
    await answerToAccount();
    fakePublicApi.failNext("GET /v1/profile", "network");
    await signInWith("apple", ENGLISH);

    expect(openScreens().at(-1)).toBe(LANDING);
    expect(fills() + creates()).toBe(0);

    await press("Try Again");

    expect(profile()).toMatchObject({ goal: "strength-performance" });
    expect(openScreens()).toEqual([HOME]);
  });
});

/**
 * Logs out as Profile does, from over the tabs, so they stay under Welcome
 * with Home still mounted when someone signs in.
 */
const logOutFromProfile = async () => {
  await act(async () => {
    router.push("/profile");
    await Promise.resolve();
  });
  await settle(queryClient);
  await act(async () => {
    signInAs(null);
    router.replace("/start");
    await Promise.resolve();
  });
  await settle(queryClient);
  expect(openScreens()).toEqual([HOME, WELCOME]);
};

describe("signing in over the tabs a log-out left", () => {
  beforeEach(async () => {
    backend.seedProfile(FAKE_USER_ID, { ...FULL_PROFILE, goal: null });
    signInAs(FAKE_USER_ID);
    await launch();
    await logOutFromProfile();
    answerUpToHeight();
  });

  it.each(
    WAYS.flatMap((way) => [
      { from: "the account step", way },
      { from: "Already registered", way },
    ])
  )("fills the gap once from $from with $way", async ({ from, way }) => {
    if (from === "the account step") {
      await press(ENGLISH.getStarted);
      await press(ENGLISH.continue);
      await signInWith(way, ENGLISH);
    } else {
      await logInFromWelcome(way);
    }

    expect(fills()).toBe(1);
    expect(lastFill()).toEqual({ goal: "strength-performance" });
    expect(
      sentAnalytics.screens().filter((name) => name === "/start/signed-in")
    ).toHaveLength(1);
    expect(openScreens()).toEqual([HOME]);
    expect(readOnboardingDraft(FAKE_USER_ID)).toBeNull();
  });

  it("drops the answers of a full Profile read before Welcome closes", async () => {
    // The gap filled on another phone.
    Object.assign(backend.profile(FAKE_USER_ID) ?? {}, FULL_PROFILE);
    await act(async () => {
      signInAs(FAKE_USER_ID);
      await Promise.resolve();
    });
    await settle(queryClient);
    expect(openScreens()).toEqual([HOME, WELCOME]);
    expect(readOnboardingDraft(FAKE_USER_ID)).not.toBeNull();

    await press(ENGLISH.alreadyRegistered);

    expect(openScreens()).toEqual([HOME]);
    expect(fills()).toBe(0);
    expect(readOnboardingDraft(FAKE_USER_ID)).toBeNull();
  });
});

describe("a User with no Profile", () => {
  it("goes on where they were with answers started before logging in", async () => {
    updateOnboardingDraft(null, (current) =>
      withAnswer(current, "goal", "muscle-gain", { confirmed: true })
    );
    await launch();
    await logInFromWelcome("apple");

    expect(openScreens()).toEqual([HOME, GOAL, "start/experience"]);

    await goBack();
    // Back on the first question, its own back button.
    expect(screen.getByRole("button", { name: "Back" })).toBeTruthy();
    await goBack();
    expect(openScreens()).toEqual([HOME]);
  });

  it("saves nine answers given before logging in, then the summary", async () => {
    await answerToAccount();
    await relaunch();
    expect(openScreens()).toEqual([WELCOME]);
    await logInFromWelcome("apple");

    expect(creates()).toBe(1);
    expect(profile()).toMatchObject(TRAINING_ANSWERS);
    expect(openScreens()).toEqual([HOME, SUMMARY]);
  });

  describe("with the promo code sheet open over the summary and the questions", () => {
    beforeEach(async () => {
      serveCreators({ TESTMIKE: "Mike" });
      signInAs(FAKE_USER_ID);
      answerUpToHeight();
      await launch();
      await press("Continue");
      await press("Get my plan");
    });

    it("opens the Workout tab without a code, and stays there", async () => {
      expect(openScreens()).toEqual([HOME, ...QUESTIONS, SUMMARY, PROMO_SHEET]);

      await press("Continue without a code");

      expect(openScreens()).toEqual([HOME]);

      await relaunch();
      expect(openScreens()).toEqual([HOME]);
      expect(creates()).toBe(1);
    });

    it("holds on an accepted code, then opens the Workout tab", async () => {
      await type("Promo code", "TESTMIKE");
      await press("Apply");
      expect(screen.getByText("Mike's code applied")).toBeTruthy();

      await goBack();
      expect(openScreens().at(-1)).toBe(PROMO_SHEET);

      await press("Continue");
      expect(openScreens()).toEqual([HOME]);
    });

    it("goes back to the summary, never to the questions, when swiped down", async () => {
      await goBack();
      expect(openScreens()).toEqual([HOME, ...QUESTIONS, SUMMARY]);

      await goBack();
      expect(openScreens()).toEqual([HOME, ...QUESTIONS, SUMMARY]);
    });
  });

  describe("whose session ends on the summary", () => {
    beforeEach(() => {
      serveCreators({ TESTMIKE: "Mike" });
    });

    /** Every way to the summary, with what's under it. */
    const ways = [
      {
        name: "questions Home opened",
        toSummary: async () => {
          signInAs(FAKE_USER_ID);
          answerUpToHeight();
          await launch();
          await press("Continue");
        },
        under: [HOME, ...QUESTIONS],
        left: [HOME, WELCOME],
      },
      {
        name: "questions Home opened, the last one answered from there",
        toSummary: async () => {
          signInAs(FAKE_USER_ID);
          answerUpToHeight();
          updateOnboardingDraft(FAKE_USER_ID, (current) => {
            const { height: _unanswered, ...answers } = current.answers;

            return { ...current, answers };
          });
          await launch();
          expect(openScreens()).toEqual([HOME, ...QUESTIONS.slice(0, -1)]);
          await press("Continue");
          await press("Continue");
        },
        under: [HOME, ...QUESTIONS],
        left: [HOME, WELCOME],
      },
      {
        name: "Already registered, with every answer given before",
        toSummary: async () => {
          await answerToAccount();
          await relaunch();
          await logInFromWelcome("apple");
        },
        under: [HOME],
        left: [HOME, WELCOME],
      },
      {
        name: "the account step",
        toSummary: async () => {
          await answerToAccount();
          await signInWith("apple", ENGLISH);
        },
        under: [WELCOME, ...QUESTIONS],
        left: [WELCOME],
      },
      {
        name: "the account step, over the tabs a log-out left",
        toSummary: async () => {
          signInAs(FAKE_USER_ID);
          markOnboardingSeen(FAKE_USER_ID);
          await launch();
          await logOutFromProfile();
          answerUpToHeight();
          await press("Get started");
          await press("Continue");
          await signInWith("apple", ENGLISH);
        },
        under: [HOME, WELCOME, ...QUESTIONS],
        left: [HOME, WELCOME],
      },
    ];

    /** What can be open over the summary by then. */
    const overlays = [
      { name: "nothing", over: [], show: () => Promise.resolve() },
      ...(["age", "height", "weight"] as const).map((wheel) => ({
        name: `the ${wheel} wheel`,
        over: [`start/summary/${wheel}`],
        show: async () => {
          await fireEvent.press(screen.getByTestId(`summary-${wheel}`));
          await settle(queryClient);
        },
      })),
      {
        name: "the promo code sheet",
        over: [PROMO_SHEET],
        show: () => press("Get my plan"),
      },
      {
        name: "the promo code sheet checking a code",
        over: [PROMO_SHEET],
        show: async () => {
          await press("Get my plan");
          await type("Promo code", "TESTMIKE");
          fakePublicApi.pause("PUT /v1/creator-code");
          await fireEvent.press(screen.getByRole("button", { name: "Apply" }));
        },
      },
      {
        name: "the promo code sheet holding an accepted code",
        over: [PROMO_SHEET],
        show: async () => {
          await press("Get my plan");
          await type("Promo code", "TESTMIKE");
          await press("Apply");
        },
      },
    ];

    it.each(
      ways.flatMap((way) =>
        overlays.map((overlay) => ({
          ...way,
          ...overlay,
          overlay: overlay.name,
          way: way.name,
        }))
      )
    )(
      "leaves only Welcome after $way, with $overlay open",
      async ({ left, over, show, toSummary, under }) => {
        await toSummary();
        await show();
        expect(openScreens()).toEqual([...under, SUMMARY, ...over]);

        // `until`, not `settle`: a code being checked never settles.
        await endSession();
        await until(() => openScreens().at(-1) === WELCOME);

        expect(openScreens()).toEqual(left);

        // Going back finds the signed-out tabs at most, which are Welcome.
        await act(async () => {
          router.back();
          await Promise.resolve();
        });
        await until(() => openScreens().at(-1) === WELCOME);

        expect(openScreens()).toEqual([WELCOME]);
      }
    );

    it.each(ways)(
      "opens the one set of tabs when they log in again after $name",
      async ({ toSummary }) => {
        await toSummary();
        await endSession();
        await settle(queryClient);
        await logInFromWelcome("apple");

        expect(openScreens()).toEqual([HOME]);
      }
    );
  });

  it("leaves only Welcome when the session ends on a failed save", async () => {
    signInAs(FAKE_USER_ID);
    answerUpToHeight();
    await launch();
    fakePublicApi.failNext("PUT /v1/profile", { status: 500 });
    await press("Continue");
    expect(openScreens()).toEqual([HOME, ...QUESTIONS, LANDING]);

    await endSession();
    await settle(queryClient);

    expect(openScreens()).toEqual([HOME, WELCOME]);
  });

  it("never sees the questions after skipping today's onboarding", async () => {
    markOnboardingSeen(FAKE_USER_ID);
    signInAs(FAKE_USER_ID);
    await launch();
    expect(openScreens()).toEqual([HOME]);

    await relaunch();
    expect(openScreens()).toEqual([HOME]);
  });

  it("isn't interrupted by a Profile that appears while answering", async () => {
    signInAs(FAKE_USER_ID);
    updateOnboardingDraft(FAKE_USER_ID, (current) =>
      withAnswer(current, "goal", "muscle-gain", { confirmed: true })
    );
    await launch();
    expect(openScreens()).toEqual([HOME, GOAL, "start/experience"]);

    // Created on another phone.
    backend.seedProfile(FAKE_USER_ID);
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: ["profile"] });
    });
    await settle(queryClient);

    expect(openScreens()).toEqual([HOME, GOAL, "start/experience"]);
    expect(readOnboardingDraft(FAKE_USER_ID)).not.toBeNull();
  });

  it("drops the answers once they leave the questions, a Profile there by then", async () => {
    signInAs(FAKE_USER_ID);
    updateOnboardingDraft(FAKE_USER_ID, (current) =>
      withAnswer(current, "goal", "muscle-gain", { confirmed: true })
    );
    await launch();

    // Created on another phone, with no goal.
    backend.seedProfile(FAKE_USER_ID);
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: ["profile"] });
    });
    await settle(queryClient);

    await goBack();
    expect(openScreens()).toEqual([HOME, GOAL]);
    expect(readOnboardingDraft(FAKE_USER_ID)).not.toBeNull();

    await goBack();
    expect(openScreens()).toEqual([HOME]);
    expect(readOnboardingDraft(FAKE_USER_ID)).toBeNull();

    await relaunch();
    expect(fills()).toBe(0);
    expect(profile()).toMatchObject({ goal: null });
  });

  it("never fills in later what they left Not Set in Edit Profile", async () => {
    signInAs(FAKE_USER_ID);
    updateOnboardingDraft(FAKE_USER_ID, (current) =>
      withAnswer(current, "goal", "muscle-gain", { confirmed: true })
    );
    await launch();
    await goBack();
    await goBack();
    expect(openScreens()).toEqual([HOME]);

    // Edit Profile creates the Profile, with no goal.
    backend.seedProfile(FAKE_USER_ID);
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: ["profile"] });
    });
    await settle(queryClient);
    expect(readOnboardingDraft(FAKE_USER_ID)).toBeNull();

    await relaunch();
    expect(openScreens()).toEqual([HOME]);
    expect(fills()).toBe(0);
    expect(profile()).toMatchObject({ goal: null });
  });

  it("still gets today's onboarding with the flag off", async () => {
    overrideNewOnboarding(false);
    signInAs(FAKE_USER_ID);
    await launch();

    expect(openScreens()).toEqual([HOME, "onboarding/index"]);
  });
});
