/**
 * The new onboarding's intro (FIT-1325), behind its flag, on the real
 * expo-router: Get started opens its three screens, Continue, a swipe and
 * VoiceOver's adjustable dots go on through them to the first question, back
 * goes back through them, and someone coming back to answers they started
 * skips it. Each screen shows its image in the App language, hidden from
 * VoiceOver, sends its own screen event, and fades rather than slides with
 * Reduce Motion on. In English and Ukrainian.
 */
// Gesture Handler's own stand-ins for its native module, before it loads.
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
import { AccessibilityInfo, Text } from "react-native";
import {
  GestureHandlerRootView,
  State as GestureState,
} from "react-native-gesture-handler";
import {
  fireGestureHandler,
  getByGestureTestId,
} from "react-native-gesture-handler/jest-utils";

import AuthLayout from "~/app/auth/_layout";
import StartLayout from "~/app/start/_layout";
import GoalQuestionScreen from "~/app/start/goal";
import WelcomeScreen from "~/app/start/index";
import ArnoldIntroScreen from "~/app/start/intro/arnold";
import PlanBuilderIntroScreen from "~/app/start/intro/plan-builder";
import TrackingIntroScreen from "~/app/start/intro/tracking";
import Authenticated from "~/components/authenticated";
import {
  INTRO_DOTS,
  INTRO_IMAGE,
  INTRO_SWIPE,
} from "~/components/start/intro-screen";
import { useScreenEvents } from "~/hooks/screen-events";
import { introImage } from "~/lib/intro-images";
import { imageLayout } from "~/lib/intro-layout";
import { overrideNewOnboarding } from "~/lib/new-onboarding";
import {
  forgetOnboardingDraft,
  updateOnboardingDraft,
} from "~/lib/onboarding-draft";
import { setDeviceLanguages } from "~/test-utils/device-locales";
import { sentAnalytics } from "~/test-utils/fake-analytics";
import { InAppLanguage } from "~/test-utils/in-app-language";
import { createTestQueryClient, settle } from "~/test-utils/query-client";
import { renderRouter } from "~/test-utils/render-router";
import { signInAs } from "~/test-utils/signed-in-user";

// The real router; only a screen's native header is drawn, as plain views.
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

const WELCOME = "start/index";
const TRACKING = "start/intro/tracking";
const PLAN_BUILDER = "start/intro/plan-builder";
const ARNOLD = "start/intro/arnold";
const GOAL = "start/goal";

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

/** Launches the app, signed out, on the new Welcome. */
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
      "start/goal": GoalQuestionScreen,
      "start/index": WelcomeScreen,
      "start/intro/arnold": ArnoldIntroScreen,
      "start/intro/plan-builder": PlanBuilderIntroScreen,
      "start/intro/tracking": TrackingIntroScreen,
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

const goBack = () => change(() => router.back());

/** A swipe to the left over the screen on top. */
const swipeLeft = () =>
  change(() =>
    fireGestureHandler(getByGestureTestId(INTRO_SWIPE), [
      { state: GestureState.BEGAN },
      { state: GestureState.ACTIVE },
      { state: GestureState.END },
    ])
  );

/** VoiceOver's swipe up (`increment`) or down on the dots. */
const adjustDots = (actionName: "increment" | "decrement") =>
  change(() =>
    fireEvent(screen.getByTestId(INTRO_DOTS), "accessibilityAction", {
      nativeEvent: { actionName },
    })
  );

/** The image the screen on top shows, as expo-image was handed it. */
const shownImage = () =>
  screen.getAllByTestId(INTRO_IMAGE, { includeHiddenElements: true }).at(-1)
    ?.props.source as unknown;

/** An intro image as expo-image takes it, from Metro's asset id. */
const imageOf = (...args: Parameters<typeof introImage>) => [
  introImage(...args),
];

