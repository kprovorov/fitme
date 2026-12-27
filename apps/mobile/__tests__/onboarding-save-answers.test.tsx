/**
 * Onboarding's answers saved to the new User's Profile after sign-up
 * (FIT-1330), behind the new onboarding's flag, on the real expo-router over
 * the fake Public API and the fake Clerk User: onboarding's landing reads
 * whether there is a Profile, saves the nine confirmed answers with their
 * units, deletes the draft and goes on to the summary (the Workout tab after
 * Skip), sending `Profile Filled` once. A failed read or save says so with Try Again (a rate limit
 * gives the wait), a failed read is never taken for no Profile, a save whose
 * answer was lost ends well on Try Again, a relaunch with the answers still
 * on the phone saves them (an existing Profile's empty answers:
 * `onboarding-log-in.test.tsx`), and another
 * User signing in meanwhile gets nothing. Today's onboarding never opens
 * after it. In English and Ukrainian.
 */
import type { MeasurementSystem } from "@fitme/core";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";
import { QueryClientProvider, QueryObserver } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import { act, fireEvent, screen } from "@testing-library/react-native";
import { router, Slot, Stack, useNavigationContainerRef } from "expo-router";
import { useEffect } from "react";
import { Text } from "react-native";

import AuthLayout from "~/app/auth/_layout";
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
import WeightQuestionScreen from "~/app/start/weight";
import Authenticated from "~/components/authenticated";
import { useOpenOnboarding } from "~/hooks/open-onboarding";
import { useProfileQuery } from "~/hooks/queries/profiles";
import { useLifetimeTotalsQuery } from "~/hooks/queries/workouts";
import { useScreenEvents } from "~/hooks/screen-events";
import { storage } from "~/lib/mmkv";
import { overrideNewOnboarding } from "~/lib/new-onboarding";
import { claimOnboarding, forgetOpenedOnboarding } from "~/lib/onboarding";
import {
  forgetOnboardingDraft,
  readOnboardingDraft,
  updateOnboardingDraft,
  withAnswer,
  withMeasurementSystem,
  withSkip,
} from "~/lib/onboarding-draft";
import type { OnboardingDraft } from "~/lib/onboarding-draft";
import { setDeviceLanguages } from "~/test-utils/device-locales";
import { sentAnalytics } from "~/test-utils/fake-analytics";
import { clerkModule, fakeClerk } from "~/test-utils/fake-clerk";
import { FAKE_USER_ID } from "~/test-utils/fake-identity";
import { backend, fakePublicApi } from "~/test-utils/fake-public-api";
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
const LANDING = "start/signed-in";
const SUMMARY = "start/summary/index";

/** What stays under the landing and the summary after signing up. */
const QUESTIONS_UNDER = [
  "start/index",
  "start/goal",
  "start/experience",
  "start/days",
  "start/length",
  "start/place",
  "start/gender",
  "start/age",
  "start/height",
  "start/weight",
];

const LANGUAGES = [
  {
    apple: "Continue with Apple",
    continue: "Continue",
    device: "en-US",
    getStarted: "Get started",
    loadError:
      "Couldn't load your profile. Please check your connection and try again.",
    name: "English",
    rateLimited: "Too many requests: please try again in 30 s.",
    saveError:
      "Couldn't save your profile. Please check your connection and try again.",
    saveRateLimited:
      "Couldn't save your profile. Too many requests: please try again in 30 s.",
    tryAgain: "Try Again",
    weight: "What’s your weight?",
  },
  {
    apple: "Продовжити з Apple",
    continue: "Продовжити",
    device: "uk-UA",
    getStarted: "Почати",
    loadError:
      "Не вдалося завантажити профіль. Перевірте з’єднання й спробуйте ще раз.",
    name: "Ukrainian",
    rateLimited: "Забагато запитів: спробуйте ще раз через 30 с.",
    saveError:
      "Не вдалося зберегти профіль. Перевірте з’єднання й спробуйте ще раз.",
    saveRateLimited:
      "Не вдалося зберегти профіль. Забагато запитів: спробуйте ще раз через 30 с.",
    tryAgain: "Спробувати ще раз",
    weight: "Яка ваша вага?",
  },
] as const;

