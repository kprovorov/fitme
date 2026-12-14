/**
 * The Arnold Plan Proposal Scene's Conversation on the real Arnold screen,
 * with the real Scene content in English (pounds, the US region) and
 * Ukrainian (kilograms), over the replay the capture build reaches
 * (`capture/server/arnold-replay.ts`): the Scene's request arrives as the
 * route's `initialMessage` and goes out through the screen's own send;
 * Arnold's introduction and the shared Plan's new-Plan proposal come back,
 * still waiting, its first Routine open; folding it through its head, as the
 * Scene's flow does, leaves every Routine's head folded and the proposal
 * still waiting, with no answer sent and no Plan saved.
 */
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";
import { QueryClientProvider } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import {
  render,
  screen,
  userEvent,
  waitFor,
  within,
} from "@testing-library/react-native";
import type { ReactNode } from "react";
import { z } from "zod";

import ArnoldScreen from "~/app/(tabs)/arnold/index";
import { replayArnoldConversation } from "~/capture/server/arnold-replay";
import type {
  ArnoldReplay,
  ReplayConversation,
} from "~/capture/server/arnold-replay";
import {
  PLAN_PROPOSAL_CARD,
  PLAN_PROPOSAL_EXERCISE,
  PLAN_PROPOSAL_ROUTINE,
  PLAN_PROPOSAL_SAVED,
} from "~/components/chat/cards/plan-proposal-card";
import {
  PLAN_PROPOSAL_ACCEPT,
  PLAN_PROPOSAL_DECLINE,
  PLAN_PROPOSAL_ROUTINE_FOLDED,
  PLAN_PROPOSAL_ROUTINE_OPEN,
} from "~/components/chat/cards/plan-proposal-ids";
import { storage } from "~/lib/mmkv";
import { setDeviceLanguages } from "~/test-utils/device-locales";
import { FAKE_ARNOLD_URL, fakeArnold } from "~/test-utils/fake-arnold";
import { fakeExercise, serveExercises } from "~/test-utils/fake-exercises";
import {
  backend,
  FAKE_PUBLIC_API_URL,
  FAKE_USER_ID,
  fakePublicApi,
} from "~/test-utils/fake-public-api";
import { InAppLanguage } from "~/test-utils/in-app-language";
import type * as InMemoryFileSystem from "~/test-utils/in-memory-file-system";
import { loadMarketingContent } from "~/test-utils/marketing-content";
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
  useUser: () => ({ user: { id: "user_arnold_plan_proposal_scene" } }),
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
    useLocalSearchParams: () => stub.useStubParams(mockParams.current),
    useRouter: () => ({ ...stub.stubRouter, setParams: jest.fn() }),
  };
});

// Each test runs a whole turn through the real eve runtime.
jest.setTimeout(30_000);

const SCENE = "arnold-plan-proposal";

/** What the test reads of the Scene's content. */
const contentSchema = z.object({
  conversation: z.object({
    reply: z.string(),
    toolCalls: z.array(
      z.object({
        input: z.record(z.string(), z.json()),
        toolCallId: z.string(),
        toolName: z.string(),
      })
    ),
    userMessage: z.string(),
  }),
  plan: z.object({
    name: z.string(),
    routines: z.array(
      z.object({
        exercises: z.array(
          z.object({
            exercise_slug: z.string(),
            sets: z.array(
              z.object({
                reps_recommended: z.number(),
                weight_recommended: z.number(),
              })
            ),
          })
        ),
        name: z.string(),
      })
    ),
  }),
  profile: z.object({
    age: z.int(),
    gender: z.string(),
    height: z.number(),
    measurement_system: z.string(),
    weight: z.number(),
  }),
});

type SceneContent = z.infer<typeof contentSchema>;

let marketing: ReturnType<typeof loadMarketingContent>;

const contentIn = (appLanguage: string) =>
  contentSchema.parse(marketing.of(SCENE, appLanguage).content);

/** The Scene's Conversation, as the Scene hands it to the replay. */
const conversationOf = ({ conversation }: SceneContent): ReplayConversation =>
  conversation;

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

/** Each Routine head's name and whether it's open, as VoiceOver reads it. */
const heads = () =>
  screen.getAllByTestId(PLAN_PROPOSAL_ROUTINE).map((routine) => {
    const [head] = within(routine).getAllByRole("button");

    return {
      folded: head?.props.testID === PLAN_PROPOSAL_ROUTINE_FOLDED,
      label: String(head?.props.accessibilityLabel),
    };
  });

