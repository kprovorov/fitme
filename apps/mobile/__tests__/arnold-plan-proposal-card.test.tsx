/**
 * Arnold's Plan Proposal card for a waiting change (ADR 0027, FIT-930),
 * behind the Arnold redesign flag: the real Arnold screen over the fake
 * Arnold, whose turn holds a `propose_plan` call for the User's approval, and
 * the fake Public API's Plan, which the card compares the proposal with. The
 * proposal is built from the fake's own rows, so each mark is the comparison
 * with the Plan as the fake holds it: a changed, an added and a removed set,
 * an added and a replaced Exercise, an added and a removed Workout, a changed
 * detail and the line for the Workouts left as they are. While the Plan
 * loads nothing is marked; when it can't be read the card says so.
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
  render,
  screen,
  userEvent,
  waitFor,
  within,
} from "@testing-library/react-native";
import type { ReactNode } from "react";

import ArnoldScreen from "~/app/(tabs)/arnold/index";
import { ARNOLD_BUBBLE } from "~/components/chat";
import { ARNOLD_CARDS } from "~/components/chat/cards/lookup";
import {
  PLAN_PROPOSAL_CARD,
  PLAN_PROPOSAL_DETAIL,
  PLAN_PROPOSAL_EXERCISE,
  PLAN_PROPOSAL_MARKS_UNAVAILABLE,
  PLAN_PROPOSAL_UNCHANGED,
  PLAN_PROPOSAL_WORKOUT,
} from "~/components/chat/cards/plan-proposal-card";
import { setArnoldRedesignEnabled } from "~/lib/feature-flags";
import { storage } from "~/lib/mmkv";
import { setDeviceLanguages } from "~/test-utils/device-locales";
import { fakeArnold } from "~/test-utils/fake-arnold";
import type { FakeToolCall } from "~/test-utils/fake-arnold";
import { fakeExercise, serveExercises } from "~/test-utils/fake-exercises";
import {
  backend,
  FAKE_PUBLIC_API_URL,
  fakePublicApi,
} from "~/test-utils/fake-public-api";
import type { SeedPlan } from "~/test-utils/fake-public-api";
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
  useUser: () => ({ user: { id: "user_arnold_plan_proposal_card" } }),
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

const set = (reps: number, weight: number) => ({
  reps_recommended: reps,
  rest_recommended: 90,
  weight_recommended: weight,
});

const PLAN: SeedPlan = {
  id: PLAN_ID,
  is_active: true,
  name: "4-Day Strength",
  workouts: [
    {
      exercises: [
        { sets: [set(8, 80), set(8, 80), set(8, 80)], slug: "squat" },
        { sets: [set(12, 35), set(12, 35)], slug: "leg-curl" },
      ],
      id: "lower-a",
      name: "Lower A",
    },
    {
      exercises: [{ sets: [set(5, 100)], slug: "bench" }],
      id: "upper-a",
      name: "Upper A",
    },
    {
      exercises: [{ sets: [set(10, 60)], slug: "row" }],
      id: "pull",
      name: "Pull",
    },
  ],
};

const EXERCISES = [
  ["squat", "Barbell Back Squat", "Присідання зі штангою"],
  ["leg-curl", "Seated Leg Curl", "Згинання ніг сидячи"],
  ["step-up", "Dumbbell Step-Up", "Зашагування з гантелями"],
  ["lunge", "Walking Lunge", "Випади в русі"],
  ["bench", "Bench Press", "Жим лежачи"],
  ["row", "Barbell Row", "Тяга штанги"],
  ["dip", "Dip", "Віджимання на брусах"],
] as const;

/** A proposed set: the read one's id, or none for a new set. */
const proposed = (
  read: { id: string } | null,
  reps: number,
  weight: number
) => {
  const shown = { ...set(reps, weight) };

  return read ? { ...shown, id: read.id } : shown;
};

/**
 * The proposal, built from the Plan as the fake holds it: Lower A's Squat
 * keeps its first set, changes its second, loses its third and gains one; its
 * Leg Curl is replaced by a Step-Up in place; a Lunge is added; Pull is
 * removed and Arms added; the Plan goes to 4 Workouts a week.
 */
