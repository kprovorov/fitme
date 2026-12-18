/**
 * Onboarding opening over the Workout tab for a User with no Profile
 * (FIT-1254): once per signed-in User, however often Clerk hands the app a
 * new `user` object, and whatever the last sign-out left on the stack. Mounts
 * the real Home, Welcome and auth layout on the real expo-router over the
 * fake Clerk User and the fake Public API; the SwiftUI-backed primitives are
 * swapped for plain stand-ins.
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { QueryClientProvider } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import { act, cleanup, fireEvent, screen } from "@testing-library/react-native";
import {
  router,
  Slot,
  Stack,
  useNavigationContainerRef,
  usePathname,
} from "expo-router";
import { useEffect } from "react";
import { Text } from "react-native";

import HomeScreen from "~/app/(tabs)/(home)/index";
import AuthLayout from "~/app/auth/_layout";
import WelcomeScreen from "~/app/onboarding";
import Authenticated from "~/components/authenticated";
import { storage } from "~/lib/mmkv";
import { forgetOpenedOnboarding } from "~/lib/onboarding";
import { fakeClerk } from "~/test-utils/fake-clerk";
import { backend, FAKE_USER_ID } from "~/test-utils/fake-public-api";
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

jest.mock(
  "react-native-purchases",
  () =>
    jest.requireActual<typeof import("~/test-utils/fake-revenuecat")>(
      "~/test-utils/fake-revenuecat"
    ).purchasesModule
);

jest.mock("react-native-purchases-ui", () => ({
  __esModule: true,
  default: { presentPaywall: jest.fn() },
}));

jest.mock("~/components/exercises/exercise-image", () => () => null);

jest.mock("~/components/symbol-image", () => ({ SymbolImage: () => null }));

jest.mock("~/components/ui/button", () =>
  jest.requireActual("~/test-utils/button-stub")
);

const OTHER_USER_ID = "user_other";

const HOME = "(tabs)/(home)/index";
const WELCOME = "onboarding/index";
const PROFILE_STEP = "onboarding/profile";

let queryClient: QueryClient;
let navigation: ReturnType<typeof useNavigationContainerRef>;
let pathname: string;

// Each test mounts whole screens and steps through several requests.
jest.setTimeout(60_000);

const TabsStub = () => (
  <Authenticated>
    <Slot />
  </Authenticated>
);

const LoginStub = () => <Text>Log in</Text>;

const ProfileStub = () => <Text>Profile</Text>;

const ProfileStepStub = () => <Text>Profile step</Text>;

const OnboardingLayout = () => <Stack screenOptions={{ headerShown: false }} />;

const Layout = () => {
  const container = useNavigationContainerRef();
  const shown = usePathname();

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

/** Launches the app on the Workout tab. */
const launch = async () => {
  queryClient = createTestQueryClient();
  await renderRouter(
    {
      "(tabs)/(home)/index": HomeScreen,
      "(tabs)/_layout": TabsStub,
      _layout: Layout,
      "auth/_layout": AuthLayout,
      "auth/index": LoginStub,
      "auth/login": LoginStub,
      "onboarding/_layout": OnboardingLayout,
      "onboarding/index": WelcomeScreen,
      "onboarding/profile": ProfileStepStub,
      profile: ProfileStub,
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

/** The deepest open screens, bottom to top, each by its whole route. */
const screensIn = (state: State, parent = ""): string[] =>
  state.routes.flatMap(({ name, state: nested }) => {
    const route = `${parent}/${name}`;

    return nested ? screensIn(nested, route) : [route];
  });

/**
 * Every screen open in the app, bottom to top: the sheets over the tabs and
 * the screens pushed inside each, since a second push of `/onboarding` can
 * land in either place.
 */
const openScreens = () =>
  // SAFETY: a nested state is only partial before its navigator has mounted, and it still has its `routes` then.
  screensIn(navigation.getRootState() as State).map((route) =>
    route.replace("/__root/", "")
  );

const press = async (name: string) => {
  await fireEvent.press(screen.getByRole("button", { name }));
  await settle(queryClient);
};

/**
 * Logs out as Profile does: from over the tabs, so they stay underneath the
 * login screen. The query cache goes as `AuthSync` clears it.
 */
const logOutFromProfile = async () => {
  await change(() => router.push("/profile"));
  await change(() => {
    signInAs(null);
    queryClient.clear();
    forgetOpenedOnboarding();
    router.replace("/auth/login");
  });
  expect(pathname).toBe("/auth/login");
};

const signIn = (userId: string) =>
  change(() => {
    fakeClerk.setUser({ id: userId });
    signInAs(userId);
  });

beforeEach(() => {
  backend.reset();
  storage.remove(`onboarding.seen.${FAKE_USER_ID}`);
  storage.remove(`onboarding.seen.${OTHER_USER_ID}`);
});

describe("onboarding over the Workout tab", () => {
  it("opens once, however often Clerk's user object changes", async () => {
    await launch();
    expect(openScreens()).toEqual([HOME, WELCOME]);

    for (const firstName of ["A", "B", "C"]) {
      // oxlint-disable-next-line no-await-in-loop -- Each change follows the last.
      await change(() => fakeClerk.setUser({ firstName }));
    }

    expect(openScreens()).toEqual([HOME, WELCOME]);
  });

  it("opens once when the Profile is read again, still with none", async () => {
    await launch();
    await change(() => {
      void queryClient.resetQueries({ queryKey: ["profile"] });
    });

    expect(openScreens()).toEqual([HOME, WELCOME]);
  });

  it("opens once over one Workout tab after logging out from Profile", async () => {
    backend.seedProfile(FAKE_USER_ID);
    await launch();
    expect(openScreens()).toEqual([HOME]);

    // Every log-out used to leave one more set of tabs on the stack.
    await logOutFromProfile();
    await signIn(FAKE_USER_ID);
    expect(openScreens()).toEqual([HOME]);

    await logOutFromProfile();
    backend.reset();
    await signIn(OTHER_USER_ID);
    expect(openScreens()).toEqual([HOME, WELCOME]);
  });

  it("opens once over one Workout tab after a launch signed out", async () => {
    signInAs(null);
    await launch();
    expect(pathname).toBe("/auth");

    await signIn(FAKE_USER_ID);

    expect(openScreens()).toEqual([HOME, WELCOME]);
  });

  it("shows the Profile step on the first Get Started", async () => {
    await launch();
    await change(() => fakeClerk.setUser({ firstName: "A" }));
    await press("Get Started");

    expect(screen.getByText("Profile step")).toBeTruthy();
    expect(openScreens()).toEqual([HOME, WELCOME, PROFILE_STEP]);
  });

  it("leaves nothing over Home on Skip, and stays closed", async () => {
    await launch();
    await change(() => fakeClerk.setUser({ firstName: "A" }));
    await press("Skip");
    expect(openScreens()).toEqual([HOME]);

    await change(() => fakeClerk.setUser({ firstName: "B" }));
    expect(openScreens()).toEqual([HOME]);
  });

  it("opens again on the next launch without a Skip or a Profile", async () => {
    await launch();
    await cleanup();
    // A new launch starts with nothing in memory.
    forgetOpenedOnboarding();
    await launch();

    expect(openScreens()).toEqual([HOME, WELCOME]);
  });

  it("opens for a second User signing in on the same device", async () => {
    await launch();
    await press("Skip");
    await logOutFromProfile();
    await signIn(OTHER_USER_ID);

    expect(openScreens()).toEqual([HOME, WELCOME]);
  });
});
