/**
 * The new onboarding's questions for goal, experience, place and gender
 * (FIT-1320), behind its flag, on the real expo-router over the fake Clerk
 * User: Get started opens the first one, each is picked and confirmed with
 * Continue, back shows what was picked, a restart keeps the answers and Get
 * started goes on from the first one not confirmed. The answers go into the
 * onboarding draft, and each question sends its own screen event with no
 * answer in it. In English and Ukrainian.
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
import { useEffect } from "react";
import { Text } from "react-native";

import AuthLayout from "~/app/auth/_layout";
import StartLayout from "~/app/start/_layout";
import ExperienceQuestionScreen from "~/app/start/experience";
import GenderQuestionScreen from "~/app/start/gender";
import GoalQuestionScreen from "~/app/start/goal";
import WelcomeScreen from "~/app/start/index";
import PlaceQuestionScreen from "~/app/start/place";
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

const HOME = "(tabs)/index";
const WELCOME = "start/index";
const GOAL = "start/goal";
const EXPERIENCE = "start/experience";
const PLACE = "start/place";
const GENDER = "start/gender";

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
    <QueryClientProvider client={queryClient}>
      <InAppLanguage>
        <Stack screenOptions={{ headerShown: false }} />
      </InAppLanguage>
    </QueryClientProvider>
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
      "start/experience": ExperienceQuestionScreen,
      "start/gender": GenderQuestionScreen,
      "start/goal": GoalQuestionScreen,
      "start/index": WelcomeScreen,
      "start/place": PlaceQuestionScreen,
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

/** Answers the four questions as a User would, from Get started. */
const answerAll = async () => {
  await press("Get started");
  await pick("Gain Muscle");
  await press("Continue");
  await pick(/^Intermediate/u);
  await press("Continue");
  await pick(/^Gym/u);
  await press("Continue");
  await pick("Female");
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
    await press("Get started");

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
    await press("Get started");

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
    await press("Get started");
    expect(screen.getByLabelText("Question 1 of 9")).toBeTruthy();
    expect(screen.getByText("1/9")).toBeTruthy();

    await pick("Gain Muscle");
    await press("Continue");
    expect(screen.getByLabelText("Question 2 of 9")).toBeTruthy();

    await pick(/^Beginner/u);
    await press("Continue");
    expect(screen.getByLabelText("Question 5 of 9")).toBeTruthy();

    await pick(/^Home/u);
    await press("Continue");
    expect(screen.getByLabelText("Question 6 of 9")).toBeTruthy();
  });

  it("reads each option with its line", async () => {
    await launch();
    await press("Get started");
    await pick("Gain Muscle");
    await press("Continue");

    expect(
      screen.getByRole("radio", { name: "Beginner, 0-6 mo experience" })
    ).toBeTruthy();

    await pick(/^Advanced/u);
    await press("Continue");

    expect(
      screen.getByRole("radio", {
        name: "Gym, Machines, barbells and dumbbells",
      })
    ).toBeTruthy();
  });

  it("goes through the four, then on to sign-up, confirming each answer", async () => {
    await launch();
    await answerAll();

    expect(pathname).toBe("/auth/register");
    expect(openScreens()).toEqual([
      WELCOME,
      GOAL,
      EXPERIENCE,
      PLACE,
      GENDER,
      "auth/register",
    ]);
    const draft = readOnboardingDraft(null);

    expect(draft && confirmedOnboardingAnswers(draft)).toEqual(
      expect.objectContaining({
        experience_level: "intermediate",
        gender: "female",
        goal: "muscle-gain",
        place: "gym",
      })
    );
  });

  it("opens the next question once for a double tap on Continue", async () => {
    await launch();
    await press("Get started");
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

    expect(openScreens()).toEqual([WELCOME, GOAL, EXPERIENCE]);
  });

  it("opens the questions once for a double tap on Get started", async () => {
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

    expect(openScreens()).toEqual([WELCOME, GOAL]);
  });

  it("keeps a pick unconfirmed until Continue", async () => {
    await launch();
    await press("Get started");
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
    await press("Get started");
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
    expect(pathname).toBe("/start");
  });

  it("confirms a changed answer when Continue is tapped again", async () => {
    await launch();
    await press("Get started");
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
    await press("Get started");
    await pick("Gain Muscle");
    await press("Continue");
    await pick(/^Intermediate/u);
    await press("Continue");
    await pick(/^Home/u);

    await launch();
    expect(pathname).toBe("/start");
    await press("Get started");

    expect(pathname).toBe("/start/place");
    expect(isChecked(/^Home/u)).toBe(true);
    expect(openScreens()).toEqual([WELCOME, GOAL, EXPERIENCE, PLACE]);

    await goBack();
    expect(isChecked(/^Intermediate/u)).toBe(true);

    await goBack();
    expect(isChecked("Gain Muscle")).toBe(true);
  });

  it("goes on past the questions when every one is confirmed", async () => {
    await launch();
    await answerAll();
    await launch();
    await press("Get started");

    expect(openScreens()).toEqual([
      WELCOME,
      GOAL,
      EXPERIENCE,
      PLACE,
      GENDER,
      "auth/register",
    ]);
  });

  it("returns to the gender question from sign-up", async () => {
    await launch();
    await answerAll();
    await goBack();

    expect(pathname).toBe("/start/gender");
    expect(isChecked("Female")).toBe(true);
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
      "/start/goal",
      "/start/experience",
      "/start/place",
      "/start/gender",
      "/auth/register",
    ]);
    expect(
      JSON.stringify([sentAnalytics.screens(), sentAnalytics.events()])
    ).not.toMatch(/muscle-gain|intermediate|gym|female/u);
  });

  it("sends one screen event for a resume, not one per screen under it", async () => {
    await launch();
    await press("Get started");
    await pick("Gain Muscle");
    await press("Continue");
    await launch();
    const before = sentAnalytics.screens().length;

    await press("Get started");

    expect(sentAnalytics.screens().slice(before)).toEqual([
      "/start/experience",
    ]);
  });

  it("reads in Ukrainian", async () => {
    setDeviceLanguages(["uk-UA"]);
    await launch();
    await press("Почати");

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
