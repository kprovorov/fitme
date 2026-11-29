/**
 * Arnold's Workout card (ADR 0027, FIT-920), behind the Arnold redesign
 * flag: the real Arnold screen over the fake Arnold, whose turn calls
 * `show_workout`, and the fake Public API's Plans and Workout Sessions. The
 * card shows the Workout as it is now, read through its Plan, in its four
 * states; Start starts a Workout Session, Continue opens its own, another
 * Workout's open session blocks Start, and a tap opens the Workout screen.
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
import {
  ARNOLD_CARD_FAILED,
  ARNOLD_CARD_GONE,
  ARNOLD_CARD_LOADING,
} from "~/components/chat/cards/card-shell";
import { ARNOLD_CARDS } from "~/components/chat/cards/lookup";
import {
  WORKOUT_CARD,
  WORKOUT_CARD_MORE,
} from "~/components/chat/cards/workout-card-result";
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
import type { SeedPlan } from "~/test-utils/fake-public-api";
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
  useUser: () => ({ user: { id: "user_arnold_workout_card" } }),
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

jest.mock("expo-router", () => {
  const stub = jest.requireActual<typeof import("~/test-utils/router-stub")>(
    "~/test-utils/router-stub"
  );

  return {
    Link: stub.LinkStub,
    Stack: { Screen: () => null },
    usePreventRemove: () => undefined,
    useLocalSearchParams: () => stub.useStubParams({}),
    useRouter: () => ({ ...stub.stubRouter, setParams: jest.fn() }),
  };
});

// Each test runs a whole turn through the real eve runtime.
jest.setTimeout(30_000);

const PLAN_ID = "plan-1";
const UPPER_A = "workout-a";
const UPPER_B = "workout-b";

const SLUGS = [
  "barbell-bench-press",
  "dumbbell-fly",
  "overhead-press",
  "lat-pulldown",
  "barbell-row",
  "face-pull",
];

const plan = (): SeedPlan => ({
  id: PLAN_ID,
  is_active: true,
  name: "Push Pull",
  workout_duration: 55,
  workouts: [
    {
      exercises: SLUGS.map((slug) => ({ sets: 3, slug })),
      id: UPPER_A,
      name: "Upper A",
    },
    {
      exercises: SLUGS.slice(0, 2).map((slug) => ({ sets: 3, slug })),
      id: UPPER_B,
      name: "Upper B",
    },
  ],
});

const showWorkout = (workoutId = UPPER_A): FakeToolCall => ({
  input: { workout_id: workoutId },
  name: "show_workout",
  output: { plan_id: PLAN_ID, workout_id: workoutId },
});

/** Opens a Workout Session of `workoutId`, as the API would hold it. */
const openSessionOf = (id: string, workoutId: string, workoutName: string) => {
  backend.seed({ exercises: [], id, planId: PLAN_ID, workoutId });

  const session = backend.session(id);

  if (session) {
    session.workoutName = workoutName;
  }
};

const { EXPO_PUBLIC_API_URL } = process.env;

let queryClient: QueryClient;

const mount = async () => {
  queryClient = createTestQueryClient();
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
  fakeArnold.install();
  process.env.EXPO_PUBLIC_ARNOLD_URL = fakeArnold.baseUrl;
  process.env.EXPO_PUBLIC_API_URL = FAKE_PUBLIC_API_URL;
  setArnoldRedesignEnabled(true);
  backend.reset();
  backend.seedPlan(plan());
});

afterEach(() => {
  process.env.EXPO_PUBLIC_API_URL = EXPO_PUBLIC_API_URL;
});