beforeEach(() => {
  signInAs(null);
  forgetOnboardingDraft();
  overrideNewOnboarding(true);
});

describe("the intro", () => {
  it("opens its first screen from Get started, and nothing past it", async () => {
    await launch();
    await press("Get started");

    expect(openScreens()).toEqual([WELCOME, TRACKING]);
    expect(screen.getByRole("heading", { name: "Log every set" })).toBeTruthy();
    expect(
      screen.getByText(
        "Reps, weight and rest in one place, with your last workout right next to it."
      )
    ).toBeTruthy();
    expect(screen.getByLabelText("Page 1 of 3")).toBeTruthy();
    expect(shownImage()).toEqual(imageOf("bench-press", "en"));
  });

  it("goes through the three with Continue, then to the first question", async () => {
    await launch();
    await press("Get started");
    await press("Continue");

    expect(pathname).toBe("/start/intro/plan-builder");
    expect(
      screen.getByRole("heading", { name: "Build your plan" })
    ).toBeTruthy();
    expect(screen.getByLabelText("Page 2 of 3")).toBeTruthy();
    expect(shownImage()).toEqual(imageOf("plan-detail", "en"));

    await press("Continue");

    expect(pathname).toBe("/start/intro/arnold");
    expect(
      screen.getByRole("heading", { name: "Meet Arnold, your AI trainer" })
    ).toBeTruthy();
    expect(screen.getByLabelText("Page 3 of 3")).toBeTruthy();
    expect(shownImage()).toEqual(imageOf("arnold-plan-proposal", "en"));

    await press("Continue");

    expect(openScreens()).toEqual([
      WELCOME,
      TRACKING,
      PLAN_BUILDER,
      ARNOLD,
      GOAL,
    ]);
  });

  it("goes back through the three to Welcome", async () => {
    await launch();
    await press("Get started");
    await press("Continue");
    await press("Continue");
    await press("Continue");

    await goBack();
    expect(pathname).toBe("/start/intro/arnold");
    await goBack();
    expect(pathname).toBe("/start/intro/plan-builder");
    await goBack();
    expect(pathname).toBe("/start/intro/tracking");
    await goBack();
    expect(pathname).toBe("/start");
  });

  it("goes on with a swipe to the left", async () => {
    await launch();
    await press("Get started");
    await swipeLeft();

    expect(pathname).toBe("/start/intro/plan-builder");

    await swipeLeft();
    await swipeLeft();

    expect(openScreens()).toEqual([
      WELCOME,
      TRACKING,
      PLAN_BUILDER,
      ARNOLD,
      GOAL,
    ]);
  });

  it("reads the dots as one adjustable element that goes on and back", async () => {
    await launch();
    await press("Get started");

    const dots = screen.getByTestId(INTRO_DOTS);

    expect(dots.props.accessibilityRole).toBe("adjustable");
    expect(dots.props.accessibilityActions).toEqual([{ name: "increment" }]);

    await adjustDots("increment");
    expect(pathname).toBe("/start/intro/plan-builder");
    expect(screen.getByTestId(INTRO_DOTS).props.accessibilityActions).toEqual([
      { name: "increment" },
      { name: "decrement" },
    ]);

    await adjustDots("decrement");
    expect(pathname).toBe("/start/intro/tracking");
  });

  it("hides the image from VoiceOver", async () => {
    await launch();
    await press("Get started");

    expect(screen.queryByTestId(INTRO_IMAGE)).toBeNull();
    expect(
      screen.getByTestId(INTRO_IMAGE, { includeHiddenElements: true })
    ).toBeTruthy();
  });

  it("opens the next screen once for a double tap on Continue", async () => {
    await launch();
    await press("Get started");

    const button = screen.getByRole("button", { name: "Continue" });
    // Both taps land before the first push has rendered, in one act: two
    // overlapping ones would leave React's act state broken for later tests.
    await act(async () => {
      void fireEvent.press(button);
      void fireEvent.press(button);
      await Promise.resolve();
    });
    await settle(queryClient);

    expect(openScreens()).toEqual([WELCOME, TRACKING, PLAN_BUILDER]);
  });

  it("is skipped by someone coming back to answers they started", async () => {
    updateOnboardingDraft(null, (draft) => ({
      ...draft,
      answers: { goal: { confirmed: null, picked: "fat-loss" } },
    }));
    await launch();
    await press("Get started");

    expect(openScreens()).toEqual([WELCOME, GOAL]);

    await goBack();
    expect(pathname).toBe("/start");
  });

  it("sends each screen's own screen event", async () => {
    await launch();
    const before = sentAnalytics.screens().length;

    await press("Get started");
    await press("Continue");
    await press("Continue");
    await press("Continue");

    expect(sentAnalytics.screens().slice(before)).toEqual([
      "/start/intro/tracking",
      "/start/intro/plan-builder",
      "/start/intro/arnold",
      "/start/goal",
    ]);
  });

  it("slides its screens, or fades them, swipe back too, with Reduce Motion on", async () => {
    await launch();
    await press("Get started");

    expect(navigation.getCurrentOptions()).toMatchObject({
      animation: "default",
      animationMatchesGesture: false,
    });

    // The system's Reduce Motion, which the app reads as it launches.
    const reduceMotion = jest
      .spyOn(AccessibilityInfo, "isReduceMotionEnabled")
      .mockResolvedValue(true);

    try {
      await launch();
      await press("Get started");

      expect(navigation.getCurrentOptions()).toMatchObject({
        animation: "fade",
        animationMatchesGesture: true,
      });

      await press("Continue");
      expect(navigation.getCurrentOptions()).toMatchObject({
        animation: "fade",
      });
    } finally {
      reduceMotion.mockResolvedValue(false);
    }
  });

  it("reads in Ukrainian, with the Ukrainian images", async () => {
    setDeviceLanguages(["uk-UA"]);
    await launch();
    await press("Почати");

    expect(
      screen.getByRole("heading", { name: "Записуйте кожен підхід" })
    ).toBeTruthy();
    expect(screen.getByLabelText("Сторінка 1 з 3")).toBeTruthy();
    expect(shownImage()).toEqual(imageOf("bench-press", "uk"));

    await press("Продовжити");
    expect(
      screen.getByRole("heading", { name: "Складіть свій план" })
    ).toBeTruthy();
    expect(shownImage()).toEqual(imageOf("plan-detail", "uk"));

    await press("Продовжити");
    expect(shownImage()).toEqual(imageOf("arnold-plan-proposal", "uk"));

    await press("Продовжити");
    expect(pathname).toBe("/start/goal");
  });
});

describe("how the image gives way", () => {
  // Figma's iPhone: 470 pt of image, 66 pt above it, 58 pt to the title.
  const fit = { above: 66, imageHeight: 470 };

  it("is whole, 58 pt from the title, when the room allows", () => {
    expect(imageLayout({ ...fit, room: 712, textHeight: 90 })).toEqual({
      gap: 58,
      height: 470,
    });
  });

  it("is cut with its gap by the same share, the gap to no less than 24 pt", () => {
    expect(imageLayout({ ...fit, room: 500, textHeight: 90 })).toEqual({
      gap: expect.closeTo(36.9, 1),
      height: expect.closeTo(299.1, 1),
    });
    expect(imageLayout({ ...fit, room: 380, textHeight: 90 })).toEqual({
      gap: 24,
      height: 192,
    });
  });

  it("is left out, with no gap, before it's a sliver", () => {
    expect(imageLayout({ ...fit, room: 330, textHeight: 90 })).toEqual({
      gap: 0,
      height: 0,
    });
    expect(imageLayout({ ...fit, room: 200, textHeight: 400 })).toEqual({
      gap: 0,
      height: 0,
    });
  });
});
