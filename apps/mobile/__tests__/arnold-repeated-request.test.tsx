/**
 * The plan form's request on its way to Arnold (FIT-1437), on the real
 * expo-router with the real plan form and Arnold screen, over the fake Arnold,
 * RevenueCat customer, Public API and Clerk User: each tap on "Get my plan!"
 * sends its request once, the same text twice included, and nothing is sent
 * without one, whatever the User opens and comes back from afterwards.
 */
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";
import { focusManager, QueryClientProvider } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import { act, fireEvent, screen } from "@testing-library/react-native";
import { router, Stack } from "expo-router";
import { navigationRef } from "expo-router/build/global-state/navigationRef";
import { CommonActions } from "expo-router/react-navigation";
import type { ComponentProps, ReactNode } from "react";
import { Text } from "react-native";
import type * as ReactNativeScreens from "react-native-screens";

import TabsLayout from "~/app/(tabs)/_layout";
import ArnoldLayout from "~/app/(tabs)/arnold/_layout";
import ArnoldScreen from "~/app/(tabs)/arnold/index";
import PlannerScreen from "~/app/planner";
import AuthSync from "~/components/auth-sync";
import { Toaster } from "~/components/ui/toast";
import { storage } from "~/lib/mmkv";
import { FAKE_ARNOLD_REPLY, fakeArnold } from "~/test-utils/fake-arnold";
import { fakeClerk } from "~/test-utils/fake-clerk";
import { FAKE_USER_ID } from "~/test-utils/fake-identity";
import { backend } from "~/test-utils/fake-public-api";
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

/** The tab native was asked for in a commit, and the router's in that commit. */
interface TabCommit {
  asked: string;
  tab: string | undefined;
}

const mockTabCommits: TabCommit[] = [];

