import { arnoldCardIds } from "@fitme/core";
/**
 * Arnold's Lifetime totals card (ADR 0027, FIT-929), behind the Arnold
 * redesign flag: the real Arnold screen over the fake Arnold, whose turn calls
 * `show_lifetime_totals`. The card draws exactly the totals the tool answered,
 * in the weight unit it carries, reading none of its numbers; a tap opens
 * Profile, and a result it can't read draws nothing.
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
import { LIFETIME_TOTALS_CARD } from "~/components/chat/cards/lifetime-totals-card-result";
import { ARNOLD_CARDS } from "~/components/chat/cards/lookup";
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
import { pushedRoutes, resetStubRouter } from "~/test-utils/router-stub";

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
  useUser: () => ({ user: { id: "user_arnold_lifetime_totals_card" } }),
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

const HOUR = 3600;

const totals = (
  workoutCount: number,
  durationSeconds: number,
  volume: number,
  weightUnit: "kg" | "lbs"
) => ({
  duration_seconds: durationSeconds,
  volume,
  weight_unit: weightUnit,
  workout_count: workoutCount,
});

type ToolOutput = Extract<FakeToolCall, { output: unknown }>["output"];

const showLifetimeTotals = (output: ToolOutput): FakeToolCall => ({
  input: {},
  name: "show_lifetime_totals",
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
  process.env.EXPO_PUBLIC_API_URL = EXPO_PUBLIC_API_URL;
});

describe.each([
  {
    composer: "Message Arnold",
    device: "en-US",
    kg: {
      label:
        "Lifetime totals. Workouts: 128 workouts. Time: 96 hours. Volume: 412.8 tonnes",
      values: ["128", "Workouts", "96h", "Time", "412.8 t", "Volume"],
    },
    lbs: {
      label:
        "Lifetime totals. Workouts: 12 workouts. Time: 14 hours. Volume: 3.6 thousand pounds",
      values: ["12", "Workouts", "14h", "Time", "3.6K lbs", "Volume"],
    },
    name: "English",
    send: "Send message",
    short: {
      label:
        "Lifetime totals. Workouts: 1 workout. Time: 42 minutes. Volume: 850 kilograms",
      values: ["1", "Workouts", "42min", "Time", "850 kg", "Volume"],
    },
    zeros: {
      label:
        "Lifetime totals. Workouts: 0 workouts. Time: 0 hours. Volume: 0 kilograms",
      values: ["0", "Workouts", "0h", "Time", "0 kg", "Volume"],
    },
  },
  {
    composer: "Повідомлення для Arnold",
    device: "uk-UA",
    kg: {
      label:
        "Підсумки за весь час. Тренування: 128 тренувань. Час: 96 годин. Обсяг: 412,8 тонни",
      values: ["128", "Тренування", "96 год", "Час", "412,8 т", "Обсяг"],
    },
    lbs: {
      label:
        "Підсумки за весь час. Тренування: 12 тренувань. Час: 14 годин. Обсяг: 3,6 тисячі фунтів",
      values: ["12", "Тренування", "14 год", "Час", "3,6 тис. фунт", "Обсяг"],
    },
    name: "Ukrainian",
    send: "Надіслати повідомлення",
    short: {
      label:
        "Підсумки за весь час. Тренування: 1 тренування. Час: 42 хвилини. Обсяг: 850 кілограмів",
      values: ["1", "Тренування", "42 хв", "Час", "850 кг", "Обсяг"],
    },
    zeros: {
      label:
        "Підсумки за весь час. Тренування: 0 тренувань. Час: 0 годин. Обсяг: 0 кілограмів",
      values: ["0", "Тренування", "0 год", "Час", "0 кг", "Обсяг"],
    },
  },
])("the Lifetime totals card in $name", (copy) => {
  beforeEach(() => {
    setDeviceLanguages([copy.device]);
  });

  /** Sends a message with Arnold's turn calling `show_lifetime_totals`. */
  const ask = async (output: ToolOutput) => {
    fakeArnold.callToolsNextTurn([showLifetimeTotals(output)]);
    const user = userEvent.setup();
    await user.type(
      screen.getByPlaceholderText(copy.composer),
      "How much have I trained?"
    );
    await user.press(screen.getByLabelText(copy.send));
    await waitFor(() => {
      expect(screen.queryAllByText(FAKE_ARNOLD_REPLY).length).toBeGreaterThan(
        0
      );
    });
    await settle(queryClient);
  };

  /**
   * The card's values, each before its caption: hidden from accessibility
   * inside the card, which reads them as one element.
   */
  const shown = () =>
    within(screen.getByTestId(LIFETIME_TOTALS_CARD))
      .getAllByText(/.+/u, { includeHiddenElements: true })
      .map((text) => text.props.children as string);

  const label = () =>
    screen.getByTestId(LIFETIME_TOTALS_CARD).props.accessibilityLabel as string;

  const readsNothing = () => {
    expect(fakePublicApi.count("GET /v1/workout-sessions/totals")).toBe(0);
    expect(fakePublicApi.count("GET /v1/workout-sessions")).toBe(0);
  };

  it("announces every card but the Plan Proposal in every send", async () => {
    await mount();
    await ask(totals(128, 96 * HOUR, 412_800, "kg"));

    expect(fakeArnold.sent.at(-1)?.clientContext).toMatchObject({
      cards: arnoldCardIds.filter((id) => id !== "plan_proposal"),
    });
  });

  it("draws totals in kilograms outside Arnold's bubble, opening Profile", async () => {
    await mount();
    await ask(totals(128, 96 * HOUR, 412_800, "kg"));

    const card = within(screen.getByTestId(ARNOLD_CARDS)).getByTestId(
      LIFETIME_TOTALS_CARD
    );

    expect(shown()).toEqual(copy.kg.values);
    expect(card.props.accessibilityRole).toBe("button");
    expect(label()).toBe(copy.kg.label);
    expect(card.props["sentry-label"]).toBe("arnold-lifetime-totals-card");

    for (const bubble of screen.getAllByTestId(ARNOLD_BUBBLE)) {
      expect(within(bubble).queryByTestId(LIFETIME_TOTALS_CARD)).toBeNull();
    }

    readsNothing();

    await fireEvent.press(card);

    expect(pushedRoutes().map((route) => route.pathname)).toEqual(["/profile"]);
  });

  it("draws totals in pounds, the unit the answer carries", async () => {
    await mount();
    await ask(totals(12, 14 * HOUR + 20 * 60, 3640, "lbs"));

    expect(shown()).toEqual(copy.lbs.values);
    expect(label()).toBe(copy.lbs.label);
    readsNothing();
  });

  it("draws under an hour of training in minutes", async () => {
    await mount();
    await ask(totals(1, 42 * 60, 850, "kg"));

    expect(shown()).toEqual(copy.short.values);
    expect(label()).toBe(copy.short.label);
  });

  it("draws zeros for a User who hasn't trained yet", async () => {
    await mount();
    await ask(totals(0, 0, 0, "kg"));

    expect(shown()).toEqual(copy.zeros.values);
    expect(label()).toBe(copy.zeros.label);
  });

  it("draws nothing for a result it can't read", async () => {
    await mount();
    await ask({ totals: "a shape from a newer Arnold" });

    expect(screen.queryByTestId(LIFETIME_TOTALS_CARD)).toBeNull();
    expect(screen.getAllByText(FAKE_ARNOLD_REPLY).length).toBeGreaterThan(0);
  });

  it("shows the same numbers in a reopened Conversation after more training", async () => {
    await mount();
    await ask(totals(128, 96 * HOUR, 412_800, "kg"));

    const before = { label: label(), values: shown() };

    await screen.unmount();
    // The User trains more: the Public API's totals move on, the card doesn't.
    backend.seed({
      exercises: [{ name: "Bench Press", sets: [10, 8] }],
      finished: true,
      id: "more-training",
      startedAt: "2026-11-28T10:00:00.000Z",
    });
    await mount();

    await waitFor(() => {
      expect(screen.getByTestId(LIFETIME_TOTALS_CARD)).toBeTruthy();
    });

    expect(label()).toBe(before.label);
    expect(shown()).toEqual(before.values);
    readsNothing();
  });
});
