/**
 * Arnold's Workout card (ADR 0027, FIT-925): the real Arnold screen over the
 * fake Arnold, whose turn calls `show_workout` (or, in a Conversation saved
 * before the app announced `workout`, `show_workout_session`, ADR 0036), and
 * the fake Public API's Workout Sessions. The card is History's row on a card,
 * showing the Workout Session as it is now in its four states, with the PR
 * badge only when it earned one; a tap opens its Workout Summary, or an open
 * one's session screen.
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
import { ROUTINE_CARD } from "~/components/chat/cards/routine-card-result";
import { WORKOUT_SESSION_CARD } from "~/components/chat/cards/workout-session-card-result";
import { storage } from "~/lib/mmkv";
import { setDeviceLanguages } from "~/test-utils/device-locales";
import { FAKE_ARNOLD_REPLY, fakeArnold } from "~/test-utils/fake-arnold";
import type { FakeToolCall } from "~/test-utils/fake-arnold";
import {
  backend,
  FAKE_PUBLIC_API_URL,
  FAKE_USER_ID,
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
  useUser: () => ({ user: { id: "user_arnold_workout_session_card" } }),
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

const SESSION_ID = "session-1";

/** A spoken label with its no-break spaces (`1 000` in Ukrainian) as spaces. */
const spaced = (label: unknown) => String(label).replaceAll(/\s/gu, " ");

/** A Workout Session of `Workout session-1` with two sets of 100 kg × 5. */
const seedSession = ({ finished = true }: { finished?: boolean } = {}) => {
  backend.seed({
    exercises: [{ name: "Bench Press", sets: [5, 5, null] }],
    finished,
    id: SESSION_ID,
  });

  for (const set of backend.sets) {
    if (set.reps_completed !== null) {
      set.weight_completed = 100;
    }
  }
};

const earnRecord = () => {
  backend.personalRecords.push({
    exercise_slug: "bench-press",
    kind: "weight",
    reps: 5,
    weight: 100,
    workout_session_id: SESSION_ID,
  });
};

type ToolOutput = Extract<FakeToolCall, { output: unknown }>["output"];

const showWorkout = (): FakeToolCall => ({
  input: { workout_id: SESSION_ID },
  name: "show_workout",
  output: { workout_id: SESSION_ID },
});

/** The same card under its old name, as an older Conversation holds it. */
const showSession = (): FakeToolCall => ({
  input: { workout_session_id: SESSION_ID },
  name: "show_workout_session",
  output: { workout_session_id: SESSION_ID },
});

/** Both tools, for what a result under either name draws. */
const BOTH_NAMES = [
  { call: showWorkout, tool: "show_workout" },
  { call: showSession, tool: "show_workout_session" },
];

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
});

afterEach(() => {
  process.env.EXPO_PUBLIC_API_URL = EXPO_PUBLIC_API_URL;
});