describe.each([
  {
    blocked: "Finish or discard Upper B first",
    composer: "Message Arnold",
    continueBlocking: "Continue Upper B",
    continueUpperA: "Continue Upper A",
    device: "en-US",
    failed: "Couldn't load this Workout",
    gone: "This Workout isn't available anymore.",
    label: "Upper A, 6 exercises, 55 minutes",
    loading: "Loading plan",
    name: "English",
    openHint: "Opens the workout",
    rateLimited: "Too many requests: please try again in 30 s.",
    send: "Send message",
    startUpperA: "Start Upper A",
    startWorkout: "Start Workout",
    tryAgain: "Try Again",
  },
  {
    blocked: "Спершу завершіть або відкиньте «Upper B»",
    composer: "Повідомлення для Arnold",
    continueBlocking: "Продовжити «Upper B»",
    continueUpperA: "Продовжити: Upper A",
    device: "uk-UA",
    failed: "Не вдалося завантажити тренування",
    gone: "Це тренування більше недоступне.",
    label: undefined,
    loading: "Завантаження плану",
    name: "Ukrainian",
    openHint: "Відкриває тренування",
    rateLimited: "Забагато запитів: спробуйте ще раз через 30 с.",
    send: "Надіслати повідомлення",
    startUpperA: "Почати: Upper A",
    startWorkout: "Почати тренування",
    tryAgain: "Спробувати ще раз",
  },
])("the Workout card in $name", (copy) => {
  beforeEach(() => {
    setDeviceLanguages([copy.device]);
  });

  /** Sends a message with Arnold's turn calling `call`, and waits for his answer. */
  const ask = async (
    call: FakeToolCall,
    { settles = true }: { settles?: boolean } = {}
  ) => {
    fakeArnold.callToolsNextTurn([call]);
    const user = userEvent.setup();
    await user.type(
      screen.getByPlaceholderText(copy.composer),
      "Show me my next workout"
    );
    await user.press(screen.getByLabelText(copy.send));
    await waitFor(() => {
      expect(screen.queryAllByText(FAKE_ARNOLD_REPLY).length).toBeGreaterThan(
        0
      );
    });

    if (settles) {
      await settle(queryClient);
    }
  };

  /** The card's own button, opening the Workout screen. */
  const workoutButton = (card: ReturnType<typeof screen.getByTestId>) => {
    const button = within(card)
      .getAllByRole("button")
      .find(({ props }) => props.accessibilityHint === copy.openHint);

    if (!button) {
      throw new Error("The card has no button opening the Workout");
    }

    return button;
  };

  it("announces itself in every send", async () => {
    await mount();
    await ask(showWorkout());

    expect(fakeArnold.sent.at(-1)?.clientContext).toMatchObject({
      cards: expect.arrayContaining(["workout"]),
    });
  });

  it("shows the Workout outside Arnold's bubble, opening its Workout screen", async () => {
    await mount();
    await ask(showWorkout());

    const card = within(screen.getByTestId(ARNOLD_CARDS)).getByTestId(
      WORKOUT_CARD
    );

    expect(within(card).getByText("Upper A")).toBeTruthy();
    // Four thumbnails, then the other two as "+2".
    expect(
      within(within(card).getByTestId(WORKOUT_CARD_MORE)).getByText("+2")
    ).toBeTruthy();

    if (copy.label) {
      expect(workoutButton(card).props.accessibilityLabel).toBe(copy.label);
    }

    for (const bubble of screen.getAllByTestId(ARNOLD_BUBBLE)) {
      expect(within(bubble).queryByTestId(WORKOUT_CARD)).toBeNull();
    }

    await fireEvent.press(workoutButton(card));

    expect(pushedRoutes().map(({ pathname }) => pathname)).toEqual([
      `/plans/${PLAN_ID}/workouts/${UPPER_A}`,
    ]);
  });

  it("starts a Workout Session and opens it", async () => {
    await mount();
    await ask(showWorkout());

    await fireEvent.press(
      screen.getByRole("button", { name: copy.startUpperA })
    );
    await settle(queryClient);

    const started = backend.sessions.find(
      ({ workout_id }) => workout_id === UPPER_A
    );

    expect(started).toBeDefined();
    expect(pushedRoutes().map(({ pathname }) => pathname)).toEqual([
      `/plans/${PLAN_ID}/workouts/${UPPER_A}/sessions/${started?.id}`,
    ]);
  });

  it("reads Continue for its own open Workout Session, which it opens", async () => {
    openSessionOf("s-a", UPPER_A, "Upper A");
    await mount();
    await ask(showWorkout());

    expect(screen.queryByRole("button", { name: copy.startUpperA })).toBeNull();

    await fireEvent.press(
      screen.getByRole("button", { name: copy.continueUpperA })
    );

    expect(pushedRoutes().map(({ pathname }) => pathname)).toEqual([
      `/plans/${PLAN_ID}/workouts/${UPPER_A}/sessions/s-a`,
    ]);
  });

  it("blocks Start while another Workout's session is open, and can open that one", async () => {
    openSessionOf("s-b", UPPER_B, "Upper B");
    await mount();
    await ask(showWorkout());

    const card = screen.getByTestId(WORKOUT_CARD);

    expect(
      within(card).getByRole("button", { name: copy.startWorkout })
    ).toBeDisabled();
    expect(within(card).getByText(copy.blocked)).toBeTruthy();

    await fireEvent.press(
      within(card).getByRole("button", { name: copy.continueBlocking })
    );

    expect(pushedRoutes().map(({ pathname }) => pathname)).toEqual([
      `/plans/${PLAN_ID}/workouts/${UPPER_B}/sessions/s-b`,
    ]);
  });

  it("shows its skeleton while the Plan loads", async () => {
    const release = fakePublicApi.pause("GET /v1/plans/{id}");
    await mount();
    await ask(showWorkout(), { settles: false });

    await waitFor(() => {
      expect(screen.getByTestId(ARNOLD_CARD_LOADING)).toBeTruthy();
    });

    const skeleton = screen.getByTestId(ARNOLD_CARD_LOADING);

    expect(skeleton.props.accessibilityRole).toBe("progressbar");
    expect(skeleton.props.accessibilityLabel).toBe(copy.loading);

    release();
    await settle(queryClient);

    expect(screen.queryByTestId(ARNOLD_CARD_LOADING)).toBeNull();
    expect(screen.getByTestId(WORKOUT_CARD)).toBeTruthy();
  });

  it("says a Workout its Plan no longer has is gone, with nothing to start", async () => {
    await mount();
    await ask(showWorkout("workout-removed"));

    expect(screen.getByTestId(ARNOLD_CARD_GONE)).toBeTruthy();
    expect(screen.getByText(copy.gone)).toBeTruthy();
    expect(screen.queryByTestId(WORKOUT_CARD)).toBeNull();
  });

  it("says a Workout whose Plan was deleted is gone", async () => {
    backend.plans.length = 0;
    backend.seedPlan({ ...plan(), deleted_at: "2026-11-01T10:00:00.000Z" });
    await mount();
    await ask(showWorkout());

    expect(screen.getByText(copy.gone)).toBeTruthy();
  });

  it("fails with Try Again, which reads it again", async () => {
    fakePublicApi.failNext("GET /v1/plans/{id}", { status: 503 });
    await mount();
    await ask(showWorkout());

    const failed = screen.getByTestId(ARNOLD_CARD_FAILED);

    expect(within(failed).getByText(copy.failed)).toBeTruthy();

    await fireEvent.press(within(failed).getByText(copy.tryAgain));
    await settle(queryClient);

    expect(screen.queryByTestId(ARNOLD_CARD_FAILED)).toBeNull();
    expect(screen.getByTestId(WORKOUT_CARD)).toBeTruthy();
  });

  it("gives a 429's wait, holding Try Again back", async () => {
    fakePublicApi.failNext("GET /v1/plans/{id}", { status: 429 });
    await mount();
    await ask(showWorkout());

    const failed = screen.getByTestId(ARNOLD_CARD_FAILED);

    expect(within(failed).getByText(copy.rateLimited)).toBeTruthy();
    expect(
      within(failed).getByRole("button", { name: copy.tryAgain })
    ).toBeDisabled();
  });

  it("shows the Workout as it is now in a reopened Conversation, renamed or removed", async () => {
    await mount();
    await ask(showWorkout());
    await ask(showWorkout(UPPER_B));
    await screen.unmount();

    const [seeded] = backend.plans;
    const [upperA] = seeded?.workouts ?? [];

    if (upperA) {
      upperA.name = "Upper A (heavy)";
    }

    if (seeded) {
      seeded.workouts = seeded.workouts.filter(({ id }) => id !== UPPER_B);
    }

    await mount();

    await waitFor(() => {
      expect(screen.getByText("Upper A (heavy)")).toBeTruthy();
    });
    expect(screen.getAllByTestId(WORKOUT_CARD)).toHaveLength(1);
    expect(screen.getByText(copy.gone)).toBeTruthy();
  });
});