const proposal = (): FakeToolCall["input"] => {
  const plan = backend.nestedPlan(PLAN);
  const [lower] = plan.workouts;
  const [squat, curl] = lower?.exercises ?? [];

  if (!lower || !squat || !curl) {
    throw new Error("The seeded Plan should have Lower A");
  }

  return {
    details: { frequency: 4 },
    plan_id: PLAN_ID,
    plan_version: "v1",
    removed_workout_ids: ["pull"],
    workouts: [
      {
        description: "",
        exercises: [
          {
            exercise_slug: "squat",
            id: squat.id,
            sets: [
              proposed(squat.sets[0] ?? null, 8, 80),
              proposed(squat.sets[1] ?? null, 8, 85),
              proposed(null, 8, 80),
            ],
          },
          {
            exercise_slug: "step-up",
            id: curl.id,
            sets: curl.sets.map((read) => proposed(read, 12, 35)),
          },
          { exercise_slug: "lunge", sets: [proposed(null, 12, 20)] },
        ],
        id: lower.id,
        name: lower.name,
      },
      {
        description: "",
        exercises: [{ exercise_slug: "dip", sets: [proposed(null, 8, 0)] }],
        name: "Arms",
      },
    ],
  };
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
  backend.seedPlan(PLAN);
  serveExercises(
    EXERCISES.map(([slug, name, uk]) =>
      fakeExercise(slug, { name, translations: { uk: { name: uk } } })
    )
  );
});

afterEach(() => {
  process.env.EXPO_PUBLIC_API_URL = EXPO_PUBLIC_API_URL;
});