describe.each([
  {
    composer: "Message Arnold",
    device: "en-US",
    failed: "Couldn't load this Workout Session",
    gone: "This Workout Session isn't available anymore.",
    inProgress: "In progress",
    label: "Workout session-1, Thu, Oct 8, 1h 0min, 2 sets, 1,000 kilograms",
    labelWithRecord:
      "Workout session-1, Thu, Oct 8, 1h 0min, 2 sets, 1,000 kilograms. Personal record: Bench press, 100 kilograms × 5 reps",
    loading: "Loading workout session",
    name: "English",
    poundsRecord: "Bench press, 220.46 pounds × 5 reps",
    record: "PR",
    send: "Send message",
    tryAgain: "Try Again",
  },
  {
    composer: "Повідомлення для Arnold",
    device: "uk-UA",
    failed: "Не вдалося завантажити заняття",
    gone: "Це заняття більше недоступне.",
    inProgress: "Триває",
    label:
      "Workout session-1, чт, 8 жовт., 1 год 0 хв, 2 підходи, 1 000 кілограмів",
    labelWithRecord:
      "Workout session-1, чт, 8 жовт., 1 год 0 хв, 2 підходи, 1 000 кілограмів. Особистий рекорд: Bench press, 100 кілограмів × 5 повторень",
    loading: "Завантаження заняття",
    name: "Ukrainian",
    poundsRecord: "Bench press, 220,46 фунта × 5 повторень",
    record: "Рекорд",
    send: "Надіслати повідомлення",
    tryAgain: "Спробувати ще раз",
  },
])("the Workout Session card in $name", (copy) => {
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
      "How did my last workout go?"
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

  it("is announced as workout, never workout_session, in every send", async () => {
    seedSession();
    await mount();
    await ask(showWorkout());
    await ask(showSession());

    expect(fakeArnold.sent).toHaveLength(2);

    for (const { clientContext } of fakeArnold.sent) {
      expect(clientContext).toMatchObject({
        cards: expect.arrayContaining(["workout"]),
      });
      expect(clientContext).not.toMatchObject({
        cards: expect.arrayContaining(["workout_session"]),
      });
    }
  });

  it.each<{ output: ToolOutput; result: string }>([
    { output: {}, result: "no id" },
    { output: { workout_id: 7 }, result: "an id that isn't text" },
    { output: { plan_id: "plan-1" }, result: "a plan_id alone" },
    {
      output: { plan_id: null, workout_id: SESSION_ID },
      result: "a plan_id it can't read",
    },
  ])(
    "draws nothing for a show_workout result with $result",
    async (malformed) => {
      seedSession();
      await mount();
      await ask({ name: "show_workout", output: malformed.output });

      expect(screen.queryByTestId(WORKOUT_SESSION_CARD)).toBeNull();
      expect(screen.queryByTestId(ROUTINE_CARD)).toBeNull();
      expect(screen.queryByTestId(ARNOLD_CARD_GONE)).toBeNull();
      expect(screen.queryByTestId(ARNOLD_CARD_LOADING)).toBeNull();
      expect(fakePublicApi.count("GET /v1/workout-sessions/{id}")).toBe(0);
    }
  );

  it.each(BOTH_NAMES)(
    "shows a $tool result's Workout as History's row, outside Arnold's bubble, opening its Workout Summary",
    async ({ call }) => {
      seedSession();
      await mount();
      await ask(call());

      const card = within(screen.getByTestId(ARNOLD_CARDS)).getByTestId(
        WORKOUT_SESSION_CARD
      );

      expect(within(card).getByText(`Workout ${SESSION_ID}`)).toBeTruthy();
      expect(within(card).queryByText(copy.record)).toBeNull();
      expect(within(card).queryAllByRole("button")).toHaveLength(0);
      expect(card.props.accessibilityRole).toBe("button");
      expect(spaced(card.props.accessibilityLabel)).toBe(copy.label);

      for (const bubble of screen.getAllByTestId(ARNOLD_BUBBLE)) {
        expect(within(bubble).queryByTestId(WORKOUT_SESSION_CARD)).toBeNull();
      }

      await fireEvent.press(card);

      expect(pushedRoutes().map(({ pathname }) => pathname)).toEqual([
        `/workouts/${SESSION_ID}/summary`,
      ]);
    }
  );

  it("shows the PR badge, read by VoiceOver, for a session that earned a Personal record", async () => {
    seedSession();
    earnRecord();
    await mount();
    await ask(showWorkout());

    const card = screen.getByTestId(WORKOUT_SESSION_CARD);

    expect(within(card).getByText(copy.record)).toBeTruthy();
    expect(spaced(card.props.accessibilityLabel)).toBe(copy.labelWithRecord);
  });

  it("opens an open Workout Session's own screen", async () => {
    seedSession({ finished: false });
    await mount();
    await ask(showWorkout());

    const card = screen.getByTestId(WORKOUT_SESSION_CARD);

    expect(
      within(card).getByText(new RegExp(copy.inProgress, "u"))
    ).toBeTruthy();
    expect(String(card.props.accessibilityLabel)).toContain(copy.inProgress);

    await fireEvent.press(card);

    expect(pushedRoutes().map(({ pathname }) => pathname)).toEqual([
      `/plans/plan-1/routines/routine-of-${SESSION_ID}/workouts/${SESSION_ID}`,
    ]);
  });

  it("says an open session discarded elsewhere is gone, once the open session is read again", async () => {
    seedSession({ finished: false });
    await mount();
    await ask(showWorkout());

    expect(screen.getByTestId(WORKOUT_SESSION_CARD)).toBeTruthy();

    backend.sessions = backend.sessions.filter(({ id }) => id !== SESSION_ID);
    await queryClient.invalidateQueries({ queryKey: ["open-workout-session"] });
    await settle(queryClient);

    expect(screen.getByText(copy.gone)).toBeTruthy();
    expect(screen.queryByTestId(WORKOUT_SESSION_CARD)).toBeNull();
  });

  it("shows its skeleton while the session loads", async () => {
    seedSession();
    const release = fakePublicApi.pause("GET /v1/workout-sessions/{id}");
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
    expect(screen.getByTestId(WORKOUT_SESSION_CARD)).toBeTruthy();
  });

  it("says a deleted session is gone, with nothing to open", async () => {
    await mount();
    await ask(showWorkout());

    expect(screen.getByTestId(ARNOLD_CARD_GONE)).toBeTruthy();
    expect(screen.getByText(copy.gone)).toBeTruthy();
    expect(screen.queryByTestId(WORKOUT_SESSION_CARD)).toBeNull();
  });

  it("says a session that's another User's is gone", async () => {
    backend.seed({
      exercises: [{ name: "Bench Press", sets: [5] }],
      finished: true,
      id: SESSION_ID,
      userId: "user_someone_else",
    });
    await mount();
    await ask(showWorkout());

    expect(screen.getByText(copy.gone)).toBeTruthy();
  });

  it("offers Try Again when the read of a session ended elsewhere fails", async () => {
    seedSession({ finished: false });
    await mount();
    await ask(showWorkout());

    backend.sessions = backend.sessions.filter(({ id }) => id !== SESSION_ID);
    fakePublicApi.failNext("GET /v1/workout-sessions/{id}", { status: 503 });
    await queryClient.invalidateQueries({ queryKey: ["open-workout-session"] });
    await settle(queryClient);

    const failed = screen.getByTestId(ARNOLD_CARD_FAILED);

    expect(screen.queryByTestId(WORKOUT_SESSION_CARD)).toBeNull();

    await fireEvent.press(within(failed).getByText(copy.tryAgain));
    await settle(queryClient);

    expect(screen.getByText(copy.gone)).toBeTruthy();
  });

  it("reads the Personal records in History's own unit", async () => {
    seedSession();
    earnRecord();
    await mount();
    await ask(showWorkout());

    // The measurement system switched after the session was read: History's
    // next read answers its records in pounds, the session's stays in kg.
    backend.seedProfile(FAKE_USER_ID, { measurement_system: "us" });

    for (const record of backend.personalRecords) {
      record.weight = 220.46;
    }

    await queryClient.invalidateQueries({
      queryKey: ["workout-sessions-history"],
    });
    await settle(queryClient);

    expect(
      spaced(screen.getByTestId(WORKOUT_SESSION_CARD).props.accessibilityLabel)
    ).toContain(copy.poundsRecord);
  });

  it("fails with Try Again, which reads it again", async () => {
    seedSession();
    fakePublicApi.failNext("GET /v1/workout-sessions/{id}", { status: 503 });
    await mount();
    await ask(showWorkout());

    const failed = screen.getByTestId(ARNOLD_CARD_FAILED);

    expect(within(failed).getByText(copy.failed)).toBeTruthy();

    await fireEvent.press(within(failed).getByText(copy.tryAgain));
    await settle(queryClient);

    expect(screen.queryByTestId(ARNOLD_CARD_FAILED)).toBeNull();
    expect(screen.getByTestId(WORKOUT_SESSION_CARD)).toBeTruthy();
  });

  it.each(BOTH_NAMES)(
    "shows a $tool result's Workout as it is now in a reopened Conversation, a deleted one as gone",
    async ({ call }) => {
      seedSession();
      await mount();
      await ask(call());

      expect(screen.getByTestId(WORKOUT_SESSION_CARD)).toBeTruthy();

      await screen.unmount();
      await mount();

      await waitFor(() => {
        expect(screen.getByTestId(WORKOUT_SESSION_CARD)).toBeTruthy();
      });
      expect(
        spaced(
          screen.getByTestId(WORKOUT_SESSION_CARD).props.accessibilityLabel
        )
      ).toBe(copy.label);

      await screen.unmount();
      backend.sessions = backend.sessions.filter(({ id }) => id !== SESSION_ID);
      await mount();

      await waitFor(() => {
        expect(screen.getByText(copy.gone)).toBeTruthy();
      });
      expect(screen.queryByTestId(WORKOUT_SESSION_CARD)).toBeNull();
    }
  );
});

describe("the Workout Session card on a British device", () => {
  it("follows the device's region, as History does", async () => {
    setDeviceLanguages(["en-GB"]);
    seedSession();
    await mount();
    fakeArnold.callToolsNextTurn([showWorkout()]);
    const user = userEvent.setup();
    await user.type(screen.getByPlaceholderText("Message Arnold"), "Last one?");
    await user.press(screen.getByLabelText("Send message"));
    await waitFor(() => {
      expect(screen.getByTestId(WORKOUT_SESSION_CARD)).toBeTruthy();
    });

    expect(
      screen.getByTestId(WORKOUT_SESSION_CARD).props.accessibilityLabel
    ).toBe("Workout session-1, Thu 8 Oct, 1h 0min, 2 sets, 1,000 kilograms");
  });
});