type Language = (typeof LANGUAGES)[number];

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

const TodaysOnboardingStub = () => <Text>Today’s onboarding</Text>;
const LoginStub = () => <Text>Log In</Text>;

const Layout = () => {
  const container = useNavigationContainerRef();

  useScreenEvents();

  useEffect(() => {
    navigation = container;
  }, [container]);

  return (
    <QueryClientProvider client={queryClient}>
      <InAppLanguage>
        <Stack screenOptions={{ headerShown: false }} />
      </InAppLanguage>
    </QueryClientProvider>
  );
};

/** Opens the app at `path`, settled unless a request is held (`settles`). */
const launch = async (path = "/", { settles = true } = {}) => {
  queryClient = createTestQueryClient();
  await renderRouter(
    {
      "(tabs)/_layout": TabsStub,
      "(tabs)/index": HomeStub,
      _layout: Layout,
      "auth/_layout": AuthLayout,
      "auth/login": LoginStub,
      "onboarding/index": TodaysOnboardingStub,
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
      "start/signed-in": SignedInScreen,
      "start/summary/index": SummaryScreen,
      "start/weight": WeightQuestionScreen,
    },
    path
  );

  if (settles) {
    await settle(queryClient);
  }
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

const saves = () => fakePublicApi.count("PUT /v1/profile");

/**
 * Waits, a macrotask at a time, until `route` has been asked once: `settle`
 * can't, since the request is held and so never stops fetching.
 */
const untilAsked = async (
  route: "GET /v1/profile" | "PUT /v1/profile",
  ticks = 200
): Promise<void> => {
  if (fakePublicApi.count(route) > 0) {
    return;
  }

  if (ticks === 0) {
    throw new Error(`${route} never asked`);
  }

  await act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  });
  await untilAsked(route, ticks - 1);
};

const profileFilled = () =>
  sentAnalytics.events().filter(({ name }) => name === "Profile Filled");

