/**
 * Arnold's Weekly goal card (ADR 0027, FIT-928), behind the Arnold redesign
 * flag: the real Arnold screen over the fake Arnold, whose turn calls
 * `show_weekly_goal`. The card draws exactly the weeks the tool answered, in
 * the time zone Arnold counted them in, reading none of its numbers; a tap
 * opens History, and a result it can't read draws nothing.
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
import {
  fireEvent,
  render,
  screen,
  userEvent,
  waitFor,
  within,
} from "@testing-library/react-native";
import type { ReactNode } from "react";

import ArnoldScreen from "~/app/(tabs)/arnold/index";
import { ARNOLD_BUBBLE } from "~/components/chat";
import { ARNOLD_CARDS } from "~/components/chat/cards/lookup";
import {
  WEEKLY_GOAL_CARD,
  WEEKLY_GOAL_PIP,
  WEEKLY_GOAL_PROGRESS,
  WEEKLY_GOAL_STREAK,
  WEEKLY_GOAL_WEEK,
} from "~/components/chat/cards/weekly-goal-card-result";
import { setArnoldRedesignEnabled } from "~/lib/feature-flags";
import { storage } from "~/lib/mmkv";
import { setDeviceLanguages } from "~/test-utils/device-locales";
import { FAKE_ARNOLD_REPLY, fakeArnold } from "~/test-utils/fake-arnold";
import type { FakeToolCall } from "~/test-utils/fake-arnold";
import {
  backend,
  FAKE_PUBLIC_API_URL,
  fakePublicApi,
} from "~/test-utils/fake-public-api";
import { InAppLanguage } from "~/test-utils/in-app-language";
import type * as InMemoryFileSystem from "~/test-utils/in-memory-file-system";
import { createTestQueryClient, settle } from "~/test-utils/query-client";
import { resetStubRouter } from "~/test-utils/router-stub";

jest.mock("react-native-keyboard-controller", () =>
  jest.requireActual("react-native-keyboard-controller/jest")
);

jest.mock("react-native-worklets", () =>
  jest.requireActual("react-native-worklets/lib/module/mock")
);

// Animations as plain views and values: the screen's layout isn't under test.
jest.mock("react-native-reanimated", () => {
  const { View } =
    jest.requireActual<typeof import("react-native")>("react-native");

  const transition = { duration: () => transition };

  return {
    __esModule: true,
    default: {
      createAnimatedComponent: <T,>(component: T) => component,
      View,
    },
    createAnimatedComponent: <T,>(component: T) => component,
    FadeIn: transition,
    FadeOut: transition,
    runOnJS: <T,>(fn: T) => fn,
    useAnimatedProps: () => ({}),
    useAnimatedStyle: () => ({}),
    useDerivedValue: (fn: () => unknown) => ({ value: fn() }),
    useSharedValue: <T,>(value: T) => ({ value }),
    withTiming: <T,>(value: T) => value,
  };
});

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

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }),
}));

jest.mock("~/components/touchable-glass", () => {
  const { Pressable } =
    jest.requireActual<typeof import("react-native")>("react-native");

  return { TouchableGlass: Pressable };
});

jest.mock("~/components/markdown", () => {
  const { Text: RNText } =
    jest.requireActual<typeof import("react-native")>("react-native");

  return {
    ChatMarkdown: ({ children }: { children: string }) => (
      <RNText>{children}</RNText>
    ),
  };
});

jest.mock("~/components/symbol-image", () => ({ SymbolImage: () => null }));

jest.mock("~/components/ui/button", () =>
  jest.requireActual("~/test-utils/button-stub")
);

jest.mock("@clerk/expo", () => ({
  useUser: () => ({ user: { id: "user_arnold_weekly_goal_card" } }),
}));

jest.mock("~/lib/clerk", () => ({
  getCurrentUserId: jest.requireActual<
    typeof import("~/test-utils/signed-in-user")
  >("~/test-utils/signed-in-user").getCurrentUserId,
  getClerk: () => ({
    session: { getToken: () => Promise.resolve("fake-arnold-token") },
  }),
}));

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

const { fileSystem } = jest.requireActual<typeof InMemoryFileSystem>(
  "~/test-utils/in-memory-file-system"
);

jest.mock("expo-router/react-navigation", () => ({ useHeaderHeight: () => 0 }));

jest.mock("~/hooks/revenueCat", () => ({
  useIsProQuery: () => ({ data: true, isPending: false }),
}));

jest.mock("~/hooks/arnold-model", () => ({
  useSelectedArnoldModel: () => ({ model: undefined }),
}));

jest.mock("react-native-purchases-ui", () => ({
  __esModule: true,
  default: { presentPaywall: jest.fn() },
}));

jest.mock("expo-haptics", () => ({
  ImpactFeedbackStyle: { Light: "light" },
  impactAsync: jest.fn(),
}));

const mockNavigate = jest.fn();

jest.mock("expo-router", () => {
  const stub = jest.requireActual<typeof import("~/test-utils/router-stub")>(
    "~/test-utils/router-stub"
  );

  return {
    Link: stub.LinkStub,
    Stack: { Screen: () => null },
    usePreventRemove: () => undefined,
    useLocalSearchParams: () => stub.useStubParams({}),
    useRouter: () => ({
      ...stub.stubRouter,
      navigate: mockNavigate,
      setParams: jest.fn(),
    }),
  };
});

// Each test runs a whole turn through the real eve runtime.
jest.setTimeout(30_000);

type Kind = "firstPartial" | "tracked" | "unknown";

/**
 * A week as `show_weekly_goal` answers it: `start` is Monday 00:00 in Kyiv,
 * which is still Sunday in UTC, so a card reading it on the device's clock
 * would be a day early.
 */
