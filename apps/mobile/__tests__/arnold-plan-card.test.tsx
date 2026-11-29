/**
 * Arnold's Plan card (ADR 0027, FIT-923), behind the Arnold redesign flag:
 * the real Arnold screen over the fake Arnold, whose turn calls `show_plan`,
 * and the fake Public API's Plans. The card shows the Plan as it is now, in
 * its four states, with the Active badge only while it's active and only the
 * details it has; a tap opens the Plan's screen.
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
import { PLAN_CARD } from "~/components/chat/cards/plan-card-result";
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
  useUser: () => ({ user: { id: "user_arnold_plan_card" } }),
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

const plan = (overrides: Partial<SeedPlan> = {}): SeedPlan => ({
  id: PLAN_ID,
  is_active: true,
  name: "Push Pull",
  workouts: [
    {
      exercises: [{ sets: 3, slug: "barbell-bench-press" }],
      id: "workout-a",
      name: "Upper A",
    },
    {
      exercises: [{ sets: 3, slug: "barbell-row" }],
      id: "workout-b",
      name: "Upper B",
    },
  ],
  ...overrides,
});

const showPlan = (planId = PLAN_ID): FakeToolCall => ({
  input: { plan_id: planId },
  name: "show_plan",
  output: { plan_id: planId },
});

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
});

afterEach(() => {
  process.env.EXPO_PUBLIC_API_URL = EXPO_PUBLIC_API_URL;
});

describe.each([
  {
    active: "Active",
    activeLabel:
      "Push Pull, Active plan, About Push Pull, Strength & Performance, Intermediate, 3× per week, Gym, 2 workouts, Upper A, Upper B",
    composer: "Message Arnold",
    device: "en-US",
    failed: "Couldn't load this Plan",
    gone: "This Plan isn't available anymore.",
    goal: "Strength & Performance",
    inactiveLabel:
      "Push Pull, About Push Pull, Strength & Performance, Intermediate, 3× per week, Gym, 2 workouts, Upper A, Upper B",
    level: "Intermediate",
    loading: "Loading plan",
    name: "English",
    place: "Gym",
    rateLimited: "Too many requests: please try again in 30 s.",
    send: "Send message",
    tryAgain: "Try Again",
    unsetLabel:
      "Push Pull, Active plan, 3× per week, 2 workouts, Upper A, Upper B",
  },
  {
    active: "Активний",
    activeLabel: undefined,
    composer: "Повідомлення для Arnold",
    device: "uk-UA",
    failed: "Не вдалося завантажити план",
    gone: "Цей план більше недоступний.",
    goal: "Сила та результативність",
    inactiveLabel: undefined,
    level: undefined,
    loading: "Завантаження плану",
    name: "Ukrainian",
    place: undefined,
    rateLimited: "Забагато запитів: спробуйте ще раз через 30 с.",
    send: "Надіслати повідомлення",
    tryAgain: "Спробувати ще раз",
    unsetLabel: undefined,
  },
])("the Plan card in $name", (copy) => {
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
      "Show me my plan"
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

  it("announces itself in every send", async () => {
    backend.seedPlan(plan());
    await mount();
    await ask(showPlan());

    expect(fakeArnold.sent.at(-1)?.clientContext).toMatchObject({
      cards: expect.arrayContaining(["plan"]),
    });
  });

  it("shows the active Plan outside Arnold's bubble, opening the Plan's screen", async () => {
    backend.seedPlan(plan());
    await mount();
    await ask(showPlan());

    const card = within(screen.getByTestId(ARNOLD_CARDS)).getByTestId(
      PLAN_CARD
    );

    expect(within(card).getByText("Push Pull")).toBeTruthy();
    expect(within(card).getByText(copy.active)).toBeTruthy();
    expect(within(card).getByText(copy.goal)).toBeTruthy();
    expect(within(card).getByText("Upper A")).toBeTruthy();
    expect(within(card).getByText("Upper B")).toBeTruthy();
    // One button, the card itself: no Save, no other action.
    expect(within(card).queryAllByRole("button")).toHaveLength(0);
    expect(card.props.accessibilityRole).toBe("button");

    if (copy.activeLabel) {
      expect(card.props.accessibilityLabel).toBe(copy.activeLabel);
    }

    for (const bubble of screen.getAllByTestId(ARNOLD_BUBBLE)) {
      expect(within(bubble).queryByTestId(PLAN_CARD)).toBeNull();
    }

    await fireEvent.press(card);

    expect(pushedRoutes().map(({ pathname }) => pathname)).toEqual([
      `/plans/${PLAN_ID}`,
    ]);
  });

  it("shows an inactive Plan without the Active badge", async () => {
    backend.seedPlan(plan({ is_active: false }));
    await mount();
    await ask(showPlan());

    const card = screen.getByTestId(PLAN_CARD);

    expect(within(card).queryByText(copy.active)).toBeNull();
    expect(within(card).getByText("Push Pull")).toBeTruthy();

    if (copy.inactiveLabel) {
      expect(card.props.accessibilityLabel).toBe(copy.inactiveLabel);
    }
  });

  it("leaves out the details a Plan hasn't got", async () => {
    backend.seedPlan(
      plan({
        description: null,
        experience_level: null,
        goal: null,
        place: null,
        workout_duration: null,
      })
    );
    await mount();
    await ask(showPlan());

    const card = screen.getByTestId(PLAN_CARD);

    expect(within(card).queryByText(copy.goal)).toBeNull();
    expect(within(card).queryByText("About Push Pull")).toBeNull();

    if (copy.unsetLabel) {
      expect(card.props.accessibilityLabel).toBe(copy.unsetLabel);
    }

    if (copy.level && copy.place) {
      expect(within(card).queryByText(copy.level)).toBeNull();
      expect(within(card).queryByText(copy.place)).toBeNull();
    }
  });

  it("shows its skeleton while the Plan loads", async () => {
    backend.seedPlan(plan());
    const release = fakePublicApi.pause("GET /v1/plans/{id}");
    await mount();
    await ask(showPlan(), { settles: false });

    await waitFor(() => {
      expect(screen.getByTestId(ARNOLD_CARD_LOADING)).toBeTruthy();
    });

    const skeleton = screen.getByTestId(ARNOLD_CARD_LOADING);

    expect(skeleton.props.accessibilityRole).toBe("progressbar");
    expect(skeleton.props.accessibilityLabel).toBe(copy.loading);

    release();
    await settle(queryClient);

    expect(screen.queryByTestId(ARNOLD_CARD_LOADING)).toBeNull();
    expect(screen.getByTestId(PLAN_CARD)).toBeTruthy();
  });

  it("says a deleted Plan is gone, with nothing to open", async () => {
    backend.seedPlan(plan({ deleted_at: "2026-11-01T10:00:00.000Z" }));
    await mount();
    await ask(showPlan());

    expect(screen.getByTestId(ARNOLD_CARD_GONE)).toBeTruthy();
    expect(screen.getByText(copy.gone)).toBeTruthy();
    expect(screen.queryByTestId(PLAN_CARD)).toBeNull();
  });

  it("says a Plan that's no longer the User's is gone", async () => {
    backend.seedPlan(plan({ user_id: "user_someone_else" }));
    await mount();
    await ask(showPlan());

    expect(screen.getByText(copy.gone)).toBeTruthy();
  });

  it("fails with Try Again, which reads it again", async () => {
    backend.seedPlan(plan());
    fakePublicApi.failNext("GET /v1/plans/{id}", { status: 503 });
    await mount();
    await ask(showPlan());

    const failed = screen.getByTestId(ARNOLD_CARD_FAILED);

    expect(within(failed).getByText(copy.failed)).toBeTruthy();

    await fireEvent.press(within(failed).getByText(copy.tryAgain));
    await settle(queryClient);

    expect(screen.queryByTestId(ARNOLD_CARD_FAILED)).toBeNull();
    expect(screen.getByTestId(PLAN_CARD)).toBeTruthy();
  });

  it("gives a 429's wait, holding Try Again back", async () => {
    backend.seedPlan(plan());
    fakePublicApi.failNext("GET /v1/plans/{id}", { status: 429 });
    await mount();
    await ask(showPlan());

    const failed = screen.getByTestId(ARNOLD_CARD_FAILED);

    expect(within(failed).getByText(copy.rateLimited)).toBeTruthy();
    expect(
      within(failed).getByRole("button", { name: copy.tryAgain })
    ).toBeDisabled();
  });

  it("shows the Plan as it is now in a reopened Conversation, renamed and activated", async () => {
    backend.seedPlan(plan({ is_active: false }));
    await mount();
    await ask(showPlan());

    expect(
      within(screen.getByTestId(PLAN_CARD)).queryByText(copy.active)
    ).toBeNull();

    await screen.unmount();

    const [seeded] = backend.plans;

    if (seeded) {
      seeded.name = "Push Pull Legs";
      seeded.is_active = true;
    }

    await mount();

    await waitFor(() => {
      expect(screen.getByText("Push Pull Legs")).toBeTruthy();
    });

    const card = screen.getByTestId(PLAN_CARD);

    expect(within(card).getByText(copy.active)).toBeTruthy();
    expect(within(card).queryByText("Push Pull")).toBeNull();
  });
});
