/**
 * Arnold's Exercise card (ADR 0027, FIT-916), behind the Arnold redesign
 * flag: the real Arnold screen over the fake Arnold, whose turn calls
 * `show_exercises`, and the fake Public API's Exercise routes. One Exercise
 * is a card with its badges, several are rows of one card in Arnold's order,
 * each read as it is now in the App language: loading, shown, gone and
 * failed with Try Again. A tap opens the Exercise detail screen, and a send
 * announces the card.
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
import {
  EXERCISE_CARD,
  EXERCISE_LIST_CARD,
} from "~/components/chat/cards/exercise-card-result";
import { ARNOLD_CARDS } from "~/components/chat/cards/lookup";
import { setArnoldRedesignEnabled } from "~/lib/feature-flags";
import { storage } from "~/lib/mmkv";
import { setDeviceLanguages } from "~/test-utils/device-locales";
import { FAKE_ARNOLD_REPLY, fakeArnold } from "~/test-utils/fake-arnold";
import type { FakeToolCall } from "~/test-utils/fake-arnold";
import {
  EXERCISES_UNAVAILABLE,
  exercisesRateLimited,
  failExercises,
  fakeExercise,
  serveExercises,
} from "~/test-utils/fake-exercises";
import {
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
  useUser: () => ({ user: { id: "user_arnold_exercise_card" } }),
}));

jest.mock("~/lib/clerk", () => ({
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

const BENCH = "dumbbell-bench-press";
const FLY = "dumbbell-fly";
const INCLINE = "incline-dumbbell-press";

const benchPress = (name = "Dumbbell Bench Press") =>
  fakeExercise(BENCH, {
    difficulty: "intermediate",
    equipment: ["dumbbell"],
    muscle_groups: ["chest", "triceps"],
    name,
    translations: {
      uk: { name: "Жим гантелей лежачи" },
    },
  });

const fly = fakeExercise(FLY, {
  equipment: ["dumbbell"],
  muscle_groups: ["chest"],
  name: "Dumbbell Fly",
  translations: { uk: { name: "Розведення гантелей" } },
});

const incline = fakeExercise(INCLINE, {
  equipment: ["dumbbell"],
  muscle_groups: ["chest", "shoulders"],
  name: "Incline Dumbbell Press",
  translations: { uk: { name: "Жим гантелей на похилій лаві" } },
});

const showExercises = (slugs: string[]): FakeToolCall => ({
  input: { exercise_slugs: slugs },
  name: "show_exercises",
  output: { exercise_slugs: slugs },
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

/** Forgets every Exercise the device kept, as a stale copy would be. */
const forgetKeptExercises = () => {
  for (const key of storage.getAllKeys()) {
    if (key.startsWith("exercises.")) {
      storage.remove(key);
    }
  }
};

beforeEach(() => {
  storage.clearAll();
  fileSystem.reset();
  resetStubRouter();
  fakeArnold.install();
  process.env.EXPO_PUBLIC_ARNOLD_URL = fakeArnold.baseUrl;
  process.env.EXPO_PUBLIC_API_URL = FAKE_PUBLIC_API_URL;
  setArnoldRedesignEnabled(true);
  serveExercises([benchPress(), fly, incline]);
});

afterEach(() => {
  process.env.EXPO_PUBLIC_API_URL = EXPO_PUBLIC_API_URL;
});

