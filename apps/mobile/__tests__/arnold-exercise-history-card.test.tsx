/**
 * Arnold's Exercise history card (ADR 0027, FIT-927): the real Arnold screen
 * over the fake Arnold, whose turn calls `show_exercise_history`. The card
 * draws exactly what the tool answered, in the answer's weight unit, reading
 * none of its numbers; a tap opens the Exercise's detail screen, and a result
 * it can't read draws nothing.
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
  EXERCISE_HISTORY_CARD,
  EXERCISE_HISTORY_EMPTY,
  EXERCISE_HISTORY_ENTRY,
  EXERCISE_HISTORY_RECORD,
} from "~/components/chat/cards/exercise-history-card-result";
import { ARNOLD_CARDS } from "~/components/chat/cards/lookup";
import { storage } from "~/lib/mmkv";
import { setDeviceLanguages } from "~/test-utils/device-locales";
import { FAKE_ARNOLD_REPLY, fakeArnold } from "~/test-utils/fake-arnold";
import type { FakeToolCall } from "~/test-utils/fake-arnold";
import { fakeExercise, serveExercises } from "~/test-utils/fake-exercises";
import {
  backend,
  FAKE_USER_ID,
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
  useUser: () => ({ user: { id: "user_arnold_exercise_history_card" } }),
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

const BENCH = "dumbbell-bench-press";
const PUSH_UP = "push-up";
const THIS_YEAR = new Date().getUTCFullYear();

const set = (
  id: string,
  order: number,
  reps: number | null,
  weight: number | null
) => ({
  id,
  note: null,
  order,
  reps_completed: reps,
  reps_recommended: 10,
  weight_completed: weight,
  weight_recommended: weight ?? 0,
});

const entry = (
  id: string,
  startedAt: string,
  sets: ReturnType<typeof set>[],
  /** `null` for a Workout still open. */
  finishedAt: string | null = startedAt
) => ({
  id,
  sets,
  workout: {
    finished_at: finishedAt,
    id: `workout-${id}`,
    started_at: startedAt,
  },
});

/** What `show_exercise_history` answers for a Bench Press in kilograms. */
const benchHistory = (weightUnit: "kg" | "lbs" = "kg") => ({
  best_result: { reps: 6, weight: 80 },
  entries: [
    entry("e1", `${THIS_YEAR}-01-15T09:00:00Z`, [
      set("s1", 1, 8, 75),
      set("s2", 2, 6, 80),
      // A gap where a set was removed (ADR 0023).
      set("s3", 4, 5, 80),
    ]),
    entry("e2", "2025-10-22T09:00:00Z", [
      set("s4", 1, 6, 77.5),
      set("s5", 2, 6, 77.5),
    ]),
  ],
  exercise_slug: BENCH,
  name: "Dumbbell Bench Press",
  total: 2,
  weight_unit: weightUnit,
});

/**
 * The same answer as Arnold gave it before the app announced `workout`, each
 * entry's Workout under `session` (ADR 0036), as an older Conversation holds.
 */
const savedBenchHistory = () => {
  const history = benchHistory();

  return {
    ...history,
    entries: history.entries.map(({ workout, ...rest }) => ({
      ...rest,
      session: workout,
    })),
  };
};

/** A bodyweight Exercise: its sets log no weight, so there's no record. */
const pushUpHistory = () => ({
  best_result: null,
  entries: [
    entry("p1", "2025-10-29T09:00:00Z", [
      set("p1s1", 1, 12, null),
      set("p1s2", 2, 15, null),
    ]),
  ],
  exercise_slug: PUSH_UP,
  name: "Push Up",
  total: 1,
  weight_unit: "kg",
});

/** One Workout mixing a 0 kg set and a bodyweight set with more reps. */
const mixedBodyweightHistory = () => ({
  ...pushUpHistory(),
  entries: [
    entry("m1", "2025-10-29T09:00:00Z", [
      set("m1s1", 1, 20, 0),
      set("m1s2", 2, 25, null),
    ]),
  ],
});

/** A Workout with one Bench Press set, `day` of October 2025. */
const benchDay = (
  day: number,
  reps: number,
  weight: number,
  finishedAt?: string | null
) =>
  entry(
    `d${String(day)}`,
    `2025-10-${String(day)}T09:00:00Z`,
    [set(`d${String(day)}s1`, 1, reps, weight)],
    finishedAt
  );

/** The whole history of the Bench Press, newest first, its best 80 kg × 6. */
const wholeHistory = (...entries: ReturnType<typeof entry>[]) => ({
  ...benchHistory(),
  entries,
  total: entries.length,
});