beforeAll(() => {
  marketing = loadMarketingContent([SCENE]);
});

beforeEach(() => {
  storage.clearAll();
  fileSystem.reset();
  resetStubRouter();
  backend.reset();
  process.env.EXPO_PUBLIC_ARNOLD_URL = FAKE_ARNOLD_URL;
  process.env.EXPO_PUBLIC_API_URL = FAKE_PUBLIC_API_URL;
});

afterEach(() => {
  process.env.EXPO_PUBLIC_API_URL = EXPO_PUBLIC_API_URL;
  mockParams.current = {};
});

describe.each([
  { device: "en-US", language: "en", locale: "en-US", unit: "lbs" },
  { device: "uk-UA", language: "uk", locale: "uk-UA", unit: "кг" },
])("the Plan Proposal Conversation in $language", (copy) => {
  beforeEach(() => {
    setDeviceLanguages([copy.device]);
  });

  it("sends the request and draws the introduction and the waiting proposal, which folds", async () => {
    const content = contentIn(copy.language);
    const conversation = conversationOf(content);
    const { plan, profile } = content;

    // The athlete's Profile sets the unit the card shows, as the Scene seeds it.
    backend.seedProfile(FAKE_USER_ID, profile);
    serveExercises(
      plan.routines.flatMap(({ exercises }) =>
        exercises.map(({ exercise_slug }) =>
          fakeExercise(exercise_slug, {
            name: `Example ${exercise_slug}`,
            translations: { uk: { name: `Приклад ${exercise_slug}` } },
          })
        )
      )
    );
    installReplay(conversation, copy.language);
    await open(conversation);

    await screen.findByTestId(PLAN_PROPOSAL_ACCEPT);
    await settle(queryClient);

    expect(replay.refusals()).toEqual([]);
    expect(fakeArnold.sent.map(({ text }) => text)).toEqual([
      conversation.userMessage,
    ]);
    expect(screen.getByText(conversation.userMessage)).toBeTruthy();
    expect(screen.getByText(conversation.reply)).toBeTruthy();

    const card = screen.getByTestId(PLAN_PROPOSAL_CARD);

    expect(within(card).getByRole("header")).toHaveTextContent(plan.name);
    // Every Routine in the Plan's order, only the first open.
    expect(heads().map(({ label }) => label.split(",")[0])).toEqual(
      plan.routines.map(({ name }) => name)
    );
    expect(heads().map(({ folded }) => folded)).toEqual([
      false,
      true,
      true,
      true,
    ]);

    // The first Exercise's targets, in the region's unit.
    const [first] = plan.routines[0]?.exercises ?? [];
    const [target] = first?.sets ?? [];

    const weight = new Intl.NumberFormat(copy.locale).format(
      target?.weight_recommended ?? 0
    );

    expect(
      within(card).getByText(
        `${first?.sets.length}×${target?.reps_recommended}×${weight}${copy.unit}`
      )
    ).toBeTruthy();

    // Folded through its head, as the Scene's flow does.
    await userEvent
      .setup()
      .press(screen.getByTestId(PLAN_PROPOSAL_ROUTINE_OPEN));

    expect(screen.queryByTestId(PLAN_PROPOSAL_ROUTINE_OPEN)).toBeNull();
    expect(screen.getAllByTestId(PLAN_PROPOSAL_ROUTINE_FOLDED)).toHaveLength(4);
    expect(screen.queryByTestId(PLAN_PROPOSAL_EXERCISE)).toBeNull();

    // Still waiting: both answers there, none sent, nothing saved.
    await waitFor(() => {
      expect(screen.getByTestId(PLAN_PROPOSAL_DECLINE)).toBeEnabled();
    });
    expect(screen.getByTestId(PLAN_PROPOSAL_ACCEPT)).toBeEnabled();
    expect(screen.queryByTestId(PLAN_PROPOSAL_SAVED)).toBeNull();
    expect(fakeArnold.responses).toEqual([]);
    expect(
      fakePublicApi.requests.filter(({ route }) =>
        /^(POST|PUT|PATCH|DELETE) \/v1\/plans/u.test(route)
      )
    ).toEqual([]);
  });
});