// The real native tab host, recording what each commit asks it to select.
jest.mock("react-native-screens", () => {
  const actual = jest.requireActual<typeof ReactNativeScreens>(
    "react-native-screens"
  );

  const { useLayoutEffect } =
    jest.requireActual<typeof import("react")>("react");

  return {
    ...actual,
    Tabs: {
      ...actual.Tabs,
      Host: (props: ComponentProps<typeof ReactNativeScreens.Tabs.Host>) => {
        // Read here: expo-router is still loading when it asks for this module.
        const { useSegments } =
          jest.requireActual<typeof import("expo-router")>("expo-router");

        const [root, tab] = useSegments();

        useLayoutEffect(() => {
          mockTabCommits.push({
            asked: props.navStateRequest.selectedScreenKey,
            tab: root === "(tabs)" ? tab : undefined,
          });
        });

        return <actual.Tabs.Host {...props} />;
      },
    },
  };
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

// The SwiftUI slider can't mount under Jest: an adjustable View carrying its
// range, step and value, whose `valueChange` event is a slide.
jest.mock("~/components/ui/slider", () => {
  const { View: MockView } =
    jest.requireActual<typeof import("react-native")>("react-native");

  return {
    Slider: ({
      max,
      min,
      onValueChange,
      step,
      testID,
      value,
    }: {
      max: number;
      min: number;
      onValueChange: (value: number) => void;
      step: number;
      testID: string;
      value: number;
    }) => (
      <MockView
        accessibilityHint={`step ${step}`}
        accessibilityRole="adjustable"
        accessibilityValue={{ max, min, now: value }}
        // @ts-expect-error -- fired by fireEvent(…, "valueChange", value)
        onValueChange={onValueChange}
        testID={testID}
      />
    ),
  };
});

// Each test runs whole turns through the real eve runtime.
jest.setTimeout(30_000);

const { EXPO_PUBLIC_ARNOLD_URL } = process.env;

/** Every answer of the plan form but the frequency, which each test taps. */
const PROFILE = {
  experience_level: "intermediate",
  frequency: 3,
  goal: "muscle-gain",
  place: "gym",
  workout_duration: 60,
} as const;

let queryClient: QueryClient;
const HomeStub = () => <Text>Workout tab</Text>;
const ExerciseStub = () => <Text>An Exercise</Text>;

const Layout = () => (
  <QueryClientProvider client={queryClient}>
    <AuthSync />
    <InAppLanguage>
      <Stack screenOptions={{ headerShown: false }} />
      <Toaster />
    </InAppLanguage>
  </QueryClientProvider>
);

const launch = async () => {
  queryClient = createTestQueryClient();
  await renderRouter(
    {
      "(tabs)/_layout": TabsLayout,
      "(tabs)/arnold/_layout": ArnoldLayout,
      "(tabs)/arnold/index": ArnoldScreen,
      "(tabs)/(home)/index": HomeStub,
      "(tabs)/history/index": HomeStub,
      "(tabs)/library/index": HomeStub,
      _layout: Layout,
      "exercises/[exerciseSlug]": ExerciseStub,
      planner: PlannerScreen,
    },
    "/"
  );
  await settle(queryClient);
};

const go = async (move: () => void) => {
  await act(async () => {
    move();
    await Promise.resolve();
  });
  await settle(queryClient);
};

/** The plan form opened, `days` a week tapped, and "Get my plan!". */
const askForPlan = async (days: number) => {
  await go(() => router.push("/planner"));
  await fireEvent.press(screen.getByTestId(`frequency-${days}`));
  await fireEvent.press(screen.getByText("Get my plan!"));
  await settle(queryClient);
};

/** Arnold has answered `count` requests, or more if the app sent more. */
const answered = async (count: number) => {
  await until(() => screen.queryAllByText(FAKE_ARNOLD_REPLY).length >= count);
  await settle(queryClient);
};

/** The days a week each request Arnold got asks for, in order. */
const sentDays = () =>
  fakeArnold.sent.map(({ text }) =>
    Number(/Frequency: (?<days>\d)/u.exec(text)?.groups?.days)
  );

beforeEach(() => {
  mockTabCommits.length = 0;
  storage.clearAll();
  backend.reset();
  fakeClerk.setUser({ id: FAKE_USER_ID });
  signInAs(FAKE_USER_ID);
  backend.seedProfile(FAKE_USER_ID, PROFILE);
  fakeArnold.install();
  process.env.EXPO_PUBLIC_ARNOLD_URL = fakeArnold.baseUrl;
});

afterEach(() => {
  process.env.EXPO_PUBLIC_ARNOLD_URL = EXPO_PUBLIC_ARNOLD_URL;
});

const composer = () => screen.getByPlaceholderText("Message Arnold");

/** A tap in the native tab bar, which names the tab and carries no params. */
const tapTab = (name: "(home)/index" | "arnold") =>
  go(() => {
    navigationRef.current?.dispatch(CommonActions.navigate(name));
  });

/** The native stack says Arnold's screen is back in front. */
const arnoldAppears = async () => {
  await fireEvent(composer(), "appear");
  await settle(queryClient);
};

describe("a Pro User's plan request", () => {
  beforeEach(() => {
    fakeRevenueCat.setPro("renewing");
  });

  it("goes out once per tap, the same request twice included", async () => {
    await launch();
    await askForPlan(2);
    await arnoldAppears();
    await answered(1);
    await askForPlan(2);

    expect(sentDays()).toEqual([2, 2]);

    await answered(2);
    await askForPlan(4);
    await answered(3);

    expect(sentDays()).toEqual([2, 2, 4]);
    expect(composer().props.value).toBe("");
  });

  it("isn't sent again by a card opened and closed, a tab switch or the app coming back", async () => {
    await launch();
    await askForPlan(2);
    await askForPlan(4);
    await arnoldAppears();
    await answered(2);

    await go(() => router.push("/exercises/bench-press"));

    expect(screen.getByText("An Exercise")).toBeTruthy();

    await go(() => router.back());
    // expo-router puts the params the tab was first opened with back on its
    // route here: the 2-day request.
    await arnoldAppears();

    expect(sentDays()).toEqual([2, 4]);

    await tapTab("(home)/index");
    await tapTab("arnold");
    await go(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });

    expect(sentDays()).toEqual([2, 4]);
  });

  it("isn't handled again by a screen mounted anew", async () => {
    await launch();
    await askForPlan(4);
    await answered(1);

    // Losing Pro and getting it back each mounts the Conversation again.
    await go(() => fakeRevenueCat.setFree());
    await go(() => fakeRevenueCat.setPro("renewing"));

    expect(sentDays()).toEqual([4]);
    expect(fakeRevenueCat.paywalls).toBe(0);
    expect(composer().props.value).toBe("");
  });

  it("waits for a running turn, each one handed over meanwhile", async () => {
    await launch();

    const release = fakeArnold.holdNextToolCall(
      { name: "get_plans", output: [] },
      { narration: "Looking at your plans" }
    );

    await askForPlan(2);
    await until(() => screen.queryByText(/Looking at your plans/u) !== null);
    await askForPlan(2);
    await askForPlan(4);

    expect(sentDays()).toEqual([2]);

    await act(async () => {
      release();
      await Promise.resolve();
    });
    await answered(3);

    expect(sentDays()).toEqual([2, 2, 4]);
  });
});

describe("the tab a plan request opens", () => {
  beforeEach(() => {
    fakeRevenueCat.setPro("renewing");
  });

  /** What native was asked for in each commit with the router on Arnold. */
  const askedOnArnold = () =>
    mockTabCommits.flatMap(({ asked, tab }) => (tab === "arnold" ? asked : []));

  // expo-router asked native in a later, low-priority render, which a
  // streaming answer kept from ever running, so the app stayed on the Workout
  // tab (FIT-1438). Jest runs that render as soon as it can, so what shows it
  // is the commit before: the router on Arnold, native still asked for Home.
  it("is asked of native in the commit that moves the router, also while Arnold answers", async () => {
    await launch();

    const release = fakeArnold.holdNextToolCall(
      { name: "get_plans", output: [] },
      { narration: "Looking at your plans" }
    );

    await askForPlan(2);
    await until(() => screen.queryByText(/Looking at your plans/u) !== null);
    await tapTab("(home)/index");
    mockTabCommits.length = 0;
    await askForPlan(4);

    expect(new Set(askedOnArnold())).toEqual(new Set(["arnold"]));
    expect(sentDays()).toEqual([2]);

    await act(async () => {
      release();
      await Promise.resolve();
    });
    await answered(2);

    expect(sentDays()).toEqual([2, 4]);
  });

  it("is asked of native in that commit when he's idle", async () => {
    await launch();
    mockTabCommits.length = 0;
    await askForPlan(2);

    expect(new Set(askedOnArnold())).toEqual(new Set(["arnold"]));

    await answered(1);

    expect(sentDays()).toEqual([2]);
  });
});

describe("a free User's plan request", () => {
  it("goes into the composer behind the paywall once per tap", async () => {
    await launch();
    await askForPlan(2);

    expect(fakeRevenueCat.paywalls).toBe(1);
    expect(composer().props.value).toContain("Frequency: 2 days");

    await fireEvent.changeText(composer(), "");
    await askForPlan(2);

    expect(fakeRevenueCat.paywalls).toBe(2);
    expect(composer().props.value).toContain("Frequency: 2 days");

    await go(() => router.push("/exercises/bench-press"));
    await go(() => router.back());

    expect(fakeRevenueCat.paywalls).toBe(2);
    expect(sentDays()).toEqual([]);
  });
});