describe.each([
  {
    chestTriceps: "Chest, Triceps",
    composer: "Message Arnold",
    device: "en-US",
    failed: "Couldn't load this Exercise",
    failedList: "Couldn't load these Exercises",
    gone: "This Exercise isn't available anymore.",
    goneList: "These Exercises aren't available anymore.",
    intermediate: "Intermediate",
    loading: "Loading exercise",
    name: "English",
    names: ["Dumbbell Bench Press", "Incline Dumbbell Press", "Dumbbell Fly"],
    rateLimited: "Too many requests: please try again in 30 s.",
    send: "Send message",
    tryAgain: "Try Again",
  },
  {
    chestTriceps: "Груди, Трицепс",
    composer: "Повідомлення для Arnold",
    device: "uk-UA",
    failed: "Не вдалося завантажити вправу",
    failedList: "Не вдалося завантажити вправи",
    gone: "Ця вправа більше недоступна.",
    goneList: "Ці вправи більше недоступні.",
    intermediate: "Середній рівень",
    loading: undefined,
    name: "Ukrainian",
    names: [
      "Жим гантелей лежачи",
      "Жим гантелей на похилій лаві",
      "Розведення гантелей",
    ],
    rateLimited: undefined,
    send: "Надіслати повідомлення",
    tryAgain: "Спробувати ще раз",
  },
])("the Exercise card in $name", (copy) => {
  beforeEach(() => {
    setDeviceLanguages([copy.device]);
  });

  /** Sends `text` with Arnold's turn calling `call`, and waits for his answer. */
  const ask = async (
    call: FakeToolCall,
    { settles = true }: { settles?: boolean } = {}
  ) => {
    fakeArnold.callToolsNextTurn([call]);
    const user = userEvent.setup();
    await user.type(
      screen.getByPlaceholderText(copy.composer),
      "Show me exercises"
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
    await mount();
    await ask(showExercises([BENCH]));

    expect(fakeArnold.sent.at(-1)?.clientContext).toMatchObject({
      cards: expect.arrayContaining(["exercises"]),
    });
  });

  it("shows one Exercise as it is now, outside Arnold's bubble, opening its detail screen", async () => {
    await mount();
    await ask(showExercises([BENCH]));

    const card = within(screen.getByTestId(ARNOLD_CARDS)).getByTestId(
      EXERCISE_CARD
    );

    expect(within(card).getByText(copy.names[0] ?? "")).toBeTruthy();
    expect(within(card).getByText(copy.chestTriceps)).toBeTruthy();
    expect(within(card).getByText(copy.intermediate)).toBeTruthy();
    expect(within(card).getAllByTestId("equipment-badge")).toHaveLength(1);
    // Read as the Library's row reads it.
    expect(card.props.accessibilityLabel).toBe(
      `${copy.names[0]}, ${copy.chestTriceps}`
    );

    for (const bubble of screen.getAllByTestId(ARNOLD_BUBBLE)) {
      expect(within(bubble).queryByTestId(EXERCISE_CARD)).toBeNull();
    }

    await fireEvent.press(card);

    expect(pushedRoutes().map(({ pathname }) => pathname)).toEqual([
      `/exercises/${BENCH}`,
    ]);
  });

  it("lists several Exercises in Arnold's order, each opening its detail screen", async () => {
    await mount();
    await ask(showExercises([BENCH, INCLINE, FLY]));

    const card = screen.getByTestId(EXERCISE_LIST_CARD);
    const rows = within(card).getAllByRole("button");

    expect(
      rows.map((row) => within(row).getAllByText(/./u)[0]?.props.children)
    ).toEqual(copy.names);

    await fireEvent.press(rows[2]);

    expect(pushedRoutes().map(({ pathname }) => pathname)).toEqual([
      `/exercises/${FLY}`,
    ]);
  });

  it("shows its skeleton while the Exercise loads", async () => {
    const release = fakePublicApi.pause("GET /v1/exercises");
    await mount();
    await ask(showExercises([BENCH]), { settles: false });

    const skeleton = screen.getByTestId(ARNOLD_CARD_LOADING);

    expect(skeleton.props.accessibilityRole).toBe("progressbar");

    if (copy.loading) {
      expect(skeleton.props.accessibilityLabel).toBe(copy.loading);
    }

    release();
    await settle(queryClient);

    expect(screen.queryByTestId(ARNOLD_CARD_LOADING)).toBeNull();
    expect(screen.getByTestId(EXERCISE_CARD)).toBeTruthy();
  });

  it("says one Exercise is gone and links nowhere", async () => {
    serveExercises([fly, incline]);
    await mount();
    await ask(showExercises([BENCH]));

    expect(screen.getByTestId(ARNOLD_CARD_GONE)).toBeTruthy();
    expect(screen.getByText(copy.gone)).toBeTruthy();
    expect(screen.queryByTestId(EXERCISE_CARD)).toBeNull();
  });

  it("says a whole list is gone", async () => {
    serveExercises([]);
    await mount();
    await ask(showExercises([BENCH, FLY]));

    expect(screen.getByText(copy.goneList)).toBeTruthy();
  });

  it("keeps the rest of a list when one Exercise is gone, that one linking nowhere", async () => {
    serveExercises([benchPress(), incline]);
    await mount();
    await ask(showExercises([BENCH, FLY, INCLINE]));

    const card = screen.getByTestId(EXERCISE_LIST_CARD);

    expect(within(card).getAllByRole("button")).toHaveLength(2);
    expect(within(card).getByText(copy.gone)).toBeTruthy();
    expect(within(card).getByText("Dumbbell fly")).toBeTruthy();
  });

  it("fails with Try Again, which reads it again", async () => {
    failExercises(EXERCISES_UNAVAILABLE);
    await mount();
    await ask(showExercises([BENCH]));

    const failed = screen.getByTestId(ARNOLD_CARD_FAILED);

    expect(within(failed).getByText(copy.failed)).toBeTruthy();

    failExercises(null);
    await fireEvent.press(within(failed).getByText(copy.tryAgain));
    await settle(queryClient);

    expect(screen.queryByTestId(ARNOLD_CARD_FAILED)).toBeNull();
    expect(screen.getByTestId(EXERCISE_CARD)).toBeTruthy();
  });

  it("fails a list with its own title, and a 429 gives the wait", async () => {
    failExercises(exercisesRateLimited(30));
    await mount();
    await ask(showExercises([BENCH, FLY]));

    const failed = screen.getByTestId(ARNOLD_CARD_FAILED);

    expect(within(failed).getByText(copy.failedList)).toBeTruthy();

    if (copy.rateLimited) {
      expect(within(failed).getByText(copy.rateLimited)).toBeTruthy();
    }

    // Held back until the wait has passed.
    expect(
      within(failed).getByRole("button", { name: copy.tryAgain })
    ).toBeDisabled();
  });

  it("shows the Exercise as it is now in a reopened Conversation", async () => {
    await mount();
    await ask(showExercises([BENCH]));
    await screen.unmount();

    serveExercises([benchPress("Flat Dumbbell Press"), fly, incline]);
    forgetKeptExercises();
    setDeviceLanguages(["en-US"]);
    await mount();

    await waitFor(() => {
      expect(
        within(screen.getByTestId(EXERCISE_CARD)).getByText(
          "Flat Dumbbell Press"
        )
      ).toBeTruthy();
    });
  });
});

describe("with the Arnold redesign off", () => {
  it("draws no card and announces none", async () => {
    setArnoldRedesignEnabled(false);
    await mount();
    fakeArnold.callToolsNextTurn([showExercises([BENCH])]);
    const user = userEvent.setup();
    await user.type(screen.getByPlaceholderText("Message Arnold"), "Show me");
    await user.press(screen.getByLabelText("Send message"));
    await waitFor(() => {
      expect(screen.queryAllByText(FAKE_ARNOLD_REPLY).length).toBeGreaterThan(
        0
      );
    });
    await settle(queryClient);

    expect(screen.queryByTestId(ARNOLD_CARDS)).toBeNull();
    expect(fakeArnold.sent.at(-1)?.clientContext).not.toHaveProperty("cards");
  });
});