const week = (
  start: string,
  count: number,
  goal: number | null,
  kind: Kind,
  current = false
) => ({
  count,
  current,
  goal,
  hit: goal !== null && count >= goal,
  kind,
  start,
});

const answer = (weeks: ReturnType<typeof week>[], streak: number, goal = 3) => {
  const thisWeek = weeks.at(-1);

  return {
    goal,
    streak,
    this_week: {
      count: thisWeek?.count ?? 0,
      goal,
      hit: (thisWeek?.count ?? 0) >= goal,
    },
    time_zone: "Europe/Kyiv",
    weeks,
    weeks_hit: { eligible: 4, hit: 3 },
  };
};

/** Short of the goal this week, on a 3-week streak, one week over it. */
const onAStreak = () =>
  answer(
    [
      week("2026-10-04T21:00:00Z", 1, null, "unknown"),
      week("2026-10-11T21:00:00Z", 0, null, "unknown"),
      week("2026-10-18T21:00:00Z", 1, 3, "firstPartial"),
      week("2026-10-25T22:00:00Z", 3, 3, "tracked"),
      week("2026-11-01T22:00:00Z", 2, 3, "tracked"),
      week("2026-11-08T22:00:00Z", 4, 3, "tracked"),
      week("2026-11-15T22:00:00Z", 3, 3, "tracked"),
      week("2026-11-22T22:00:00Z", 2, 3, "tracked", true),
    ],
    3
  );

/** A Plan started last week: the goal hit this week, no streak yet. */
const justStarted = () =>
  answer(
    [
      week("2026-10-04T21:00:00Z", 0, null, "unknown"),
      week("2026-10-11T21:00:00Z", 0, null, "unknown"),
      week("2026-10-18T21:00:00Z", 0, null, "unknown"),
      week("2026-10-25T22:00:00Z", 0, null, "unknown"),
      week("2026-11-01T22:00:00Z", 0, null, "unknown"),
      week("2026-11-08T22:00:00Z", 2, null, "unknown"),
      week("2026-11-15T22:00:00Z", 1, 3, "firstPartial"),
      week("2026-11-22T22:00:00Z", 3, 3, "tracked", true),
    ],
    0
  );

type ToolOutput = Extract<FakeToolCall, { output: unknown }>["output"];

const showWeeklyGoal = (output: ToolOutput): FakeToolCall => ({
  input: {},
  name: "show_weekly_goal",
  output,
});

const { EXPO_PUBLIC_API_URL } = process.env;

let queryClient: QueryClient;

const mount = async (client = createTestQueryClient()) => {
  queryClient = client;
  await render(
    <QueryClientProvider client={queryClient}>
      <InAppLanguage>
        <ArnoldScreen />
      </InAppLanguage>
    </QueryClientProvider>
  );
  await settle(queryClient);
};

beforeEach(() => {
  storage.clearAll();
  fileSystem.reset();
  resetStubRouter();
  mockNavigate.mockClear();
  fakeArnold.install();
  process.env.EXPO_PUBLIC_ARNOLD_URL = fakeArnold.baseUrl;
  process.env.EXPO_PUBLIC_API_URL = FAKE_PUBLIC_API_URL;
  setArnoldRedesignEnabled(true);
  backend.reset();
});