/** `history` as Arnold might have answered it without `finished_at`. */
const withoutFinishedAt = (history: ReturnType<typeof wholeHistory>) => ({
  ...history,
  entries: history.entries.map(({ workout, ...rest }) => ({
    ...rest,
    workout: { id: workout.id, started_at: workout.started_at },
  })),
});

const emptyHistory = () => ({
  best_result: null,
  entries: [],
  exercise_slug: BENCH,
  name: "Dumbbell Bench Press",
  total: 0,
  weight_unit: "kg",
});

const benchPress = () =>
  fakeExercise(BENCH, {
    name: "Dumbbell Bench Press",
    translations: { uk: { name: "Жим гантелей лежачи" } },
  });

type ToolOutput = Extract<FakeToolCall, { output: unknown }>["output"];

const showHistory = (output: ToolOutput): FakeToolCall => ({
  input: { exercise_slug: BENCH },
  name: "show_exercise_history",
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
  fakeArnold.install();
  process.env.EXPO_PUBLIC_ARNOLD_URL = fakeArnold.baseUrl;
  process.env.EXPO_PUBLIC_API_URL = FAKE_PUBLIC_API_URL;
  backend.reset();
});

afterEach(() => {
  process.env.EXPO_PUBLIC_API_URL = EXPO_PUBLIC_API_URL;
});

