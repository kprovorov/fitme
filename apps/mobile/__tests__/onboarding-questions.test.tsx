/**
 * The new onboarding's questions for goal, experience, place and gender
 * (FIT-1320), for days a week and workout length (FIT-1324), and the nine
 * end to end with age, height and weight (FIT-1328), behind its
 * flag, on the real expo-router over the fake Clerk User: Get started opens
 * the first one after the intro, each is picked and confirmed with
 * Continue, back shows what was picked, a restart keeps the answers and Get
 * started goes on from the first one not confirmed. The answers go into the
 * onboarding draft, and each question sends its own screen event with no
 * answer in it. In English and Ukrainian.
 */
// Gesture Handler's own stand-ins for its native module, before it loads:
// the intro's screens swipe.
import "react-native-gesture-handler/jestSetup";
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
import { useEffect } from "react";
import { Text } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";

import AuthLayout from "~/app/auth/_layout";
import StartLayout from "~/app/start/_layout";
import AgeQuestionScreen from "~/app/start/age";
import DaysQuestionScreen from "~/app/start/days";
import ExperienceQuestionScreen from "~/app/start/experience";
import GenderQuestionScreen from "~/app/start/gender";
import GoalQuestionScreen from "~/app/start/goal";
import HeightQuestionScreen from "~/app/start/height";
import WelcomeScreen from "~/app/start/index";
import ArnoldIntroScreen from "~/app/start/intro/arnold";
import PlanBuilderIntroScreen from "~/app/start/intro/plan-builder";
import TrackingIntroScreen from "~/app/start/intro/tracking";
import LengthQuestionScreen from "~/app/start/length";
import PlaceQuestionScreen from "~/app/start/place";
import WeightQuestionScreen from "~/app/start/weight";
import Authenticated from "~/components/authenticated";
import { useScreenEvents } from "~/hooks/screen-events";
import { overrideNewOnboarding } from "~/lib/new-onboarding";
import {
  confirmedOnboardingAnswers,
  forgetOnboardingDraft,
  readOnboardingDraft,
} from "~/lib/onboarding-draft";
import { setDeviceLanguages } from "~/test-utils/device-locales";
import { sentAnalytics } from "~/test-utils/fake-analytics";
import { fakeClerk } from "~/test-utils/fake-clerk";
import { FAKE_USER_ID } from "~/test-utils/fake-public-api";
import { InAppLanguage } from "~/test-utils/in-app-language";
import { createTestQueryClient, settle } from "~/test-utils/query-client";
import { renderRouter } from "~/test-utils/render-router";
import { signInAs } from "~/test-utils/signed-in-user";

