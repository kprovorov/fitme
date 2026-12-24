/**
 * The new onboarding's Welcome behind its flag (FIT-1316), on the real
 * expo-router over the fake Clerk User: with the flag off a signed-out User
 * starts on today's auth Welcome, as before; with it on, on the new Welcome,
 * whose buttons open today's sign-up and Log In, and which logging in leaves
 * for the Workout tab with nothing underneath. Get started opens the intro
 * (`onboarding-intro.test.tsx` goes through it, `onboarding-questions.test.tsx`
 * through the questions). In English, Ukrainian and German.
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
import GoalQuestionScreen from "~/app/start/goal";
import WelcomeScreen from "~/app/start/index";
import TrackingIntroScreen from "~/app/start/intro/tracking";
import Authenticated from "~/components/authenticated";
import { overrideNewOnboarding } from "~/lib/new-onboarding";
import { setDeviceLanguages } from "~/test-utils/device-locales";
import { fakeClerk } from "~/test-utils/fake-clerk";
import { FAKE_USER_ID } from "~/test-utils/fake-public-api";
import { InAppLanguage } from "~/test-utils/in-app-language";
import { createTestQueryClient, settle } from "~/test-utils/query-client";
import { renderRouter } from "~/test-utils/render-router";
import { signInAs } from "~/test-utils/signed-in-user";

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
const NEW_WELCOME = "start/index";

let queryClient: QueryClient;
let navigation: ReturnType<typeof useNavigationContainerRef>;
let pathname: string;

const TabsStub = () => (
  <Authenticated>
    <Slot />
  </Authenticated>
);

const HomeStub = () => <Text>Workout tab</Text>;
const OldWelcomeStub = () => <Text>Old Welcome</Text>;
const LoginStub = () => <Text>Log In</Text>;
const RegisterStub = () => <Text>Sign Up</Text>;
const ProfileStub = () => <Text>Profile</Text>;

const Layout = () => {
  const container = useNavigationContainerRef();
  const shown = usePathname();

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
const launch = async (path = "/") => {
  queryClient = createTestQueryClient();
  await renderRouter(
    {
      "(tabs)/_layout": TabsStub,
      "(tabs)/index": HomeStub,
      _layout: Layout,
      "auth/_layout": AuthLayout,
      "auth/index": OldWelcomeStub,
      "auth/login": LoginStub,
      "auth/register": RegisterStub,
      profile: ProfileStub,
      "start/_layout": StartLayout,
      "start/goal": GoalQuestionScreen,
      "start/index": WelcomeScreen,
      "start/intro/tracking": TrackingIntroScreen,
    },
    path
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

const press = async (name: string) => {
  await fireEvent.press(screen.getByRole("button", { name }));
  await settle(queryClient);
};

const signIn = () =>
  change(() => {
    fakeClerk.setUser({ id: FAKE_USER_ID });
    signInAs(FAKE_USER_ID);
  });

/**
 * Logs out as Profile does with the flag on: from over the tabs, so they
 * stay under the new Welcome. The query cache goes as `AuthSync` clears it.
 */
const logOutFromProfile = async () => {
  await change(() => router.push("/profile"));
  await change(() => {
    signInAs(null);
    queryClient.clear();
    router.replace("/start");
  });
};

beforeEach(() => {
  signInAs(null);
});

describe("with the flag off", () => {
  it("starts a signed-out User on today's Welcome", async () => {
    await launch();

    expect(pathname).toBe("/auth");
    expect(screen.getByText("Old Welcome")).toBeTruthy();
  });

  it("sends a link to the new Welcome to today's", async () => {
    await launch("/start");

    expect(pathname).toBe("/auth");
    expect(screen.queryByText("Get started")).toBeNull();
  });
});

describe("with the flag on", () => {
  beforeEach(() => {
    overrideNewOnboarding(true);
  });

  it("starts a signed-out User on the new Welcome", async () => {
    await launch();

    expect(pathname).toBe("/start");
    expect(openScreens()).toEqual([NEW_WELCOME]);
    expect(screen.getByRole("heading", { name: /Your plan/u })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Get started" })).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Already registered" })
    ).toBeTruthy();
  });

  it("opens the intro from Get started, and back", async () => {
    await launch();
    await press("Get started");

    expect(pathname).toBe("/start/intro/tracking");
    expect(openScreens()).toEqual([NEW_WELCOME, "start/intro/tracking"]);

    await change(() => router.back());

    expect(pathname).toBe("/start");
  });

  it("opens Log In from Already registered, and back", async () => {
    await launch();
    await press("Already registered");

    expect(pathname).toBe("/auth/login");

    await change(() => router.back());

    expect(pathname).toBe("/start");
  });

  it("leaves for the Workout tab with nothing under it on logging in", async () => {
    await launch();
    await press("Already registered");
    await signIn();

    expect(openScreens()).toEqual([HOME]);
  });

  it("leaves for the one set of tabs underneath on logging in after a log-out", async () => {
    fakeClerk.setUser({ id: FAKE_USER_ID });
    signInAs(FAKE_USER_ID);
    await launch();
    expect(openScreens()).toEqual([HOME]);

    await logOutFromProfile();
    expect(openScreens()).toEqual([HOME, NEW_WELCOME]);

    await press("Already registered");
    await signIn();

    expect(openScreens()).toEqual([HOME]);
  });

  it("hides the photo and the logo from VoiceOver", async () => {
    await launch();

    expect(screen.queryByTestId("welcome-photo")).toBeNull();
    expect(
      screen.getByTestId("welcome-photo", { includeHiddenElements: true })
    ).toBeTruthy();
  });

  it.each([
    {
      alreadyRegistered: "Уже маю акаунт",
      device: "uk-UA",
      getStarted: "Почати",
      headline: "Ваш план,\nваш журнал,\nваш прогрес.",
    },
    {
      alreadyRegistered: "Bereits registriert",
      device: "de-DE",
      getStarted: "Loslegen",
      headline: "Dein Plan,\ndein Protokoll,\ndein Fortschritt.",
    },
  ])(
    "reads in the App language ($device)",
    async ({ alreadyRegistered, device, getStarted, headline }) => {
      setDeviceLanguages([device]);
      await launch();

      expect(screen.getByRole("heading", { name: headline })).toBeTruthy();
      await press(alreadyRegistered);
      expect(pathname).toBe("/auth/login");

      await change(() => router.back());
      await press(getStarted);
      expect(pathname).toBe("/start/intro/tracking");
    }
  );
});