describe.each([
  {
    bodyweightEntry: "2 sets · Bodyweight × 15",
    mixedEntry: "2 sets · Bodyweight × 25",
    composer: "Message Arnold",
    device: "en-US",
    empty: "No workouts with this Exercise yet.",
    entries: [
      ["Jan 15", "3 sets · 80 kg × 6"],
      ["October 22, 2025", "2 sets · 77.5 kg × 6"],
    ],
    kgLabel:
      "Dumbbell Bench Press history. Personal Record, 80 kilograms × 6. Jan 15: 3 sets, best 80 kilograms × 6. October 22, 2025: 2 sets, best 77.5 kilograms × 6",
    lbsEntry: "3 sets · 80 lbs × 6",
    lbsRecord: "80 lbs × 6",
    libraryName: "Dumbbell Bench Press",
    name: "English",
    pushUpLabel:
      "Push Up history. October 29, 2025: 2 sets, best Bodyweight × 15",
    record: "80 kg × 6",
    recordLabel: "Personal Record",
    send: "Send message",
  },
  {
    bodyweightEntry: "2 підходи · Власна вага × 15",
    mixedEntry: "2 підходи · Власна вага × 25",
    composer: "Повідомлення для Arnold",
    device: "uk-UA",
    empty: "Ще немає тренувань із цією вправою.",
    entries: [
      ["15 січ.", "3 підходи · 80 кг × 6"],
      ["22 жовтня 2025 р.", "2 підходи · 77,5 кг × 6"],
    ],
    kgLabel:
      "Історія: Жим гантелей лежачи. Особистий рекорд, 80 кілограмів × 6. 15 січ.: 3 підходи, найкраще 80 кілограмів × 6. 22 жовтня 2025 р.: 2 підходи, найкраще 77,5 кілограма × 6",
    lbsEntry: "3 підходи · 80 фунт × 6",
    lbsRecord: "80 фунт × 6",
    libraryName: "Жим гантелей лежачи",
    name: "Ukrainian",
    pushUpLabel:
      "Історія: Push Up. 29 жовтня 2025 р.: 2 підходи, найкраще Власна вага × 15",
    record: "80 кг × 6",
    recordLabel: "Особистий рекорд",
    send: "Надіслати повідомлення",
  },
])("the Exercise history card in $name", (copy) => {
  beforeEach(() => {
    setDeviceLanguages([copy.device]);
  });

  /** Sends a message with Arnold's turn calling `show_exercise_history`. */
  const ask = async (output: ToolOutput) => {
    fakeArnold.callToolsNextTurn([showHistory(output)]);
    const user = userEvent.setup();
    await user.type(
      screen.getByPlaceholderText(copy.composer),
      "How is my bench press going?"
    );
    await user.press(screen.getByLabelText(copy.send));
    await waitFor(() => {
      expect(screen.queryAllByText(FAKE_ARNOLD_REPLY).length).toBeGreaterThan(
        0
      );
    });
    await settle(queryClient);
  };

  const entryTexts = () =>
    screen.getAllByTestId(EXERCISE_HISTORY_ENTRY).map((row) =>
      within(row)
        .getAllByText(/.+/u)
        .map((text) => text.props.children as string)
    );

  it("announces itself in every send", async () => {
    await mount();
    await ask(benchHistory());

    expect(fakeArnold.sent.at(-1)?.clientContext).toMatchObject({
      cards: expect.arrayContaining(["exercise_history"]),
    });
  });

  it("draws the answer's workouts and record outside Arnold's bubble, opening the Exercise", async () => {
    serveExercises([benchPress()]);
    // The Profile says pounds now: the card keeps the answer's kilograms.
    backend.seedProfile(FAKE_USER_ID, { measurement_system: "us" });
    await mount();
    await ask(benchHistory());

    const card = within(screen.getByTestId(ARNOLD_CARDS)).getByTestId(
      EXERCISE_HISTORY_CARD
    );

    expect(within(card).getByText(copy.libraryName)).toBeTruthy();
    expect(
      within(screen.getByTestId(EXERCISE_HISTORY_RECORD)).getByText(copy.record)
    ).toBeTruthy();
    expect(entryTexts()).toEqual(copy.entries);
    expect(card.props.accessibilityRole).toBe("button");
    expect(card.props.accessibilityLabel).toBe(copy.kgLabel);
    expect(card.props["sentry-label"]).toBe("arnold-exercise-history-card");

    for (const bubble of screen.getAllByTestId(ARNOLD_BUBBLE)) {
      expect(within(bubble).queryByTestId(EXERCISE_HISTORY_CARD)).toBeNull();
    }

    // None of its numbers were read: only the Exercise's name was asked for.
    expect(fakePublicApi.count("GET /v1/workout-exercises")).toBe(0);

    await fireEvent.press(card);

    expect(pushedRoutes().map(({ pathname }) => pathname)).toEqual([
      `/exercises/${BENCH}`,
    ]);
  });

  it("opens nothing for an Exercise the Library no longer has, still drawing its numbers", async () => {
    await mount();
    await ask(benchHistory());

    const card = screen.getByTestId(EXERCISE_HISTORY_CARD);

    // The name Arnold answered with stands in for the Library's.
    expect(within(card).getByText("Dumbbell Bench Press")).toBeTruthy();
    expect(entryTexts()).toEqual(copy.entries);
    expect(card.props.accessibilityRole).toBe("text");

    await fireEvent.press(card);

    expect(pushedRoutes()).toEqual([]);
  });

  it("names the Exercise in the App language from the Library", async () => {
    serveExercises([benchPress()]);
    await mount();
    await ask(benchHistory());

    expect(
      within(screen.getByTestId(EXERCISE_HISTORY_CARD)).getByText(
        copy.libraryName
      )
    ).toBeTruthy();
  });

  it("draws pounds from the answer, whatever the Profile says", async () => {
    backend.seedProfile(FAKE_USER_ID, { measurement_system: "metric" });
    await mount();
    await ask(benchHistory("lbs"));

    expect(
      within(screen.getByTestId(EXERCISE_HISTORY_RECORD)).getByText(
        copy.lbsRecord
      )
    ).toBeTruthy();
    expect(entryTexts()[0]?.[1]).toBe(copy.lbsEntry);
  });

  it("draws bodyweight sets with no record", async () => {
    await mount();
    await ask(pushUpHistory());

    expect(screen.queryByTestId(EXERCISE_HISTORY_RECORD)).toBeNull();
    expect(entryTexts()[0]?.[1]).toBe(copy.bodyweightEntry);
    expect(
      screen.getByTestId(EXERCISE_HISTORY_CARD).props.accessibilityLabel
    ).toBe(copy.pushUpLabel);
  });

  const recordShown = () => {
    const label = String(
      screen.getByTestId(EXERCISE_HISTORY_CARD).props.accessibilityLabel
    );

    const isDrawn = screen.queryByTestId(EXERCISE_HISTORY_RECORD) !== null;

    // Drawn and read together, or neither
    expect(label.includes(copy.recordLabel)).toBe(isDrawn);

    return isDrawn;
  };

  it("shows no record after a first-ever Workout: it's the baseline", async () => {
    await mount();
    await ask(wholeHistory(benchDay(10, 6, 80)));

    expect(recordShown()).toBe(false);
    expect(entryTexts()).toHaveLength(1);
  });

  it("shows the record once a second Workout beats the first", async () => {
    await mount();
    await ask(wholeHistory(benchDay(17, 6, 80), benchDay(10, 6, 77.5)));

    expect(recordShown()).toBe(true);
  });

  it("shows no record for a tie with the first Workout", async () => {
    await mount();
    await ask(wholeHistory(benchDay(17, 6, 80), benchDay(10, 6, 80)));

    expect(recordShown()).toBe(false);
  });

  it("takes an Exercise done twice in one Workout as one Workout", async () => {
    const [first, second] = [benchDay(10, 6, 77.5), benchDay(10, 6, 80)];

    await mount();
    await ask(wholeHistory(first, { ...second, id: "d10-again" }));

    expect(recordShown()).toBe(false);
  });

  it("leaves a Workout that isn't finished out of the record", async () => {
    await mount();
    await ask(wholeHistory(benchDay(17, 8, 85, null), benchDay(10, 6, 80)));

    expect(recordShown()).toBe(false);
  });

  it("replays the Workouts in the order they were finished", async () => {
    await mount();
    // The first one started was finished last, under the other's result
    await ask(
      wholeHistory(
        benchDay(17, 6, 80),
        benchDay(10, 6, 77.5, "2025-10-18T09:00:00Z")
      )
    );

    expect(recordShown()).toBe(false);
  });

  it("keeps the record of a history longer than the answer", async () => {
    await mount();
    await ask({ ...wholeHistory(benchDay(17, 6, 80)), total: 6 });

    expect(recordShown()).toBe(true);
  });

  it("keeps the record of an answer that doesn't say its total", async () => {
    const { total: _total, ...noTotal } = wholeHistory(benchDay(17, 6, 80));

    await mount();
    await ask(noTotal);

    expect(recordShown()).toBe(true);
  });

  it("keeps the record of an answer that doesn't say when a Workout finished", async () => {
    await mount();
    await ask(withoutFinishedAt(wholeHistory(benchDay(17, 6, 80))));

    expect(recordShown()).toBe(true);
  });

  it("takes an entry's best bodyweight set across 0 kg and unweighed sets", async () => {
    await mount();
    await ask(mixedBodyweightHistory());

    expect(entryTexts()[0]?.[1]).toBe(copy.mixedEntry);
  });

  it("draws a history saved with session as the same card, live and reopened", async () => {
    serveExercises([benchPress()]);
    await mount();
    await ask(savedBenchHistory());

    expect(entryTexts()).toEqual(copy.entries);
    expect(
      screen.getByTestId(EXERCISE_HISTORY_CARD).props.accessibilityLabel
    ).toBe(copy.kgLabel);

    await screen.unmount();
    await mount();

    await waitFor(() => {
      expect(screen.getByTestId(EXERCISE_HISTORY_CARD)).toBeTruthy();
    });
    expect(entryTexts()).toEqual(copy.entries);
  });

  it("draws nothing for a Workout's date it can't read", async () => {
    await mount();
    await ask({
      ...benchHistory(),
      entries: [entry("bad", "not a date", [set("x", 1, 5, 80)])],
    });

    expect(screen.queryByTestId(EXERCISE_HISTORY_CARD)).toBeNull();
    expect(screen.getAllByText(FAKE_ARNOLD_REPLY).length).toBeGreaterThan(0);
  });

  it("shows its empty state for an Exercise with no history", async () => {
    await mount();
    await ask(emptyHistory());

    const card = screen.getByTestId(EXERCISE_HISTORY_CARD);

    expect(within(card).getByTestId(EXERCISE_HISTORY_EMPTY)).toBeTruthy();
    expect(within(card).getByText(copy.empty)).toBeTruthy();
    expect(card.props.accessibilityLabel).toContain(copy.empty);
    expect(within(card).queryByTestId(EXERCISE_HISTORY_RECORD)).toBeNull();
    expect(within(card).queryByTestId(EXERCISE_HISTORY_ENTRY)).toBeNull();
  });

  it("draws nothing for a result it can't read", async () => {
    await mount();
    await ask({ entries: "a shape from a newer Arnold" });

    expect(screen.queryByTestId(EXERCISE_HISTORY_CARD)).toBeNull();
    expect(screen.getAllByText(FAKE_ARNOLD_REPLY).length).toBeGreaterThan(0);
  });

  it("shows the same numbers in a reopened Conversation", async () => {
    await mount();
    await ask(benchHistory());

    const before = entryTexts();

    await screen.unmount();
    await mount();

    await waitFor(() => {
      expect(screen.getByTestId(EXERCISE_HISTORY_CARD)).toBeTruthy();
    });

    expect(entryTexts()).toEqual(before);
    expect(fakePublicApi.count("GET /v1/workout-exercises")).toBe(0);
  });
});