afterEach(() => {
  jest.useRealTimers();
  process.env.EXPO_PUBLIC_API_URL = EXPO_PUBLIC_API_URL;
});

describe.each([
  {
    composer: "Message Arnold",
    device: "en-US",
    hitLabel:
      "Weekly goal. This week: 3 of 3 workouts, goal met. Week of November 16: 1 of 3 workouts, first tracked week. Week of November 9: 2 workouts, no goal recorded. Week of November 2: 0 workouts, no goal recorded",
    hitProgress: "3 of 3 workouts",
    hitWeeks: [
      ["Nov 16", "1 of 3"],
      ["Nov 9", "2 workouts"],
      ["Nov 2", "0 workouts"],
    ],
    name: "English",
    send: "Send message",
    streak: "3-week streak!",
    streakLabel:
      "Weekly goal. This week: 2 of 3 workouts, in progress. Weekly streak: 3 weeks. Week of November 16: 3 of 3 workouts, goal met. Week of November 9: 3 of 3 workouts, 1 over the goal, goal met. Week of November 2: 2 of 3 workouts, goal missed",
    streakProgress: "2 of 3 workouts",
    streakWeeks: [
      ["Nov 16", "3 of 3"],
      ["Nov 9", "3 of 3 +1"],
      ["Nov 2", "2 of 3"],
    ],
  },
  {
    composer: "Повідомлення для Arnold",
    device: "uk-UA",
    hitLabel:
      "Тижнева ціль. Цей тиждень: 3 з 3 тренувань, ціль досягнуто. Тиждень з 16 листопада: 1 з 3 тренувань, перший відстежений тиждень. Тиждень з 9 листопада: 2 тренування, ціль не записана. Тиждень з 2 листопада: 0 тренувань, ціль не записана",
    hitProgress: "3 з 3 тренувань",
    hitWeeks: [
      ["16 лист.", "1 з 3"],
      ["9 лист.", "2 тренування"],
      ["2 лист.", "0 тренувань"],
    ],
    name: "Ukrainian",
    send: "Надіслати повідомлення",
    streak: "Серія: 3 тижні!",
    streakLabel:
      "Тижнева ціль. Цей тиждень: 2 з 3 тренувань, триває. Серія тренувань: 3 тижні. Тиждень з 16 листопада: 3 з 3 тренувань, ціль досягнуто. Тиждень з 9 листопада: 3 з 3 тренувань, понад ціль: 1, ціль досягнуто. Тиждень з 2 листопада: 2 з 3 тренувань, ціль не досягнуто",
    streakProgress: "2 з 3 тренувань",
    streakWeeks: [
      ["16 лист.", "3 з 3"],
      ["9 лист.", "3 з 3 +1"],
      ["2 лист.", "2 з 3"],
    ],
  },
])("the Weekly goal card in $name", (copy) => {
  beforeEach(() => {
    setDeviceLanguages([copy.device]);
  });

  /** Sends a message with Arnold's turn calling `show_weekly_goal`. */
  const ask = async (output: ToolOutput) => {
    fakeArnold.callToolsNextTurn([showWeeklyGoal(output)]);
    const user = userEvent.setup();
    await user.type(
      screen.getByPlaceholderText(copy.composer),
      "How am I doing this week?"
    );
    await user.press(screen.getByLabelText(copy.send));
    await waitFor(() => {
      expect(screen.queryAllByText(FAKE_ARNOLD_REPLY).length).toBeGreaterThan(
        0
      );
    });
    await settle(queryClient);
  };

  const weekTexts = () =>
    screen.getAllByTestId(WEEKLY_GOAL_WEEK).map((row) =>
      within(row)
        .getAllByText(/.+/u)
        .map((text) => text.props.children as string)
    );

  const filledPips = () =>
    screen
      .getAllByTestId(WEEKLY_GOAL_PIP)
      .map((pip) => (pip.props.className as string).includes("bg-primary"));

  const readsNothing = () => {
    expect(fakePublicApi.count("GET /v1/weekly-goals")).toBe(0);
    expect(fakePublicApi.count("GET /v1/workout-sessions")).toBe(0);
  };

  it("announces itself in every send", async () => {
    await mount();
    await ask(onAStreak());

    expect(fakeArnold.sent.at(-1)?.clientContext).toMatchObject({
      cards: expect.arrayContaining(["weekly_goal"]),
    });
  });

  it("draws a week short of the goal with the streak outside Arnold's bubble, opening History", async () => {
    await mount();
    await ask(onAStreak());

    const card = within(screen.getByTestId(ARNOLD_CARDS)).getByTestId(
      WEEKLY_GOAL_CARD
    );

    expect(within(card).getByTestId(WEEKLY_GOAL_PROGRESS).props.children).toBe(
      copy.streakProgress
    );
    expect(within(card).getByText(copy.streak)).toBeTruthy();
    expect(filledPips()).toEqual([true, true, false]);
    // The weeks begin on the Monday Arnold counted them from, in Kyiv.
    expect(weekTexts()).toEqual(copy.streakWeeks);
    expect(card.props.accessibilityRole).toBe("button");
    expect(card.props.accessibilityLabel).toBe(copy.streakLabel);
    expect(card.props["sentry-label"]).toBe("arnold-weekly-goal-card");

    for (const bubble of screen.getAllByTestId(ARNOLD_BUBBLE)) {
      expect(within(bubble).queryByTestId(WEEKLY_GOAL_CARD)).toBeNull();
    }

    readsNothing();

    await fireEvent.press(card);

    expect(mockNavigate).toHaveBeenCalledWith("/history");
  });

  it("draws a week that hit the goal, no streak and the weeks before tracking", async () => {
    await mount();
    await ask(justStarted());

    const card = screen.getByTestId(WEEKLY_GOAL_CARD);

    expect(within(card).getByTestId(WEEKLY_GOAL_PROGRESS).props.children).toBe(
      copy.hitProgress
    );
    expect(within(card).queryByTestId(WEEKLY_GOAL_STREAK)).toBeNull();
    expect(filledPips()).toEqual([true, true, true]);
    expect(weekTexts()).toEqual(copy.hitWeeks);
    expect(card.props.accessibilityLabel).toBe(copy.hitLabel);
    readsNothing();
  });

  it("reads this week against the Plan's goal when the week began without one", async () => {
    await mount();
    await ask({
      ...answer(
        [
          week("2026-11-15T22:00:00Z", 0, null, "unknown"),
          week("2026-11-22T22:00:00Z", 2, null, "unknown", true),
        ],
        0
      ),
    });

    const card = screen.getByTestId(WEEKLY_GOAL_CARD);

    expect(within(card).getByTestId(WEEKLY_GOAL_PROGRESS).props.children).toBe(
      copy.streakProgress
    );
    expect(card.props.accessibilityLabel).toContain(
      `. ${copy.streakProgress}.`
    );
  });

  it("draws nothing for a result it can't read", async () => {
    await mount();
    await ask({ weeks: "a shape from a newer Arnold" });

    expect(screen.queryByTestId(WEEKLY_GOAL_CARD)).toBeNull();
    expect(screen.getAllByText(FAKE_ARNOLD_REPLY).length).toBeGreaterThan(0);
  });

  it("draws nothing for a week it can't date", async () => {
    await mount();
    await ask({
      ...onAStreak(),
      weeks: [week("not a date", 1, 3, "tracked", true)],
    });

    expect(screen.queryByTestId(WEEKLY_GOAL_CARD)).toBeNull();
  });

  it("shows the same numbers in a reopened Conversation a week later", async () => {
    await mount();
    await ask(onAStreak());

    const before = {
      label: screen.getByTestId(WEEKLY_GOAL_CARD).props.accessibilityLabel,
      weeks: weekTexts(),
    };

    await screen.unmount();
    // Only the clock moves on: every timer stays real for the runtime.
    jest.useFakeTimers({
      doNotFake: [
        "hrtime",
        "nextTick",
        "performance",
        "queueMicrotask",
        "requestAnimationFrame",
        "cancelAnimationFrame",
        "requestIdleCallback",
        "cancelIdleCallback",
        "setImmediate",
        "clearImmediate",
        "setInterval",
        "clearInterval",
        "setTimeout",
        "clearTimeout",
      ],
      now: Date.now() + 7 * 86_400_000,
    });
    await mount();

    await waitFor(() => {
      expect(screen.getByTestId(WEEKLY_GOAL_CARD)).toBeTruthy();
    });

    expect(screen.getByTestId(WEEKLY_GOAL_CARD).props.accessibilityLabel).toBe(
      before.label
    );
    expect(weekTexts()).toEqual(before.weeks);
    readsNothing();
  });
});