/** Every question before weight confirmed, height in `system`'s units. */
const answerUpToHeight = (
  owner: string | null,
  system: MeasurementSystem = "metric",
  height = 178
) => {
  updateOnboardingDraft(owner, (current) => {
    let answered: OnboardingDraft = withAnswer(
      current,
      "goal",
      "strength-performance",
      {
        confirmed: true,
      }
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

/** All nine answers confirmed, in metric, as the User who signed up. */
const answerAll = (owner: string | null = FAKE_USER_ID) => {
  answerUpToHeight(owner);
  updateOnboardingDraft(owner, (current) =>
    withAnswer(current, "weight", 82.5, { confirmed: true })
  );
};

/** The User who just signed up, signed in. */
const signedUp = () => {
  fakeClerk.setUser({ id: FAKE_USER_ID });
  signInAs(FAKE_USER_ID);
};

const NINE_ANSWERS = {
  age: 31,
  experience_level: "intermediate",
  frequency: 4,
  gender: "male",
  goal: "strength-performance",
  height: 178,
  measurement_system: "metric",
  place: "home",
  weight: 82.5,
  workout_duration: 75,
};

beforeEach(() => {
  backend.reset();
  storage.remove(`onboarding.seen.${FAKE_USER_ID}`);
  signInAs(null);
  forgetOnboardingDraft();
  forgetOpenedOnboarding();
  overrideNewOnboarding(true);
});

describe.each(LANGUAGES)(
  "saving the answers in $name",
  (language: Language) => {
    beforeEach(() => {
      setDeviceLanguages([language.device]);
    });

    it("saves every answer after signing up, then the summary", async () => {
      answerUpToHeight(null);
      await launch();
      await press(language.getStarted);
      expect(
        screen.getByRole("heading", { name: language.weight })
      ).toBeTruthy();
      await press(language.continue);
      await press(language.apple);

      expect(signedInUserId()).toBe(FAKE_USER_ID);
      expect(backend.profile(FAKE_USER_ID)).toMatchObject({
        ...NINE_ANSWERS,
        weight: 80,
      });
      expect(saves()).toBe(1);
      expect(readOnboardingDraft(FAKE_USER_ID)).toBeNull();
      expect(openScreens()).toEqual([...QUESTIONS_UNDER, SUMMARY]);
      expect(screen.queryByText("Today’s onboarding")).toBeNull();
      expect(profileFilled()).toEqual([
        {
          name: "Profile Filled",
          properties: {
            age: 31,
            experience_level: "intermediate",
            frequency: 4,
            gender: "male",
            goal: "strength-performance",
            place: "home",
            weight_unit: "metric",
            workout_duration: 75,
          },
        },
      ]);
    });

    it("shows a failed read with Try Again, and never saves over it", async () => {
      signedUp();
      answerAll();
      fakePublicApi.failNext("GET /v1/profile", "network");
      await launch("/start/signed-in");

      expect(screen.getByText(language.loadError)).toBeTruthy();
      expect(saves()).toBe(0);
      expect(readOnboardingDraft(FAKE_USER_ID)).not.toBeNull();
      expect(openScreens()).toEqual([LANDING]);

      await press(language.tryAgain);

      expect(backend.profile(FAKE_USER_ID)).toMatchObject(NINE_ANSWERS);
      expect(saves()).toBe(1);
      expect(openScreens()).toEqual([SUMMARY]);
    });

    it("gives the wait for a rate-limited read", async () => {
      signedUp();
      answerAll();
      fakePublicApi.failNext("GET /v1/profile", { status: 429 });
      await launch("/start/signed-in");

      expect(screen.getByText(language.rateLimited)).toBeTruthy();
      expect(saves()).toBe(0);
    });

    it("keeps the draft through a failed save, and Try Again saves it once", async () => {
      signedUp();
      answerAll();
      fakePublicApi.failNext("PUT /v1/profile", { status: 500 });
      await launch("/start/signed-in");

      expect(screen.getByText(language.saveError)).toBeTruthy();
      expect(backend.profile(FAKE_USER_ID)).toBeUndefined();
      expect(readOnboardingDraft(FAKE_USER_ID)).not.toBeNull();
      expect(profileFilled()).toEqual([]);

      await press(language.tryAgain);

      expect(saves()).toBe(2);
      expect(backend.profile(FAKE_USER_ID)).toMatchObject(NINE_ANSWERS);
      expect(readOnboardingDraft(FAKE_USER_ID)).toBeNull();
      expect(profileFilled()).toHaveLength(1);
      expect(openScreens()).toEqual([SUMMARY]);
    });

    it("gives the wait for a rate-limited save", async () => {
      signedUp();
      answerAll();
      fakePublicApi.failNext("PUT /v1/profile", { status: 429 });
      await launch("/start/signed-in");

      expect(screen.getByText(language.saveRateLimited)).toBeTruthy();
      expect(readOnboardingDraft(FAKE_USER_ID)).not.toBeNull();
    });
  }
);

describe("saving the answers", () => {
  it("ends well on Try Again when the save's answer was lost", async () => {
    signedUp();
    answerAll();
    fakePublicApi.failNext("PUT /v1/profile", "lost");
    await launch("/start/signed-in");

    expect(
      screen.getByText(
        "Couldn't save your profile. Please check your connection and try again."
      )
    ).toBeTruthy();
    expect(backend.profile(FAKE_USER_ID)).toMatchObject(NINE_ANSWERS);

    expect(profileFilled()).toEqual([]);

    await press("Try Again");

    expect(saves()).toBe(1);
    expect(backend.profile(FAKE_USER_ID)).toMatchObject(NINE_ANSWERS);
    expect(readOnboardingDraft(FAKE_USER_ID)).toBeNull();
    expect(profileFilled()).toHaveLength(1);
    expect(openScreens()).toEqual([SUMMARY]);
    expect(screen.queryByText("Today’s onboarding")).toBeNull();
  });

  it("goes straight to the Workout tab for someone who skipped", async () => {
    signedUp();
    answerAll();
    updateOnboardingDraft(FAKE_USER_ID, (current) =>
      withSkip(current, "weight")
    );
    await launch("/start/signed-in");

    expect(backend.profile(FAKE_USER_ID)).toMatchObject(NINE_ANSWERS);
    expect(openScreens()).toEqual([HOME]);
  });

  it("finishes nothing when another Profile appeared after a failed save", async () => {
    signedUp();
    answerAll();
    fakePublicApi.failNext("PUT /v1/profile", { status: 500 });
    await launch("/start/signed-in");

    // Saved meanwhile on another phone, with other answers.
    backend.seedProfile(FAKE_USER_ID, {
      age: 44,
      experience_level: "advanced",
      frequency: 2,
      gender: "female",
      goal: "fat-loss",
      place: "gym",
      workout_duration: 30,
    });
    const before = { ...backend.profile(FAKE_USER_ID) };

    await press("Try Again");

    expect(saves()).toBe(1);
    expect(backend.profile(FAKE_USER_ID)).toEqual(before);
    expect(readOnboardingDraft(FAKE_USER_ID)).toBeNull();
    expect(profileFilled()).toEqual([]);
    expect(openScreens()).toEqual([HOME]);
  });

  it("holds the landing against going back while its save fails", async () => {
    signedUp();
    answerAll();
    fakePublicApi.failNext("PUT /v1/profile", { status: 500 });
    // The next launch: Home opens the landing over the Workout tab.
    await launch("/");
    expect(openScreens()).toEqual([HOME, LANDING]);

    await act(async () => {
      router.back();
      await Promise.resolve();
    });
    await settle(queryClient);

    expect(openScreens()).toEqual([HOME, LANDING]);
    expect(
      screen.getByText(
        "Couldn't save your profile. Please check your connection and try again."
      )
    ).toBeTruthy();

    await press("Try Again");

    expect(backend.profile(FAKE_USER_ID)).toMatchObject(NINE_ANSWERS);
    expect(openScreens()).toEqual([HOME, SUMMARY]);
  });

  it("saves the answers still on the phone at the next launch", async () => {
    signedUp();
    answerAll();
    // The app closed on a failed save: no Profile, the draft kept.
    await launch("/");

    expect(backend.profile(FAKE_USER_ID)).toMatchObject(NINE_ANSWERS);
    expect(saves()).toBe(1);
    expect(readOnboardingDraft(FAKE_USER_ID)).toBeNull();
    expect(openScreens()).toEqual([HOME, SUMMARY]);
    expect(sentAnalytics.screens()).toContain("/start/signed-in");
    expect(screen.queryByText("Today’s onboarding")).toBeNull();
    // Saved, onboarding is done with on this phone.
    forgetOpenedOnboarding();
    expect(claimOnboarding(FAKE_USER_ID)).toBe(false);
  });

  it("saves height and weight in the units they were answered in", async () => {
    signedUp();
    answerUpToHeight(FAKE_USER_ID, "us", 70);
    updateOnboardingDraft(FAKE_USER_ID, (current) =>
      withAnswer(current, "weight", 176, { confirmed: true })
    );
    await launch("/start/signed-in");

    expect(backend.profile(FAKE_USER_ID)).toMatchObject({
      height: 70,
      measurement_system: "us",
      weight: 176,
    });
    expect(profileFilled()[0]?.properties).toMatchObject({ weight_unit: "us" });
  });

  describe("with weights logged in kilograms before there was a Profile", () => {
    let unwatch: (() => void) | undefined;

    /** Follows the Lifetime totals, as a screen under onboarding does. */
    const watchTotals = async () => {
      const totals = new QueryObserver(
        queryClient,
        useLifetimeTotalsQuery.getOptions()
      );

      unwatch = totals.subscribe(() => undefined);
      await act(() => totals.refetch());

      return () => totals.getCurrentResult().data;
    };

    /** Opens the landing with us answers, its save held until it's resumed. */
    const launchHeld = async () => {
      signedUp();
      answerUpToHeight(FAKE_USER_ID, "us", 70);
      updateOnboardingDraft(FAKE_USER_ID, (current) =>
        withAnswer(current, "weight", 176, { confirmed: true })
      );
      const resume = fakePublicApi.pause("PUT /v1/profile");
      await launch("/start/signed-in", { settles: false });
      await untilAsked("PUT /v1/profile");

      return resume;
    };

    beforeEach(() => {
      backend.workouts.push({
        finished_at: "2026-12-01T09:30:00.000Z",
        id: "workout-1",
        plan_id: null,
        routine_id: null,
        routineName: "Leg Day",
        started_at: "2026-12-01T09:00:00.000Z",
      });
      backend.exercises.push({
        exercise_slug: "barbell-back-squat",
        id: "exercise-1",
        order: 1,
        workout_id: "workout-1",
      });
      backend.sets.push({
        id: "set-1",
        logged_at: "2026-12-01T09:10:00.000Z",
        order: 1,
        reps_completed: 4,
        reps_recommended: 4,
        rest_recommended: null,
        weight_completed: 50,
        weight_recommended: 50,
        workout_exercise_id: "exercise-1",
      });
    });

    afterEach(() => unwatch?.());

    it("reads them again in pounds once a us Profile is saved", async () => {
      const resume = await launchHeld();
      const totals = await watchTotals();
      expect(totals()).toMatchObject({
        data: { volume: 200 },
        weight_unit: "kg",
      });

      resume();
      await settle(queryClient);

      expect(openScreens()).toEqual([SUMMARY]);
      expect(totals()).toMatchObject({
        data: { volume: 440.92 },
        weight_unit: "lbs",
      });
    });

    it("reads them again when the save's answer was lost", async () => {
      fakePublicApi.failNext("PUT /v1/profile", "lost");
      const resume = await launchHeld();
      const totals = await watchTotals();

      resume();
      await settle(queryClient);
      await press("Try Again");

      expect(totals()).toMatchObject({
        data: { volume: 440.92 },
        weight_unit: "lbs",
      });
      expect(saves()).toBe(1);
      expect(openScreens()).toEqual([SUMMARY]);
    });
  });

  it("leaves out a training answer only picked, never confirmed", async () => {
    signedUp();
    answerAll();
    updateOnboardingDraft(FAKE_USER_ID, (current) => ({
      ...current,
      answers: {
        ...current.answers,
        place: { confirmed: null, picked: "gym" },
      },
    }));
    await launch("/start/signed-in");

    expect(backend.profile(FAKE_USER_ID)).toMatchObject({ place: null });
    expect(profileFilled()[0]?.properties).not.toHaveProperty("place");
  });

  it("saves nothing for another User who signs in during the read", async () => {
    signedUp();
    answerAll();
    const resume = fakePublicApi.pause("GET /v1/profile");
    await launch("/start/signed-in", { settles: false });
    await untilAsked("GET /v1/profile");

    await act(async () => {
      fakeClerk.setUser({ id: "user_other" });
      signInAs("user_other");
      resume();
      await Promise.resolve();
    });
    await settle(queryClient);

    expect(saves()).toBe(0);
    expect(profileFilled()).toEqual([]);
    expect(readOnboardingDraft("user_other")).toBeNull();
    // Their own run, with nothing of theirs to save: the Workout tab, where
    // the questions open for them, since they have no Profile.
    expect(openScreens()).toEqual([HOME, "start/goal"]);
  });

  it("sends nothing and goes nowhere for someone who signed out during the save", async () => {
    signedUp();
    answerAll();
    const resume = fakePublicApi.pause("PUT /v1/profile");
    await launch("/start/signed-in", { settles: false });
    await untilAsked("PUT /v1/profile");

    await act(async () => {
      signInAs(null);
      resume();
      await Promise.resolve();
    });
    await settle(queryClient);

    expect(profileFilled()).toEqual([]);
    expect(openScreens()).not.toContain(HOME);
  });

  it("asks the rest when the answers don't make a whole Profile", async () => {
    signedUp();
    updateOnboardingDraft(FAKE_USER_ID, (current) =>
      withAnswer(current, "goal", "strength-performance", { confirmed: true })
    );
    await launch("/start/signed-in");

    expect(saves()).toBe(0);
    expect(openScreens()).toEqual([HOME, "start/goal", "start/experience"]);
  });
});
