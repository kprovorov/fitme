/**
 * The Arnold warmup Scene's Conversation on the real Arnold screen, over the
 * replay the capture build reaches (`capture/server/arnold-replay.ts`) and
 * the fake Public API's Exercises: the Scene's request arrives as the route's
 * `initialMessage`, goes out through the screen's own send, and Arnold's
 * replayed answer draws his reply and one single Exercise card per Exercise,
 * each with its thumbnail, name, Muscle groups and badges, never a list card.
 * A send that isn't the Scene's (another App language) gets no answer.
 */
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
  test,
} from "@jest/globals";
import { QueryClientProvider } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react-native";
import type { ReactNode } from "react";

import ArnoldScreen from "~/app/(tabs)/arnold/index";
import { replayArnoldConversation } from "~/capture/server/arnold-replay";
import type {
  ArnoldReplay,
  ReplayConversation,
} from "~/capture/server/arnold-replay";
import {
  EXERCISE_CARD,
  EXERCISE_LIST_CARD,
} from "~/components/chat/cards/exercise-card-result";
import { ARNOLD_CARDS } from "~/components/chat/cards/lookup";
import { EXERCISE_IMAGE } from "~/components/exercises/exercise-image";
import { storage } from "~/lib/mmkv";
import { setDeviceLanguages } from "~/test-utils/device-locales";
import { FAKE_ARNOLD_URL, fakeArnold } from "~/test-utils/fake-arnold";
import { fakeExercise, serveExercises } from "~/test-utils/fake-exercises";
import { FAKE_PUBLIC_API_URL } from "~/test-utils/fake-public-api";
import { InAppLanguage } from "~/test-utils/in-app-language";
import type * as InMemoryFileSystem from "~/test-utils/in-memory-file-system";
import { createTestQueryClient, settle } from "~/test-utils/query-client";
import { resetStubRouter } from "~/test-utils/router-stub";

/** The route's params, the Scene's request among them. */
const mockParams: { current: Record<string, string> } = { current: {} };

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
  useUser: () => ({ user: { id: "user_arnold_warmup_scene" } }),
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
    useLocalSearchParams: () => stub.useStubParams(mockParams.current),
    useRouter: () => ({ ...stub.stubRouter, setParams: jest.fn() }),
  };
});

// Each test runs a whole turn through the real eve runtime.
jest.setTimeout(30_000);

const CIRCLES = "example-arm-circles";
const ROTATION = "example-band-rotation";

/** Made-up Exercises: the repository is public. */
const EXERCISES = [
  fakeExercise(CIRCLES, {
    difficulty: "beginner",
    equipment: ["bodyweight"],
    muscle_groups: ["shoulders"],
    name: "Example Arm Circles",
    translations: { uk: { name: "Приклад кола руками" } },
  }),
  fakeExercise(ROTATION, {
    difficulty: "beginner",
    equipment: ["band"],
    muscle_groups: ["shoulders", "back"],
    name: "Example Band Rotation",
    translations: { uk: { name: "Приклад обертання з еспандером" } },
  }),
];

/** A sample of the Scene's Conversation in `language`, made up here. */
const sample = (language: "en" | "uk"): ReplayConversation => ({
  reply:
    language === "en"
      ? "Loosen your shoulders first. Two rounds of these."
      : "Спершу розімни плечі. Два кола цих вправ.",
  toolCalls: [CIRCLES, ROTATION].map((slug) => ({
    input: { exercise_slugs: [slug] },
    output: { exercise_slugs: [slug] },
    toolCallId: `call_warmup_${slug}`,
    toolName: "show_exercises",
  })),
  userMessage:
    language === "en"
      ? "What's a good warmup before my upper body workout?"
      : "Яка розминка підійде перед тренуванням верху тіла?",
});

const { EXPO_PUBLIC_API_URL } = process.env;

let queryClient: QueryClient;
let replay: ArnoldReplay;

