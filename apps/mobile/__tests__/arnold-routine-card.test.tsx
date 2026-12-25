/**
 * Arnold's Routine card (ADR 0027, ADR 0029): the real Arnold screen over the
 * fake Arnold, whose turn calls `show_routine` (or, in a Conversation saved
 * before 2.11.0, `show_workout`, whose result carried a `plan_id`), and the
 * fake Public API's Plans and Workout Sessions. That old result is never read
 * as a Workout, which `show_workout` names now (ADR 0036). The card shows the
 * Routine as it is now, read through its Plan, in its four states; Start
 * starts a Workout Session, Continue opens its own, another Routine's open
 * session blocks Start, and a tap opens the Routine screen. Its text says
 * Routine.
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
  ROUTINE_CARD,
  ROUTINE_CARD_MORE,
} from "~/components/chat/cards/routine-card-result";
import { WORKOUT_SESSION_CARD } from "~/components/chat/cards/workout-session-card-result";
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
  useUser: () => ({ user: { id: "user_arnold_routine_card" } }),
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
const UPPER_A = "routine-a";
const UPPER_B = "routine-b";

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
  routines: [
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

const showRoutine = (routineId = UPPER_A): FakeToolCall => ({
  input: { routine_id: routineId },
  name: "show_routine",
  output: { plan_id: PLAN_ID, routine_id: routineId },
});

/** The same card under its old name, as an older Conversation holds it. */
const showWorkout = (routineId = UPPER_A): FakeToolCall => ({
  input: { workout_id: routineId },
  name: "show_workout",
  output: { plan_id: PLAN_ID, workout_id: routineId },
});

/** Every card this build announces, in `@fitme/core`'s `arnoldCards` order. */
const ANNOUNCED_CARDS = [
  "exercises",
  "routine",
  "plan",
  "workout",
  "profile",
  "exercise_history",
  "weekly_goal",
  "lifetime_totals",
  "plan_proposal",
];

