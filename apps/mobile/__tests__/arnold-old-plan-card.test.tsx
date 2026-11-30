/**
 * Arnold's old plan card (FIT-935): a Conversation saved before the Arnold
 * redesign shipped still holds `display_workout_plan` results, which the
 * screen still draws as the plan card, inside Arnold's bubble, with its Save.
 * The real Arnold screen over the fake Arnold, whose turn calls
 * `display_workout_plan`, closed and opened again so the card is drawn from
 * the saved Conversation alone, and the real card saving through the fake
 * Public API, in English and Ukrainian.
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
import type { WorkoutPlan } from "~/components/chat/workout-plan-card";
import { storage } from "~/lib/mmkv";
import { setDeviceLanguages } from "~/test-utils/device-locales";
import { FAKE_ARNOLD_REPLY, fakeArnold } from "~/test-utils/fake-arnold";
import { fakeExercise, serveExercises } from "~/test-utils/fake-exercises";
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
  useUser: () => ({ user: { id: "user_arnold_old_plan_card" } }),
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
    router: stub.stubRouter,
    Stack: { Screen: () => null },
    usePreventRemove: () => undefined,
    useLocalSearchParams: () => stub.useStubParams({}),
    useRouter: () => ({ ...stub.stubRouter, setParams: jest.fn() }),
  };
});

// Each test runs a whole turn through the real eve runtime.
jest.setTimeout(30_000);

/** What display_workout_plan answered: the plan card's own contract. */
const PLAN = {
  description: "Three days a week",
  frequencyPerWeek: 3,
  goal: "strength",
  name: "Strength Plan",
  workouts: [
    {
      dayLabel: "Day 1",
      exercises: [
        {
          exercise_slug: "bench-press",
          name: "Bench Press",
          reps: "8-10",
          restSeconds: 120,
          sets: 3,
        },
      ],
      name: "Push",
    },
  ],
} satisfies WorkoutPlan;

const { EXPO_PUBLIC_API_URL } = process.env;

let queryClient: QueryClient;

const mount = async () => {
  queryClient = createTestQueryClient();

  const view = await render(
    <QueryClientProvider client={queryClient}>
      <InAppLanguage>
        <ArnoldScreen />
      </InAppLanguage>
    </QueryClientProvider>
  );

  await settle(queryClient);

  return view;
};

beforeEach(() => {
  storage.clearAll();
  fileSystem.reset();
  resetStubRouter();
  fakeArnold.install();
  process.env.EXPO_PUBLIC_ARNOLD_URL = fakeArnold.baseUrl;
  process.env.EXPO_PUBLIC_API_URL = FAKE_PUBLIC_API_URL;
  backend.reset();
  serveExercises([fakeExercise("bench-press", { name: "Bench Press" })]);
});

afterEach(() => {
  process.env.EXPO_PUBLIC_API_URL = EXPO_PUBLIC_API_URL;
});

describe.each([
  {
    composer: "Message Arnold",
    device: "en-US",
    name: "English",
    save: "Save Plan",
    saved: "Plan Saved",
    send: "Send message",
  },
  {
    composer: "Повідомлення для Arnold",
    device: "uk-UA",
    name: "Ukrainian",
    save: "Зберегти план",
    saved: "План збережено",
    send: "Надіслати повідомлення",
  },
])("an old plan card in a saved Conversation, in $name", (copy) => {
  beforeEach(() => {
    setDeviceLanguages([copy.device]);
  });

  /** Has Arnold answer with a plan card, then closes the screen. */
  const saveConversationWithPlanCard = async () => {
    const { unmount } = await mount();
    fakeArnold.callToolsNextTurn([
      { input: PLAN, name: "display_workout_plan", output: PLAN },
    ]);
    const user = userEvent.setup();
    await user.type(screen.getByPlaceholderText(copy.composer), "Plan it");
    await user.press(screen.getByLabelText(copy.send));
    await waitFor(() => {
      expect(screen.getByText(FAKE_ARNOLD_REPLY)).toBeTruthy();
    });
    await settle(queryClient);
    await unmount();
    // Offline from here: the reopened screen can't read the card off
    // Arnold's stream, so it draws it from the saved Conversation alone.
    fakeArnold.failStreamOpens(1000);
  };

  it("draws it inside Arnold's bubble when the screen is opened again", async () => {
    await saveConversationWithPlanCard();
    await mount();

    await waitFor(() => {
      expect(screen.getByText("Strength Plan")).toBeTruthy();
    });

    const bubble = screen
      .getAllByTestId(ARNOLD_BUBBLE)
      .find((candidate) => within(candidate).queryByText("Strength Plan"));

    expect(bubble).toBeDefined();
    expect(
      within(bubble as NonNullable<typeof bubble>).getByText(copy.save)
    ).toBeTruthy();
  });

  it("saves the Plan from it, as the active one", async () => {
    await saveConversationWithPlanCard();
    await mount();
    await waitFor(() => {
      expect(screen.getByText(copy.save)).toBeTruthy();
    });

    await fireEvent.press(screen.getByText(copy.save));
    await settle(queryClient);

    expect(
      fakePublicApi.requests.filter(
        (request) => request.route === "POST /v1/plans"
      )
    ).toHaveLength(1);
    expect(screen.getByText(copy.saved)).toBeTruthy();
  });
});
