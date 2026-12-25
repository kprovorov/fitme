/**
 * The new onboarding's account step (FIT-1329), behind its flag, on the real
 * expo-router over the fake Clerk User and its sign-up (`fake-sign-up.ts`):
 * Continue on weight opens "Let's create your account", whose Apple, Google
 * and email each sign up and land once in onboarding's one landing
 * (`/start/signed-in`), which saves the answers (FIT-1330) and goes on to
 * the summary, whose Get my plan asks for a promo code (FIT-1333) and then
 * opens the Workout tab with nothing left under it. A cancelled or failed
 * sign-up stays on the account step with the answers kept, back returns to weight,
 * the code survives leaving the app, and the Terms and the privacy policy
 * open. Signing up outside onboarding still goes straight to the Workout
 * tab. In English and Ukrainian.
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { QueryClientProvider } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import { act, fireEvent, screen } from "@testing-library/react-native";
import {
  router,
  Slot,
  Stack,
  useNavigationContainerRef,
  usePathname,
} from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { useEffect } from "react";
import { AppState, Platform, Text } from "react-native";
import type { AppStateStatus } from "react-native";

import AuthLayout from "~/app/auth/_layout";
import AuthWelcomeScreen from "~/app/auth/index";
import RegisterScreen from "~/app/auth/register";
import VerifyCodeScreen from "~/app/auth/verify-code";
import ProfileSavedSheet from "~/app/profile-saved";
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
import SummaryScreen from "~/app/start/summary/index";
import OnboardingPromoCodeSheet from "~/app/start/summary/promo-code";
import WeightQuestionScreen from "~/app/start/weight";
import Authenticated from "~/components/authenticated";
import { useScreenEvents } from "~/hooks/screen-events";
import { overrideNewOnboarding } from "~/lib/new-onboarding";
import {
  confirmedOnboardingAnswers,
  forgetOnboardingDraft,
  readOnboardingDraft,
  updateOnboardingDraft,
  withAnswer,
  withMeasurementSystem,
} from "~/lib/onboarding-draft";
import { setDeviceLanguages } from "~/test-utils/device-locales";
import { sentAnalytics } from "~/test-utils/fake-analytics";
import { FAKE_VERIFICATION_CODE, fakeClerk } from "~/test-utils/fake-clerk";
import { FAKE_USER_ID } from "~/test-utils/fake-identity";
import { backend } from "~/test-utils/fake-public-api";
import { fakeSignUp, SOCIAL_EMAILS } from "~/test-utils/fake-sign-up";
import { InAppLanguage } from "~/test-utils/in-app-language";
import { createTestQueryClient, settle } from "~/test-utils/query-client";
import { renderRouter } from "~/test-utils/render-router";
import { signedInUserId, signInAs } from "~/test-utils/signed-in-user";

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

const openBrowserAsync = jest.mocked(WebBrowser.openBrowserAsync);

const HOME = "(tabs)/index";
const PROFILE_SAVED = "profile-saved";
const WELCOME = "start/index";
const WEIGHT = "start/weight";
const ACCOUNT = "start/account";
const LANDING = "start/signed-in";
const SUMMARY = "start/summary/index";
const PROMO_CODE = "start/summary/promo-code";

const NEW_EMAIL = "new@example.com";

const LANGUAGES = [
  {
    apple: "Continue with Apple",
    code: "Code",
    continue: "Continue",
    createAccount: "Create Account",
    description: "It keeps your answers and your workouts safe.",
    device: "en-US",
    email: "Email",
    emailButton: "Continue with Email",
    google: "Continue with Google",
    name: "English",
    nameField: "Name",
    password: "Password",
    privacy: "Privacy Policy.",
    terms: "Terms of Service",
    title: "Let’s create your account",
    weight: "What’s your weight?",
  },
  {
    apple: "Продовжити з Apple",
    code: "Код",
    continue: "Продовжити",
    createAccount: "Створити акаунт",
    description: "Він зберігає ваші відповіді й тренування.",
    device: "uk-UA",
    email: "Ел. пошта",
    emailButton: "Продовжити з ел. поштою",
    google: "Продовжити з Google",
    name: "Ukrainian",
    nameField: "Ім’я",
    password: "Пароль",
    privacy: "Політикою конфіденційності Fitme.",
    terms: "Умовами використання",
    title: "Створімо ваш акаунт",
    weight: "Яка ваша вага?",
  },
] as const;

type Language = (typeof LANGUAGES)[number];

const [ENGLISH] = LANGUAGES;

let queryClient: QueryClient;
let navigation: ReturnType<typeof useNavigationContainerRef>;
let pathname: string;

const TabsStub = () => (
  <Authenticated>
    <Slot />
  </Authenticated>
);

const HomeStub = () => <Text>Workout tab</Text>;
const LoginStub = () => <Text>Log In</Text>;
const ProfileStub = () => <Text>Profile</Text>;

/** Onboarding's landing, held there so a test sees who reached it. */
const LandingStub = () => <Text>Landing</Text>;