/** Replays `conversation` where eve's client reaches Arnold. */
const installReplay = (conversation: ReplayConversation, language: string) => {
  replay = replayArnoldConversation(conversation, { language });
  fakeArnold.install();
  globalThis.fetch = async (input, init) =>
    await replay.fetch(
      input instanceof Request ? input.url : String(input),
      init
    );
};

/** Opens the Arnold screen on the Scene's route, its request as the param. */
const open = async (conversation: ReplayConversation) => {
  mockParams.current = { initialMessage: conversation.userMessage };
  queryClient = createTestQueryClient();
  await render(
    <QueryClientProvider client={queryClient}>
      <InAppLanguage>
        <ArnoldScreen />
      </InAppLanguage>
    </QueryClientProvider>
  );
};

beforeEach(() => {
  storage.clearAll();
  fileSystem.reset();
  resetStubRouter();
  process.env.EXPO_PUBLIC_ARNOLD_URL = FAKE_ARNOLD_URL;
  process.env.EXPO_PUBLIC_API_URL = FAKE_PUBLIC_API_URL;
  serveExercises(EXERCISES);
});

afterEach(() => {
  process.env.EXPO_PUBLIC_API_URL = EXPO_PUBLIC_API_URL;
  mockParams.current = {};
});

describe.each([
  {
    device: "en-US",
    difficulty: "Beginner",
    language: "en" as const,
    muscles: ["Shoulders", "Shoulders, Back"],
    names: ["Example Arm Circles", "Example Band Rotation"],
  },
  {
    device: "uk-UA",
    difficulty: "Початковий рівень",
    language: "uk" as const,
    muscles: ["Плечі", "Плечі, Спина"],
    names: ["Приклад кола руками", "Приклад обертання з еспандером"],
  },
])("the warmup Conversation in $language", (copy) => {
  beforeEach(() => {
    setDeviceLanguages([copy.device]);
  });

  it("sends the request and draws the reply and two single Exercise cards", async () => {
    const conversation = sample(copy.language);
    installReplay(conversation, copy.language);
    await open(conversation);

    await waitFor(() => {
      expect(screen.getAllByTestId(EXERCISE_CARD)).toHaveLength(2);
    });
    await settle(queryClient);

    expect(replay.refusals()).toEqual([]);
    expect(fakeArnold.sent.map(({ text }) => text)).toEqual([
      conversation.userMessage,
    ]);
    expect(screen.getByText(conversation.userMessage)).toBeTruthy();
    expect(screen.getByText(conversation.reply)).toBeTruthy();

    const cards = within(screen.getByTestId(ARNOLD_CARDS)).getAllByTestId(
      EXERCISE_CARD
    );

    expect(screen.queryByTestId(EXERCISE_LIST_CARD)).toBeNull();

    for (const [index, card] of cards.entries()) {
      const slug = [CIRCLES, ROTATION][index] ?? "";

      expect(within(card).getByText(copy.names[index] ?? "")).toBeTruthy();
      expect(within(card).getByText(copy.muscles[index] ?? "")).toBeTruthy();
      expect(within(card).getByTestId(EXERCISE_IMAGE).props.source).toEqual([
        { uri: expect.stringContaining(`/library/${slug}/`) },
      ]);
      expect(within(card).getByTestId("difficulty-badge")).toBeTruthy();
      expect(within(card).getByText(copy.difficulty)).toBeTruthy();
      expect(within(card).getAllByTestId("equipment-badge")).toHaveLength(1);
      // Read as the Library's row reads it: what the capture matches.
      expect(card.props.accessibilityLabel).toBe(
        `${copy.names[index]}, ${copy.muscles[index]}`
      );
    }
  });
});

test("gets no answer for a send in another App language than the Scene's", async () => {
  setDeviceLanguages(["uk-UA"]);
  const conversation = sample("uk");
  installReplay(conversation, "en");
  await open(conversation);

  await waitFor(() => {
    expect(replay.refusals()).toEqual(["a turn in uk, not en"]);
  });
  await settle(queryClient);

  expect(fakeArnold.sent).toEqual([]);
  expect(screen.queryByTestId(EXERCISE_CARD)).toBeNull();
  expect(screen.queryByText(conversation.reply)).toBeNull();
});