describe.each([
  {
    added: "added",
    changed: "changed",
    composer: "Message Arnold",
    device: "en-US",
    frequency: "4× per week",
    marksUnavailable: "Couldn't load your Plan, so what changes isn't marked.",
    name: "English",
    names: Object.fromEntries(EXERCISES.map(([slug, name]) => [slug, name])),
    removed: "removed",
    send: "Send message",
    squatLabel:
      "Barbell Back Squat, changed. Set 1: 8 reps at 80 kg, rest 90 seconds. Set 2: 8 reps at 85 kg, rest 90 seconds, changed. Set 3: 8 reps at 80 kg, rest 90 seconds, removed. Set 4: 8 reps at 80 kg, rest 90 seconds, added",
    unchanged: "Upper A is unchanged.",
  },
  {
    added: "додано",
    changed: "змінено",
    composer: "Повідомлення для Arnold",
    device: "uk-UA",
    frequency: undefined,
    marksUnavailable:
      "Не вдалося завантажити ваш план, тож зміни не позначено.",
    name: "Ukrainian",
    names: Object.fromEntries(EXERCISES.map(([slug, , uk]) => [slug, uk])),
    removed: "видалено",
    send: "Надіслати повідомлення",
    squatLabel: undefined,
    unchanged: "Upper A без змін.",
  },
])("the Plan Proposal card in $name", (copy) => {
  beforeEach(() => {
    setDeviceLanguages([copy.device]);
  });

  /** Sends a message whose turn holds Arnold's proposal for approval. */
  const propose = async ({ settles = true }: { settles?: boolean } = {}) => {
    fakeArnold.holdNextToolCallForApproval({
      input: proposal(),
      name: "propose_plan",
      output: { changes: {}, plan_id: PLAN_ID },
    });
    const user = userEvent.setup();
    await user.type(
      screen.getByPlaceholderText(copy.composer),
      "Add a set to my squats"
    );
    await user.press(screen.getByLabelText(copy.send));
    await screen.findByTestId(PLAN_PROPOSAL_CARD);

    if (settles) {
      await settle(queryClient);
    }

    return screen.getByTestId(PLAN_PROPOSAL_CARD);
  };

  const exerciseLabels = () =>
    screen
      .getAllByTestId(PLAN_PROPOSAL_EXERCISE)
      .map((row) => String(row.props.accessibilityLabel));

  /** The label of the row whose Exercise is named `slug`'s name. */
  const exerciseLabel = (slug: string) =>
    exerciseLabels().find((label) =>
      label.startsWith(String(copy.names[slug]))
    );

  it("is drawn from the waiting call, outside Arnold's bubble, and isn't announced", async () => {
    await mount();
    await propose();

    expect(
      within(screen.getByTestId(ARNOLD_CARDS)).getByTestId(PLAN_PROPOSAL_CARD)
    ).toBeTruthy();

    for (const bubble of screen.queryAllByTestId(ARNOLD_BUBBLE)) {
      expect(within(bubble).queryByTestId(PLAN_PROPOSAL_CARD)).toBeNull();
    }

    const { clientContext } = fakeArnold.sent.at(-1) ?? {};

    expect(clientContext?.cards).toEqual(expect.any(Array));
    expect(clientContext?.cards).not.toContain("plan_proposal");
    // Nothing is saved while it waits
    expect(fakeArnold.responses).toEqual([]);
  });

  it("marks each set of a changed Exercise", async () => {
    await mount();
    const card = await propose();

    expect(within(card).getByText(copy.names.squat)).toBeTruthy();

    const squat = exerciseLabel("squat");

    if (copy.squatLabel) {
      expect(squat).toBe(copy.squatLabel);
      // Kept, removed and added: each its own run, in its mark's color
      expect(within(card).getAllByText("8×80kg")).toHaveLength(3);
      expect(within(card).getByText("8×85kg")).toBeTruthy();
    }

    expect(squat).toContain(`${copy.names.squat}, ${copy.changed}`);
    expect(squat?.match(new RegExp(`, ${copy.removed}`, "gu"))).toHaveLength(1);
    expect(squat?.match(new RegExp(`, ${copy.added}`, "gu"))).toHaveLength(1);
  });

  it("marks a replaced and an added Exercise, and their Workout changed", async () => {
    await mount();
    await propose();

    expect(exerciseLabel("step-up")).toContain(
      `${copy.names["step-up"]}, ${copy.changed}`
    );
    expect(exerciseLabel("lunge")).toContain(
      `${copy.names.lunge}, ${copy.added}`
    );
    // The replaced Exercise isn't drawn: only what's there after the change
    expect(exerciseLabel("leg-curl")).toBeUndefined();
    // Its two alike sets are one run
    expect(
      within(screen.getByTestId(PLAN_PROPOSAL_CARD)).getByText(/^2×12×35/u)
    ).toBeTruthy();

    const [lower] = screen.getAllByTestId(PLAN_PROPOSAL_WORKOUT);

    expect(
      within(lower ?? screen.getByTestId(PLAN_PROPOSAL_CARD)).getByRole(
        "button",
        { expanded: true }
      ).props.accessibilityLabel
    ).toMatch(new RegExp(`^Lower A, ${copy.changed}, `, "u"));
  });

  it("shows an added Workout in full and a removed one folded, each marked", async () => {
    await mount();
    await propose();

    const workouts = screen.getAllByTestId(PLAN_PROPOSAL_WORKOUT);

    const heads = workouts.map(
      (workout) =>
        within(workout).getAllByRole("button")[0]?.props.accessibilityLabel
    );

    expect(heads).toEqual([
      expect.stringMatching(new RegExp(`^Lower A, ${copy.changed}, `, "u")),
      expect.stringMatching(new RegExp(`^Pull, ${copy.removed}, `, "u")),
      expect.stringMatching(new RegExp(`^Arms, ${copy.added}, `, "u")),
    ]);
    // Pull starts folded: its Row isn't drawn until it's opened
    expect(exerciseLabel("row")).toBeUndefined();
    expect(exerciseLabel("dip")).toContain(copy.names.dip);

    const user = userEvent.setup();
    const [, pull] = workouts;

    if (!pull) {
      throw new Error("Pull should be drawn");
    }

    await user.press(within(pull).getAllByRole("button")[0] ?? pull);

    expect(exerciseLabel("row")).toContain(copy.names.row);
  });

  it("marks the changed detail and names the Workouts left as they are", async () => {
    await mount();
    const card = await propose();

    const [frequency, ...others] = screen.getAllByTestId(PLAN_PROPOSAL_DETAIL);

    expect(others).toEqual([]);
    expect(frequency?.props.accessibilityLabel).toMatch(
      new RegExp(`, ${copy.changed}$`, "u")
    );

    if (copy.frequency) {
      expect(within(card).getByText(copy.frequency)).toBeTruthy();
    }

    expect(screen.getByTestId(PLAN_PROPOSAL_UNCHANGED)).toHaveTextContent(
      copy.unchanged
    );
    expect(screen.queryByTestId(PLAN_PROPOSAL_MARKS_UNAVAILABLE)).toBeNull();
  });

  it("shows the proposal without marks while the Plan loads", async () => {
    await mount();
    const resume = fakePublicApi.pause("GET /v1/plans/{id}");
    await propose({ settles: false });

    await waitFor(() => {
      expect(exerciseLabel("squat")).toBeDefined();
    });

    for (const label of exerciseLabels()) {
      expect(label).not.toMatch(
        new RegExp(`, (${copy.added}|${copy.changed}|${copy.removed})`, "u")
      );
    }

    expect(screen.queryByTestId(PLAN_PROPOSAL_UNCHANGED)).toBeNull();
    expect(screen.queryByTestId(PLAN_PROPOSAL_MARKS_UNAVAILABLE)).toBeNull();

    resume();
    await settle(queryClient);

    expect(exerciseLabel("squat")).toContain(
      `${copy.names.squat}, ${copy.changed}`
    );
  });

  it("still shows the proposal when the Plan can't be read, and says the marks are unavailable", async () => {
    await mount();
    fakePublicApi.failNext("GET /v1/plans/{id}", { status: 500 });
    await propose();

    expect(
      screen.getByTestId(PLAN_PROPOSAL_MARKS_UNAVAILABLE)
    ).toHaveTextContent(copy.marksUnavailable);
    expect(exerciseLabel("squat")).toBe(
      exerciseLabels().find((label) => label.startsWith(copy.names.squat))
    );
    expect(exerciseLabel("squat")).not.toContain(`, ${copy.changed}`);
    expect(screen.queryByTestId(PLAN_PROPOSAL_UNCHANGED)).toBeNull();
  });
});