const Layout = () => {
  const container = useNavigationContainerRef();
  const shown = usePathname();

  useScreenEvents();

  useEffect(() => {
    navigation = container;
    pathname = shown;
  }, [container, shown]);

  return (
    <QueryClientProvider client={queryClient}>
      <InAppLanguage>
        <Stack screenOptions={{ headerShown: false }} />
      </InAppLanguage>
    </QueryClientProvider>
  );
};

/**
 * Launches the app signed out, with the real landing (which goes on to the
 * Workout tab) or one that stays (`hold`).
 */
const launch = async ({ hold = true } = {}) => {
  queryClient = createTestQueryClient();
  await renderRouter(
    {
      "(tabs)/_layout": TabsStub,
      "(tabs)/index": HomeStub,
      _layout: Layout,
      "auth/_layout": AuthLayout,
      "auth/index": AuthWelcomeScreen,
      "auth/login": LoginStub,
      "auth/register": RegisterScreen,
      "auth/verify-code": VerifyCodeScreen,
      profile: ProfileStub,
      "profile-saved": ProfileSavedSheet,
      "start/_layout": StartLayout,
      "start/account": AccountScreen,
      "start/age": AgeQuestionScreen,
      "start/days": DaysQuestionScreen,
      "start/experience": ExperienceQuestionScreen,
      "start/gender": GenderQuestionScreen,
      "start/goal": GoalQuestionScreen,
      "start/height": HeightQuestionScreen,
      "start/index": WelcomeScreen,
      "start/length": LengthQuestionScreen,
      "start/place": PlaceQuestionScreen,
      "start/signed-in": hold ? LandingStub : SignedInScreen,
      "start/summary/index": SummaryScreen,
      "start/summary/promo-code": OnboardingPromoCodeSheet,
      "start/weight": WeightQuestionScreen,
    },
    "/"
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

const press = async (name: string | RegExp) => {
  await fireEvent.press(screen.getByRole("button", { name }));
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

/** How often onboarding's landing was opened (its screen events). */
const landings = () =>
  sentAnalytics.screens().filter((name) => name === "/start/signed-in").length;

const draft = () => readOnboardingDraft(null);

const confirmed = () => {
  const current = draft();

  return current && confirmedOnboardingAnswers(current);
};

/** Every question before weight confirmed, in metric. */
const answeredUpToHeight = () => {
  updateOnboardingDraft(null, (current) => {
    let answered = withAnswer(current, "goal", "muscle-gain", {
      confirmed: true,
    });

    answered = withAnswer(answered, "experience_level", "intermediate", {
      confirmed: true,
    });
    answered = withAnswer(answered, "frequency", 4, { confirmed: true });
    answered = withAnswer(answered, "workout_duration", 60, {
      confirmed: true,
    });
    answered = withAnswer(answered, "place", "gym", { confirmed: true });
    answered = withAnswer(answered, "gender", "male", { confirmed: true });
    answered = withAnswer(answered, "age", 28, { confirmed: true });
    answered = withMeasurementSystem(answered, "metric");

    return withAnswer(answered, "height", 178, { confirmed: true });
  });
};

/** Every one of the nine answers, as the draft confirms them. */
const ALL_ANSWERS = {
  age: 28,
  experience_level: "intermediate",
  frequency: 4,
  gender: "male",
  goal: "muscle-gain",
  height: 178,
  place: "gym",
  weight: 80,
  workout_duration: 60,
};

/**
 * Opens onboarding from Get started (it goes on from weight) and confirms
 * weight, which opens the account step.
 */
const toAccount = async (language: Language = ENGLISH, hold = true) => {
  answeredUpToHeight();
  await launch({ hold });
  await press(/^(Get started|Почати)$/u);
  expect(screen.getByRole("heading", { name: language.weight })).toBeTruthy();
  await press(language.continue);
};

/** Fills Sign Up in and submits it. */
const submitSignUp = async (language: Language, email = NEW_EMAIL) => {
  await type(language.nameField, "Tony Stark");
  await type(language.email, email);
  await type(language.password, "correct-horse");
  await press(language.createAccount);
};

const typeCode = (language: Language, code = FAKE_VERIFICATION_CODE) =>
  type(language.code, code);

/** The app going to the background and back, as reading an email does. */
const leaveAppAndComeBack = async () => {
  const listeners = jest.mocked(AppState.addEventListener).mock.calls;

  await act(async () => {
    for (const state of ["background", "active"] as AppStateStatus[]) {
      for (const [event, listener] of listeners) {
        if (event === "change") {
          (listener as (next: AppStateStatus) => void)(state);
        }
      }
    }

    await Promise.resolve();
  });
  await settle(queryClient);
};

const platform = Platform.OS;

beforeEach(() => {
  Platform.OS = platform;
  backend.reset();
  signInAs(null);
  forgetOnboardingDraft();
  overrideNewOnboarding(true);
  openBrowserAsync.mockResolvedValue({ type: "dismiss" } as never);
  jest.spyOn(AppState, "addEventListener");
});

describe.each(LANGUAGES)("the account step in $name", (language) => {
  beforeEach(() => {
    setDeviceLanguages([language.device]);
  });

  it("opens after weight, with Apple, Google and email", async () => {
    await toAccount(language);

    expect(pathname).toBe("/start/account");
    expect(openScreens().slice(-2)).toEqual([WEIGHT, ACCOUNT]);
    expect(screen.getByRole("heading", { name: language.title })).toBeTruthy();
    expect(screen.getByText(language.description)).toBeTruthy();
    expect(screen.getByRole("button", { name: language.apple })).toBeTruthy();
    expect(screen.getByRole("button", { name: language.google })).toBeTruthy();
    expect(
      screen.getByRole("button", { name: language.emailButton })
    ).toBeTruthy();
    expect(sentAnalytics.screens()).toContain("/start/account");
  });

  it("signs up with email and the emailed code, landing once", async () => {
    await toAccount(language);
    await press(language.emailButton);

    expect(pathname).toBe("/auth/register");
    expect(openScreens().slice(-2)).toEqual([ACCOUNT, "auth/register"]);

    await submitSignUp(language);

    expect(pathname).toBe("/auth/verify-code");

    await typeCode(language);

    expect(signedInUserId()).toBe(FAKE_USER_ID);
    expect(fakeClerk.emailAddresses).toEqual([NEW_EMAIL]);
    expect(openScreens()).toEqual([
      WELCOME,
      "start/goal",
      "start/experience",
      "start/days",
      "start/length",
      "start/place",
      "start/gender",
      "start/age",
      "start/height",
      WEIGHT,
      LANDING,
    ]);
    expect(openScreens()).not.toContain(ACCOUNT);
    expect(openScreens().some((route) => route.startsWith("auth/"))).toBe(
      false
    );
    expect(landings()).toBe(1);
    expect(sentAnalytics.events().map(({ name }) => name)).toEqual([
      "User Registered",
    ]);
  });

  it("signs up with Apple, landing once", async () => {
    await toAccount(language);
    await press(language.apple);

    expect(fakeSignUp.calls).toContainEqual({ method: "apple" });
    expect(fakeClerk.emailAddresses).toEqual([SOCIAL_EMAILS.apple]);
    expect(openScreens().at(-1)).toBe(LANDING);
    expect(openScreens()).not.toContain(ACCOUNT);
    expect(landings()).toBe(1);
  });

  it("signs up with Google, landing once", async () => {
    await toAccount(language);
    await press(language.google);

    expect(fakeClerk.emailAddresses).toEqual([SOCIAL_EMAILS.google]);
    expect(openScreens().at(-1)).toBe(LANDING);
    expect(landings()).toBe(1);
  });

  it("stays with every answer kept when the User backs out of Apple", async () => {
    await toAccount(language);
    const answers = confirmed();
    fakeSignUp.nextSocial("apple", "cancel");
    await press(language.apple);

    expect(pathname).toBe("/start/account");
    expect(signedInUserId()).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(confirmed()).toEqual(answers);
    expect(answers).toEqual(expect.objectContaining(ALL_ANSWERS));
    expect(landings()).toBe(0);
  });

  it("opens the Terms and the privacy policy", async () => {
    await toAccount(language);

    await fireEvent.press(screen.getByRole("link", { name: language.terms }));
    expect(openBrowserAsync).toHaveBeenLastCalledWith(
      "https://fitmeproject.com/terms",
      expect.anything()
    );

    await fireEvent.press(screen.getByRole("link", { name: language.privacy }));
    expect(openBrowserAsync).toHaveBeenLastCalledWith(
      "https://fitmeproject.com/privacy",
      expect.anything()
    );
    expect(pathname).toBe("/start/account");
  });
});

describe("the account step", () => {
  it("shows a failed Apple sign-up's error, and Google then signs up", async () => {
    await toAccount();
    fakeSignUp.nextSocial("apple", { failure: "network" });
    await press("Continue with Apple");

    expect(pathname).toBe("/start/account");
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Check your connection and try again."
    );
    expect(draft()?.answers.weight?.confirmed).toBe(80);

    await press("Continue with Google");

    expect(openScreens().at(-1)).toBe(LANDING);
    expect(landings()).toBe(1);
  });

  it("returns to the account step with the answers from a refused email sign-up", async () => {
    await toAccount();
    await press("Continue with Email");
    // The fake User's own address: Clerk refuses it as taken.
    await submitSignUp(ENGLISH, "tony@example.com");

    expect(pathname).toBe("/auth/register");
    expect(screen.getByRole("alert")).toHaveTextContent(
      "That email address is taken. Please try another."
    );

    await goBack();

    expect(pathname).toBe("/start/account");
    expect(signedInUserId()).toBeNull();
    expect(confirmed()).toEqual(expect.objectContaining(ALL_ANSWERS));
  });

  it("keeps the code screen on a wrong code", async () => {
    await toAccount();
    await press("Continue with Email");
    await submitSignUp(ENGLISH);
    await typeCode(ENGLISH, "000000");

    expect(pathname).toBe("/auth/verify-code");
    expect(screen.getByTestId("verify-code-error")).toHaveTextContent(
      "Incorrect code"
    );
    expect(landings()).toBe(0);
  });

  it("goes back to the weight question with its answer", async () => {
    await toAccount();
    await goBack();

    expect(pathname).toBe("/start/weight");
    expect(
      screen.getByTestId("weight-wheel").props.accessibilityValue.now
    ).toBe(80);
  });

  it("goes on with the code after leaving the app to read it", async () => {
    await toAccount();
    await press("Continue with Email");
    await submitSignUp(ENGLISH);
    await leaveAppAndComeBack();

    expect(pathname).toBe("/auth/verify-code");
    expect(screen.getByText(/new@example\.com/u)).toBeTruthy();

    await typeCode(ENGLISH);

    expect(openScreens().at(-1)).toBe(LANDING);
    expect(landings()).toBe(1);
  });

  it("lands once from Apple on Sign Up, opened from the account step", async () => {
    await toAccount();
    await press("Continue with Email");
    await press("Continue with Apple");

    expect(openScreens().at(-1)).toBe(LANDING);
    expect(openScreens().some((route) => route.startsWith("auth/"))).toBe(
      false
    );
    expect(landings()).toBe(1);
  });

  it("lands once from Google with its email still to confirm", async () => {
    await toAccount();
    fakeSignUp.nextSocial("google", "email-code");
    await press("Continue with Google");

    expect(pathname).toBe("/auth/verify-code");

    await typeCode(ENGLISH);

    expect(fakeClerk.emailAddresses).toEqual([SOCIAL_EMAILS.google]);
    expect(openScreens().at(-1)).toBe(LANDING);
    expect(landings()).toBe(1);
  });

  it("offers only Google and email on Android", async () => {
    Platform.OS = "android";
    await toAccount();

    expect(
      screen.queryByRole("button", { name: "Continue with Apple" })
    ).toBeNull();
    expect(
      screen.getByRole("button", { name: "Continue with Google" })
    ).toBeTruthy();
  });

  it("goes on to the summary from the landing, then the Workout tab with nothing under it", async () => {
    await toAccount(ENGLISH, false);
    await press("Continue with Apple");

    expect(openScreens().slice(-2)).toEqual([WEIGHT, SUMMARY]);

    await press("Get my plan");

    expect(openScreens().slice(-2)).toEqual([SUMMARY, PROMO_CODE]);

    await press("Continue without a code");

    expect(openScreens()).toEqual([HOME, PROFILE_SAVED]);
    expect(landings()).toBe(1);
  });

  it("goes on to the summary through email, then the Workout tab with nothing under it", async () => {
    await toAccount(ENGLISH, false);
    await press("Continue with Email");
    await submitSignUp(ENGLISH);
    await typeCode(ENGLISH);

    expect(openScreens().slice(-2)).toEqual([WEIGHT, SUMMARY]);

    await press("Get my plan");

    expect(openScreens().slice(-2)).toEqual([SUMMARY, PROMO_CODE]);

    await press("Continue without a code");

    expect(openScreens()).toEqual([HOME, PROFILE_SAVED]);
    expect(landings()).toBe(1);
  });

  it("leaves the one set of tabs a log-out left underneath", async () => {
    fakeClerk.setUser({ id: FAKE_USER_ID });
    signInAs(FAKE_USER_ID);
    backend.seedProfile(FAKE_USER_ID, {});
    answeredUpToHeight();
    await launch({ hold: false });
    expect(openScreens()).toEqual([HOME]);

    // Logging out from Profile, over the tabs: they stay under the new
    // Welcome.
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

    await press("Get started");
    await press("Continue");
    await press("Continue with Apple");

    expect(openScreens()).toEqual([HOME]);
    expect(landings()).toBe(1);
  });

  it("lands a User already signed in when it opens", async () => {
    answeredUpToHeight();
    await launch();
    await press("Get started");
    await act(async () => {
      fakeClerk.setUser({ id: FAKE_USER_ID });
      signInAs(FAKE_USER_ID);
      await Promise.resolve();
    });
    await settle(queryClient);
    await press("Continue");

    expect(openScreens().at(-1)).toBe(LANDING);
    expect(openScreens()).not.toContain(ACCOUNT);
    expect(landings()).toBe(1);
  });
});

describe("signing up outside onboarding", () => {
  it("goes straight to the Workout tab from today's Welcome, flag off", async () => {
    overrideNewOnboarding(false);
    await launch();
    await press("Continue with Email");
    await submitSignUp(ENGLISH);
    await typeCode(ENGLISH);

    expect(openScreens()).toEqual([HOME]);
    expect(landings()).toBe(0);
  });

  it("goes straight to the Workout tab with Apple on today's Welcome, flag off", async () => {
    overrideNewOnboarding(false);
    await launch();
    await press("Continue with Apple");

    expect(openScreens()).toEqual([HOME]);
    expect(landings()).toBe(0);
  });

  it("goes straight to the Workout tab from Sign Up opened outside onboarding", async () => {
    await launch();
    await act(async () => {
      router.push("/auth/register");
      await Promise.resolve();
    });
    await settle(queryClient);
    await submitSignUp(ENGLISH);
    await typeCode(ENGLISH);

    expect(openScreens()).toEqual([HOME]);
    expect(landings()).toBe(0);
  });
});