// The real router; only a screen's native header is drawn, as plain views,
// so the progress in it can be read.
jest.mock("expo-router", () => {
  const actual =
    jest.requireActual<typeof import("expo-router")>("expo-router");

  const { createElement } = jest.requireActual<typeof import("react")>("react");

  const { StackScreenStub } = jest.requireActual<
    typeof import("~/test-utils/router-stub")
  >("~/test-utils/router-stub");

  const TestStack = (props: Parameters<typeof actual.Stack>[0]) =>
    createElement(actual.Stack, props);

  TestStack.Screen = StackScreenStub;

  return { ...actual, Stack: TestStack };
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

jest.mock("~/components/ui/button", () =>
  jest.requireActual("~/test-utils/button-stub")
);

jest.mock("~/components/ui/picker", () =>
  jest.requireActual("~/test-utils/picker-stub")
);

// The SwiftUI slider can't mount under Jest: an adjustable View carrying its
// range, step, value and spoken label and value, whose `valueChange` event
// is a slide.
jest.mock("~/components/ui/slider", () => {
  const { View: MockView } =
    jest.requireActual<typeof import("react-native")>("react-native");

  return {
    Slider: ({
      accessibilityLabel,
      accessibilityValue,
      max,
      min,
      onValueChange,
      step,
      testID,
      value,
    }: {
      accessibilityLabel: string;
      accessibilityValue: string;
      max: number;
      min: number;
      onValueChange: (value: number) => void;
      step: number;
      testID: string;
      value: number;
    }) => (
      <MockView
        accessibilityHint={`step ${step}`}
        accessibilityLabel={accessibilityLabel}
        accessibilityRole="adjustable"
        accessibilityValue={{ max, min, now: value, text: accessibilityValue }}
        // @ts-expect-error -- fired by fireEvent(…, "valueChange", value)
        onValueChange={onValueChange}
        testID={testID}
      />
    ),
  };
});

const HOME = "(tabs)/index";
const WELCOME = "start/index";
const GOAL = "start/goal";
const EXPERIENCE = "start/experience";
const DAYS = "start/days";
const LENGTH = "start/length";
const PLACE = "start/place";
const GENDER = "start/gender";
const AGE = "start/age";
const HEIGHT = "start/height";
const WEIGHT = "start/weight";

const INTRO = [
  "start/intro/tracking",
  "start/intro/plan-builder",
  "start/intro/arnold",
];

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
const RegisterStub = () => <Text>Sign Up</Text>;

const Layout = () => {
  const container = useNavigationContainerRef();
  const shown = usePathname();

  useScreenEvents();

  useEffect(() => {
    navigation = container;
    pathname = shown;
  }, [container, shown]);

  return (
    <GestureHandlerRootView>
      <QueryClientProvider client={queryClient}>
        <InAppLanguage>
          <Stack screenOptions={{ headerShown: false }} />
        </InAppLanguage>
      </QueryClientProvider>
    </GestureHandlerRootView>
  );
};

/** Launches the app, signed out unless a test signed someone in first. */
const launch = async () => {
  queryClient = createTestQueryClient();
  await renderRouter(
    {
      "(tabs)/_layout": TabsStub,
      "(tabs)/index": HomeStub,
      _layout: Layout,
      "auth/_layout": AuthLayout,
      "auth/index": WelcomeScreen,
      "auth/login": LoginStub,
      "auth/register": RegisterStub,
      "start/_layout": StartLayout,
      "start/age": AgeQuestionScreen,
      "start/days": DaysQuestionScreen,
      "start/experience": ExperienceQuestionScreen,
      "start/gender": GenderQuestionScreen,
      "start/goal": GoalQuestionScreen,
      "start/height": HeightQuestionScreen,
      "start/index": WelcomeScreen,
      "start/intro/arnold": ArnoldIntroScreen,
      "start/intro/plan-builder": PlanBuilderIntroScreen,
      "start/intro/tracking": TrackingIntroScreen,
      "start/length": LengthQuestionScreen,
      "start/place": PlaceQuestionScreen,
      "start/weight": WeightQuestionScreen,
    },
    "/"
  );
  await settle(queryClient);
};

const change = async (run: () => void) => {
  await act(async () => {
    run();
    await Promise.resolve();
  });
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

const pick = async (name: string | RegExp) => {
  await fireEvent.press(screen.getByRole("radio", { name }));
  await settle(queryClient);
};

const goBack = () => change(() => router.back());

const continueButton = () => screen.getByRole("button", { name: "Continue" });

const isChecked = (name: string | RegExp) =>
  screen.getByRole("radio", { name }).props.accessibilityState?.checked;

/**
 * Get started, then on through the intro to the questions, as a User with no
 * answers yet goes (`onboarding-intro.test.tsx` covers the intro itself).
 */
const getStarted = async (label = "Get started") => {
  await press(label);

  while (pathname.startsWith("/start/intro/")) {
    // oxlint-disable-next-line no-await-in-loop -- each Continue opens the next screen.
    await press(/^(?:Continue|Продовжити)$/u);
  }
};

/** Answers the nine questions as a User would, from Get started. */
const answerAll = async () => {
  await getStarted();
  await pick("Gain Muscle");
  await press("Continue");
  await pick(/^Intermediate/u);
  await press("Continue");
  await press("Continue");
  await press("Continue");
  await pick(/^Gym/u);
  await press("Continue");
  await pick("Female");
  await press("Continue");
  await press("Continue");
  await press("Continue");
  await press("Continue");
};

beforeEach(() => {
  signInAs(null);
  forgetOnboardingDraft();
  overrideNewOnboarding(true);
});

describe("the questions", () => {
  it("opens the goal question from Get started, with nothing picked", async () => {
    await launch();
    await getStarted();

    expect(pathname).toBe("/start/goal");
    expect(
      screen.getByRole("heading", { name: "What’s your main goal?" })
    ).toBeTruthy();
    expect(screen.getByText("Arnold builds your plan around it.")).toBeTruthy();
    expect(screen.getAllByRole("radio")).toHaveLength(5);
    expect(
      screen
        .getAllByRole("radio")
        .map((radio) => radio.props.accessibilityState?.checked)
    ).toEqual([false, false, false, false, false]);
  });

  it("keeps Continue off, saying why, until something is picked", async () => {
    await launch();
    await getStarted();

    expect(continueButton()).toBeDisabled();
    expect(continueButton().props.accessibilityHint).toBe(
      "Pick an answer to continue."
    );

    await press("Continue");
    expect(pathname).toBe("/start/goal");

    await pick("Lose Weight");

    expect(isChecked("Lose Weight")).toBe(true);
    expect(continueButton()).toBeEnabled();
    expect(continueButton().props.accessibilityHint).toBeUndefined();
  });

  it("reads the progress, counting all nine questions", async () => {
    await launch();
    await getStarted();
    expect(screen.getByLabelText("Question 1 of 9")).toBeTruthy();
    expect(screen.getByText("1/9")).toBeTruthy();

    await pick("Gain Muscle");
    await press("Continue");
    expect(screen.getByLabelText("Question 2 of 9")).toBeTruthy();

    await pick(/^Beginner/u);
    await press("Continue");
    expect(screen.getByLabelText("Question 3 of 9")).toBeTruthy();

    await press("Continue");
    expect(screen.getByLabelText("Question 4 of 9")).toBeTruthy();

    await press("Continue");
    expect(screen.getByLabelText("Question 5 of 9")).toBeTruthy();

    await pick(/^Home/u);
    await press("Continue");
    expect(screen.getByLabelText("Question 6 of 9")).toBeTruthy();
  });

  it("reads each option with its line", async () => {
    await launch();
    await getStarted();
    await pick("Gain Muscle");
    await press("Continue");

    expect(
      screen.getByRole("radio", { name: "Beginner, 0-6 mo experience" })
    ).toBeTruthy();

    await pick(/^Advanced/u);
    await press("Continue");
    await press("Continue");
    await press("Continue");

    expect(
      screen.getByRole("radio", {
        name: "Gym, Machines, barbells and dumbbells",
      })
    ).toBeTruthy();
  });

  it("goes through the nine, then on to sign-up, confirming each answer", async () => {
    await launch();
    await answerAll();

    expect(pathname).toBe("/auth/register");
    expect(openScreens()).toEqual([
      WELCOME,
      ...INTRO,
      GOAL,
      EXPERIENCE,
      DAYS,
      LENGTH,
      PLACE,
      GENDER,
      AGE,
      HEIGHT,
      WEIGHT,
      "auth/register",
    ]);
    const draft = readOnboardingDraft(null);

    expect(draft && confirmedOnboardingAnswers(draft)).toEqual(
      expect.objectContaining({
        age: 28,
        experience_level: "intermediate",
        frequency: 4,
        gender: "female",
        goal: "muscle-gain",
        place: "gym",
        workout_duration: 60,
      })
    );
  });

  it("opens the next question once for a double tap on Continue", async () => {
    await launch();
    await getStarted();
    await pick("Gain Muscle");

    const button = continueButton();
    // Both taps land before the first push has rendered, in one act: two
    // overlapping ones would leave React's act state broken for later tests.
    await act(async () => {
      void fireEvent.press(button);
      void fireEvent.press(button);
      await Promise.resolve();
    });
    await settle(queryClient);

    expect(openScreens()).toEqual([WELCOME, ...INTRO, GOAL, EXPERIENCE]);
  });

  it("opens the intro once for a double tap on Get started", async () => {
    await launch();

    const button = screen.getByRole("button", { name: "Get started" });
    // Both taps land before the first push has rendered, in one act: two
    // overlapping ones would leave React's act state broken for later tests.
    await act(async () => {
      void fireEvent.press(button);
      void fireEvent.press(button);
      await Promise.resolve();
    });
    await settle(queryClient);

    expect(openScreens()).toEqual([WELCOME, INTRO[0]]);
  });

  it("keeps a pick unconfirmed until Continue", async () => {
    await launch();
    await getStarted();
    await pick("Recomposition");

    expect(readOnboardingDraft(null)?.answers.goal).toEqual({
      confirmed: null,
      picked: "recomposition",
    });

    await press("Continue");

    expect(readOnboardingDraft(null)?.answers.goal).toEqual({
      confirmed: "recomposition",
      picked: "recomposition",
    });
  });

  it("goes back to the question before with its answer still picked", async () => {
    await launch();
    await getStarted();
    await pick("Strength & Performance");
    await press("Continue");
    await pick(/^Advanced/u);
    await press("Continue");

    await goBack();
    expect(pathname).toBe("/start/experience");
    expect(isChecked(/^Advanced/u)).toBe(true);

    await goBack();
    expect(pathname).toBe("/start/goal");
    expect(isChecked("Strength & Performance")).toBe(true);

    await goBack();
    expect(pathname).toBe("/start/intro/arnold");
  });

  it("confirms a changed answer when Continue is tapped again", async () => {
    await launch();
    await getStarted();
    await pick("Gain Muscle");
    await press("Continue");
    await goBack();

    await pick("Lose Weight");
    expect(readOnboardingDraft(null)?.answers.goal).toEqual({
      confirmed: "muscle-gain",
      picked: "fat-loss",
    });

    await press("Continue");
    expect(pathname).toBe("/start/experience");
    expect(readOnboardingDraft(null)?.answers.goal?.confirmed).toBe("fat-loss");
  });

  it("keeps the answers through a restart, and goes on from the first not confirmed", async () => {
    await launch();
    await getStarted();
    await pick("Gain Muscle");
    await press("Continue");
    await pick(/^Intermediate/u);
    await press("Continue");
    await press("Continue");
    await press("Continue");
    await pick(/^Home/u);

    await launch();
    expect(pathname).toBe("/start");
    await getStarted();

    expect(pathname).toBe("/start/place");
    expect(isChecked(/^Home/u)).toBe(true);
    expect(openScreens()).toEqual([
      WELCOME,
      GOAL,
      EXPERIENCE,
      DAYS,
      LENGTH,
      PLACE,
    ]);

    await goBack();
    await goBack();
    await goBack();
    expect(isChecked(/^Intermediate/u)).toBe(true);

    await goBack();
    expect(isChecked("Gain Muscle")).toBe(true);
  });

  it("goes on past the questions when every one is confirmed", async () => {
    await launch();
    await answerAll();
    await launch();
    await getStarted();

    expect(openScreens()).toEqual([
      WELCOME,
      GOAL,
      EXPERIENCE,
      DAYS,
      LENGTH,
      PLACE,
      GENDER,
      AGE,
      HEIGHT,
      WEIGHT,
      "auth/register",
    ]);
  });

  it("returns to the weight question from sign-up", async () => {
    await launch();
    await answerAll();
    await goBack();

    expect(pathname).toBe("/start/weight");
  });

  it("leaves for the Workout tab with nothing under it on signing up", async () => {
    await launch();
    await answerAll();
    await change(() => {
      fakeClerk.setUser({ id: FAKE_USER_ID });
      signInAs(FAKE_USER_ID);
    });

    expect(openScreens()).toEqual([HOME]);
  });

  it("sends each question's own screen event, with no answer in it", async () => {
    await launch();
    const before = sentAnalytics.screens().length;
    await answerAll();

    expect(sentAnalytics.screens().slice(before)).toEqual([
      "/start/intro/tracking",
      "/start/intro/plan-builder",
      "/start/intro/arnold",
      "/start/goal",
      "/start/experience",
      "/start/days",
      "/start/length",
      "/start/place",
      "/start/gender",
      "/start/age",
      "/start/height",
      "/start/weight",
      "/auth/register",
    ]);
    expect(
      JSON.stringify([sentAnalytics.screens(), sentAnalytics.events()])
    ).not.toMatch(/muscle-gain|intermediate|gym|female/u);
  });

  it("sends one screen event for a resume, not one per screen under it", async () => {
    await launch();
    await getStarted();
    await pick("Gain Muscle");
    await press("Continue");
    await launch();
    const before = sentAnalytics.screens().length;

    await getStarted();

    expect(sentAnalytics.screens().slice(before)).toEqual([
      "/start/experience",
    ]);
  });

  it("reads in Ukrainian", async () => {
    setDeviceLanguages(["uk-UA"]);
    await launch();
    await getStarted("Почати");

    expect(
      screen.getByRole("heading", { name: "Яка ваша головна мета?" })
    ).toBeTruthy();
    expect(screen.getByLabelText("Запитання 1 з 9")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Продовжити" }).props.accessibilityHint
    ).toBe("Оберіть відповідь, щоб продовжити.");

    await pick("Набір м’язової маси");
    await press("Продовжити");
    expect(pathname).toBe("/start/experience");
  });
});

const SLIDER = "days-slider";

/** Opens the days question, answering the two before it. */
const toDays = async () => {
  await getStarted();
  await pick("Gain Muscle");
  await press("Continue");
  await pick(/^Intermediate/u);
  await press("Continue");
};

const slide = async (value: number) => {
  await fireEvent(screen.getByTestId(SLIDER), "valueChange", value);
  await settle(queryClient);
};

// The number and its unit are hidden from VoiceOver, which reads the
// slider's own value instead.
const hidden = { includeHiddenElements: true } as const;

const shownDays = () => screen.getByTestId("days-value", hidden).props.children;

describe("days a week and workout length", () => {
  it("starts the days on 4, with Continue on", async () => {
    await launch();
    await toDays();

    expect(pathname).toBe("/start/days");
    expect(
      screen.getByRole("heading", {
        name: "How many days a week can you train?",
      })
    ).toBeTruthy();
    expect(screen.getByText("Pick a schedule you can keep.")).toBeTruthy();
    expect(screen.getByLabelText("Question 3 of 9")).toBeTruthy();
    expect(shownDays()).toBe("4");
    expect(screen.getByText("days a week", hidden)).toBeTruthy();
    expect(continueButton()).toBeEnabled();
    expect(readOnboardingDraft(null)?.answers.frequency).toBeUndefined();
  });

  it("slides from 1 to 7 a whole day at a time, read as days a week", async () => {
    await launch();
    await toDays();
    const slider = screen.getByTestId(SLIDER);

    expect(slider).toHaveAccessibilityValue({
      max: 7,
      min: 1,
      now: 4,
      text: "4 days a week",
    });
    expect(slider).toHaveProp("accessibilityHint", "step 1");
    expect(slider).toHaveProp(
      "accessibilityLabel",
      "How many days a week can you train?"
    );

    await slide(5.6);
    expect(shownDays()).toBe("6");
    expect(screen.getByTestId(SLIDER)).toHaveAccessibilityValue({
      text: "6 days a week",
    });

    await slide(1);
    expect(shownDays()).toBe("1");
    expect(screen.getByText("day a week", hidden)).toBeTruthy();
    expect(screen.getByTestId(SLIDER)).toHaveAccessibilityValue({
      text: "1 day a week",
    });
    expect(readOnboardingDraft(null)?.answers.frequency).toEqual({
      confirmed: null,
      picked: 1,
    });
  });

  it("offers the six lengths, starting on 60 minutes", async () => {
    await launch();
    await toDays();
    await press("Continue");

    expect(pathname).toBe("/start/length");
    expect(
      screen.getByRole("heading", { name: "How long is a workout?" })
    ).toBeTruthy();
    expect(screen.getByLabelText("Question 4 of 9")).toBeTruthy();
    expect(
      screen
        .getAllByRole("radio")
        .map((radio) => radio.props.accessibilityLabel)
    ).toEqual([
      "30 minutes",
      "45 minutes",
      "60 minutes",
      "75 minutes",
      "90 minutes",
      "120 minutes",
    ]);
    expect(
      screen
        .getAllByRole("radio")
        .map((radio) => radio.props.accessibilityState?.checked)
    ).toEqual([false, false, true, false, false, false]);
    expect(continueButton()).toBeEnabled();

    await pick("90 minutes");
    expect(isChecked("90 minutes")).toBe(true);
    expect(isChecked("60 minutes")).toBe(false);
  });

  it("confirms 4 days and 60 minutes on Continue without touching anything", async () => {
    await launch();
    await toDays();
    await press("Continue");
    expect(readOnboardingDraft(null)?.answers.frequency).toEqual({
      confirmed: 4,
      picked: 4,
    });

    await press("Continue");
    expect(pathname).toBe("/start/place");
    expect(readOnboardingDraft(null)?.answers.workout_duration).toEqual({
      confirmed: 60,
      picked: 60,
    });
  });

  it("confirms nothing when the User leaves another way", async () => {
    await launch();
    await toDays();
    await goBack();
    expect(readOnboardingDraft(null)?.answers.frequency).toBeUndefined();

    await press("Continue");
    await slide(2);
    await press("Continue");
    await pick("120 minutes");
    await goBack();

    expect(readOnboardingDraft(null)?.answers.workout_duration).toEqual({
      confirmed: null,
      picked: 120,
    });
    expect(readOnboardingDraft(null)?.answers.frequency?.confirmed).toBe(2);
  });

  it("keeps what was picked going back and forward", async () => {
    await launch();
    await toDays();
    await slide(3);
    await press("Continue");
    await pick("45 minutes");
    await press("Continue");

    await goBack();
    expect(pathname).toBe("/start/length");
    expect(isChecked("45 minutes")).toBe(true);

    await goBack();
    expect(pathname).toBe("/start/days");
    expect(shownDays()).toBe("3");

    await press("Continue");
    expect(isChecked("45 minutes")).toBe(true);
    expect(readOnboardingDraft(null)?.answers.frequency?.confirmed).toBe(3);
  });

  it("goes on from the days through a restart, when they were never confirmed", async () => {
    await launch();
    await toDays();
    await slide(6);

    await launch();
    await getStarted();

    expect(openScreens()).toEqual([WELCOME, GOAL, EXPERIENCE, DAYS]);
    expect(shownDays()).toBe("6");
  });

  it("reads in Ukrainian", async () => {
    setDeviceLanguages(["uk-UA"]);
    await launch();
    await getStarted("Почати");
    await pick("Набір м’язової маси");
    await press("Продовжити");
    await pick(/^Середній/u);
    await press("Продовжити");

    expect(
      screen.getByRole("heading", {
        name: "Скільки днів на тиждень ви можете тренуватися?",
      })
    ).toBeTruthy();
    expect(screen.getByText("дні на тиждень", hidden)).toBeTruthy();
    expect(screen.getByTestId(SLIDER)).toHaveAccessibilityValue({
      text: "4 дні на тиждень",
    });

    await slide(5);
    expect(screen.getByText("днів на тиждень", hidden)).toBeTruthy();

    await press("Продовжити");
    expect(
      screen.getByRole("heading", { name: "Скільки триває тренування?" })
    ).toBeTruthy();
    expect(isChecked("60 хвилин")).toBe(true);
    expect(screen.getAllByText("хв")).toHaveLength(6);
  });
});