/** Opens a Workout Session of `routineId`, as the API would hold it. */
const openSessionOf = (id: string, routineId: string, routineName: string) => {
  backend.seed({ exercises: [], id, planId: PLAN_ID, routineId });

  const session = backend.session(id);

  if (session) {
    session.routineName = routineName;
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
    failed: "Couldn't load this Routine",
    gone: "This Routine isn't available anymore.",
    label: "Upper A, 6 exercises, 55 minutes",
    loading: "Loading plan",
    name: "English",
    openHint: "Opens the routine",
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
    failed: "Не вдалося завантажити комплекс",
    gone: "Цей комплекс більше недоступний.",
    label: undefined,
    loading: "Завантаження плану",
    name: "Ukrainian",
    openHint: "Відкриває комплекс",
    rateLimited: "Забагато запитів: спробуйте ще раз через 30 с.",
    send: "Надіслати повідомлення",
    startUpperA: "Почати: Upper A",
    startWorkout: "Почати тренування",
    tryAgain: "Спробувати ще раз",
  },
])("the Routine card in $name", (copy) => {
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

  /** The card's own button, opening the Routine screen. */
  const routineButton = (card: ReturnType<typeof screen.getByTestId>) => {
    const button = within(card)
      .getAllByRole("button")
      .find(({ props }) => props.accessibilityHint === copy.openHint);

    if (!button) {
      throw new Error("The card has no button opening the Routine");
    }

    return button;
  };

  it("is announced as routine in every send, beside workout and never workout_session", async () => {
    await mount();
    await ask(showRoutine());
    await ask(showRoutine(UPPER_B));

    expect(fakeArnold.sent).toHaveLength(2);

    for (const { clientContext } of fakeArnold.sent) {
      expect(clientContext).toMatchObject({ cards: ANNOUNCED_CARDS });
    }
  });

  it.each([
    { call: showRoutine, tool: "show_routine" },
    { call: showWorkout, tool: "show_workout" },
  ])(
    "shows the Routine of a $tool result outside Arnold's bubble, opening its Routine screen",
    async ({ call }) => {
      await mount();
      await ask(call());

      const card = within(screen.getByTestId(ARNOLD_CARDS)).getByTestId(
        ROUTINE_CARD
      );

      expect(within(card).getByText("Upper A")).toBeTruthy();
      // Four thumbnails, then the other two as "+2".
      expect(
        within(within(card).getByTestId(ROUTINE_CARD_MORE)).getByText("+2")
      ).toBeTruthy();

      if (copy.label) {
        expect(routineButton(card).props.accessibilityLabel).toBe(copy.label);
      }

      for (const bubble of screen.getAllByTestId(ARNOLD_BUBBLE)) {
        expect(within(bubble).queryByTestId(ROUTINE_CARD)).toBeNull();
      }

      await fireEvent.press(routineButton(card));

      expect(pushedRoutes().map(({ pathname }) => pathname)).toEqual([
        `/plans/${PLAN_ID}/routines/${UPPER_A}`,
      ]);
    }
  );

  it("starts a Workout Session and opens it", async () => {
    await mount();
    await ask(showRoutine());

    await fireEvent.press(
      screen.getByRole("button", { name: copy.startUpperA })
    );
    await settle(queryClient);

    const started = backend.sessions.find(
      ({ routine_id }) => routine_id === UPPER_A
    );

    expect(started).toBeDefined();
    expect(pushedRoutes().map(({ pathname }) => pathname)).toEqual([
      `/plans/${PLAN_ID}/routines/${UPPER_A}/workouts/${started?.id}`,
    ]);
  });

  it("reads Continue for its own open Workout Session, which it opens", async () => {
    openSessionOf("s-a", UPPER_A, "Upper A");
    await mount();
    await ask(showRoutine());

    expect(screen.queryByRole("button", { name: copy.startUpperA })).toBeNull();

    await fireEvent.press(
      screen.getByRole("button", { name: copy.continueUpperA })
    );

    expect(pushedRoutes().map(({ pathname }) => pathname)).toEqual([
      `/plans/${PLAN_ID}/routines/${UPPER_A}/workouts/s-a`,
    ]);
  });

  it("blocks Start while another Routine's session is open, and can open that one", async () => {
    openSessionOf("s-b", UPPER_B, "Upper B");
    await mount();
    await ask(showRoutine());

    const card = screen.getByTestId(ROUTINE_CARD);

    expect(
      within(card).getByRole("button", { name: copy.startWorkout })
    ).toBeDisabled();
    expect(within(card).getByText(copy.blocked)).toBeTruthy();

    await fireEvent.press(
      within(card).getByRole("button", { name: copy.continueBlocking })
    );

    expect(pushedRoutes().map(({ pathname }) => pathname)).toEqual([
      `/plans/${PLAN_ID}/routines/${UPPER_B}/workouts/s-b`,
    ]);
  });

  it("shows its skeleton while the Plan loads", async () => {
    const release = fakePublicApi.pause("GET /v1/plans/{id}");
    await mount();
    await ask(showRoutine(), { settles: false });

    await waitFor(() => {
      expect(screen.getByTestId(ARNOLD_CARD_LOADING)).toBeTruthy();
    });

    const skeleton = screen.getByTestId(ARNOLD_CARD_LOADING);

    expect(skeleton.props.accessibilityRole).toBe("progressbar");
    expect(skeleton.props.accessibilityLabel).toBe(copy.loading);

    release();
    await settle(queryClient);

    expect(screen.queryByTestId(ARNOLD_CARD_LOADING)).toBeNull();
    expect(screen.getByTestId(ROUTINE_CARD)).toBeTruthy();
  });

  it("says a Routine its Plan no longer has is gone, with nothing to start", async () => {
    await mount();
    await ask(showRoutine("routine-removed"));

    expect(screen.getByTestId(ARNOLD_CARD_GONE)).toBeTruthy();
    expect(screen.getByText(copy.gone)).toBeTruthy();
    expect(screen.queryByTestId(ROUTINE_CARD)).toBeNull();
  });

  it("says a Routine whose Plan was deleted is gone", async () => {
    backend.plans.length = 0;
    backend.seedPlan({ ...plan(), deleted_at: "2026-11-01T10:00:00.000Z" });
    await mount();
    await ask(showRoutine());

    expect(screen.getByText(copy.gone)).toBeTruthy();
  });

  it("fails with Try Again, which reads it again", async () => {
    fakePublicApi.failNext("GET /v1/plans/{id}", { status: 503 });
    await mount();
    await ask(showRoutine());

    const failed = screen.getByTestId(ARNOLD_CARD_FAILED);

    expect(within(failed).getByText(copy.failed)).toBeTruthy();

    await fireEvent.press(within(failed).getByText(copy.tryAgain));
    await settle(queryClient);

    expect(screen.queryByTestId(ARNOLD_CARD_FAILED)).toBeNull();
    expect(screen.getByTestId(ROUTINE_CARD)).toBeTruthy();
  });

  it("gives a 429's wait, holding Try Again back", async () => {
    fakePublicApi.failNext("GET /v1/plans/{id}", { status: 429 });
    await mount();
    await ask(showRoutine());

    const failed = screen.getByTestId(ARNOLD_CARD_FAILED);

    expect(within(failed).getByText(copy.rateLimited)).toBeTruthy();
    expect(
      within(failed).getByRole("button", { name: copy.tryAgain })
    ).toBeDisabled();
  });

  it.each([
    { call: showRoutine, tool: "show_routine" },
    { call: showWorkout, tool: "show_workout" },
  ])(
    "shows a $tool result's Routine as it is now in a reopened Conversation, renamed or removed",
    async ({ call }) => {
      await mount();
      await ask(call());
      await ask(call(UPPER_B));
      await screen.unmount();

      const [seeded] = backend.plans;
      const [upperA] = seeded?.routines ?? [];

      if (upperA) {
        upperA.name = "Upper A (heavy)";
      }

      if (seeded) {
        seeded.routines = seeded.routines.filter(({ id }) => id !== UPPER_B);
      }

      await mount();

      await waitFor(() => {
        expect(screen.getByText("Upper A (heavy)")).toBeTruthy();
      });
      expect(screen.getAllByTestId(ROUTINE_CARD)).toHaveLength(1);
      expect(screen.getByText(copy.gone)).toBeTruthy();
    }
  );

  it("never reads a show_workout result with a plan_id as a Workout, even one with that id", async () => {
    backend.seed({
      exercises: [{ name: "Bench Press", sets: [5] }],
      finished: true,
      id: UPPER_A,
    });
    await mount();
    await ask(showWorkout());

    expect(screen.getByTestId(ROUTINE_CARD)).toBeTruthy();
    expect(screen.queryByTestId(WORKOUT_SESSION_CARD)).toBeNull();
    expect(fakePublicApi.count("GET /v1/workout-sessions/{id}")).toBe(0);
  });

  it("starts the Routine of a show_workout result a saved Conversation holds", async () => {
    await mount();
    await ask(showWorkout());
    await screen.unmount();

    await mount();

    await waitFor(() => {
      expect(screen.getByTestId(ROUTINE_CARD)).toBeTruthy();
    });
    await settle(queryClient);

    await fireEvent.press(
      screen.getByRole("button", { name: copy.startUpperA })
    );
    await settle(queryClient);

    const started = backend.sessions.find(
      ({ routine_id }) => routine_id === UPPER_A
    );

    expect(started).toBeDefined();
    expect(pushedRoutes().map(({ pathname }) => pathname)).toEqual([
      `/plans/${PLAN_ID}/routines/${UPPER_A}/workouts/${started?.id}`,
    ]);
  });
});
