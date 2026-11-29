/**
 * A Plan Proposal's save landing live (ADR 0027, FIT-933), behind the Arnold
 * redesign flag: the app makes no Plan write of its own for one, so it
 * notices Arnold's save. The real Arnold screen over the fake Arnold, whose
 * turn holds a `propose_plan` call for the User's approval, beside a mounted
 * Plans read over the fake Public API, whose requests a test counts. A save
 * landing live reads the Plans again and sends its events once; one a
 * reopened screen replays does neither; one a resume brings back past the
 * saved Conversation does both; and nothing is sent once the User has signed
 * out. The proposal's own events carry counts only.
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { QueryClientProvider } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import {
  render,
  screen,
  userEvent,
  waitFor,
} from "@testing-library/react-native";
import type { ReactNode } from "react";
import { Text } from "react-native";

import ArnoldScreen from "~/app/(tabs)/arnold/index";
import {
  PLAN_PROPOSAL_ACCEPT,
  PLAN_PROPOSAL_DECLINE,
  PLAN_PROPOSAL_ENDED,
  PLAN_PROPOSAL_SAVED,
} from "~/components/chat/cards/plan-proposal-card";
import { usePlanSummariesQuery } from "~/hooks/queries/plans";
import { WEEKLY_GOALS_QUERY_KEY } from "~/hooks/queries/weekly-goals";
import { setArnoldRedesignEnabled } from "~/lib/feature-flags";
import { storage } from "~/lib/mmkv";
import { sentAnalytics } from "~/test-utils/fake-analytics";
import { fakeArnold } from "~/test-utils/fake-arnold";
import type { FakeToolCall } from "~/test-utils/fake-arnold";
import { fakeExercise, serveExercises } from "~/test-utils/fake-exercises";
import {
  backend,
  FAKE_PUBLIC_API_URL,
  fakePublicApi,
} from "~/test-utils/fake-public-api";
import type { SeedPlan } from "~/test-utils/fake-public-api";
import type * as InMemoryFileSystem from "~/test-utils/in-memory-file-system";
import { createTestQueryClient, settle } from "~/test-utils/query-client";
import { resetStubRouter } from "~/test-utils/router-stub";
import { signInAs } from "~/test-utils/signed-in-user";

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
  // The fake Public API's User (`FAKE_USER_ID`), the one signed in
  useUser: () => ({ user: { id: "user_test" } }),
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
const NEW_PLAN_ID = "plan-new";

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
      exercises: [{ sets: [set(8, 80), set(8, 80)], slug: "squat" }],
      id: "lower-a",
      name: "Lower A",
    },
    {
      exercises: [{ sets: [set(5, 100)], slug: "bench" }],
      id: "upper-a",
      name: "Upper A",
    },
  ],
};

/**
 * A change to Lower A: its Squat gains a set and a Lunge is added. One
 * Workout, two Exercises and four sets.
 */
const change = (): FakeToolCall["input"] => {
  const [lower] = backend.nestedPlan(PLAN).workouts;
  const [squat] = lower?.exercises ?? [];

  if (!lower || !squat) {
    throw new Error("The seeded Plan should have Lower A's Squat");
  }

  return {
    details: {},
    plan_id: PLAN_ID,
    plan_version: "v1",
    removed_workout_ids: [],
    workouts: [
      {
        description: "",
        exercises: [
          {
            exercise_slug: "squat",
            id: squat.id,
            sets: [
              ...squat.sets.map((read) => ({ ...set(8, 80), id: read.id })),
              set(8, 80),
            ],
          },
          { exercise_slug: "lunge", sets: [set(12, 20)] },
        ],
        id: lower.id,
        name: lower.name,
      },
    ],
  };
};

const CHANGE_COUNTS = {
  exercise_count: 2,
  kind: "change",
  set_count: 4,
  workout_count: 1,
} as const;

/** A whole new Plan: two Workouts, three Exercises and five sets. */
const NEW_PLAN: FakeToolCall["input"] = {
  details: { frequency: 2, name: "Full Body" },
  workouts: [
    {
      description: "",
      exercises: [
        { exercise_slug: "squat", sets: [set(8, 60), set(8, 60)] },
        { exercise_slug: "bench", sets: [set(8, 40)] },
      ],
      name: "A",
    },
    {
      description: "",
      exercises: [{ exercise_slug: "lunge", sets: [set(10, 0), set(10, 0)] }],
      name: "B",
    },
  ],
};

const NEW_PLAN_COUNTS = {
  exercise_count: 3,
  kind: "new_plan",
  set_count: 5,
  workout_count: 2,
} as const;

const savedAnswer = (planId: string) => ({
  changes: {
    exercises_added: 1,
    exercises_removed: 0,
    sets_added: 2,
    sets_changed: 0,
    sets_removed: 0,
    workouts_added: 0,
    workouts_changed: 1,
    workouts_removed: 0,
  },
  plan_id: planId,
});

const COMPOSER = "Message Arnold";
const SEND = "Send message";
const PLANS_ROUTE = "GET /v1/plans";

/** The User's Plans by name, as My Plans would show them. */
const PlanNames = () => {
  const { data } = usePlanSummariesQuery();

  return (
    <Text>{`Plans: ${data?.map((plan) => plan.name).join(", ") ?? "none read"}`}</Text>
  );
};

let queryClient: QueryClient;

const tree = ({ arnold = true }: { arnold?: boolean } = {}) => (
  <QueryClientProvider client={queryClient}>
    {arnold ? <ArnoldScreen /> : null}
    <PlanNames />
  </QueryClientProvider>
);

const mount = async () => {
  queryClient = createTestQueryClient();
  const view = await render(tree());
  await settle(queryClient);

  return view;
};

/** Sends a message whose turn holds Arnold's proposal for approval. */
const propose = async (input: FakeToolCall["input"], planId = PLAN_ID) => {
  fakeArnold.holdNextToolCallForApproval({
    input,
    name: "propose_plan",
    output: savedAnswer(planId),
  });
  const user = userEvent.setup();
  await user.type(screen.getByPlaceholderText(COMPOSER), "Change my plan");
  await user.press(screen.getByLabelText(SEND));
  await screen.findByTestId(PLAN_PROPOSAL_ACCEPT);
  await settle(queryClient);
};

const press = async (testID: string) => {
  await userEvent.setup().press(screen.getByTestId(testID));
};

/** Renames the Plan on the server, as Arnold's save would change it. */
const renameOnServer = (name: string) => {
  for (const plan of backend.plans) {
    if (plan.id === PLAN_ID) {
      plan.name = name;
    }
  }
};

const events = () => sentAnalytics.events();

const named = (name: string) => events().filter((event) => event.name === name);

/** The events a Plan Proposal and its save send, in order. */
const planEvents = () =>
  events().filter(({ name }) => name.startsWith("Plan "));

/**
 * Exactly these Plan events, each once, in any order: Accepted goes out once
 * Arnold has taken the answer, which can be after the save it ran landed.
 */
const expectEvents = (expected: { name: string; properties: unknown }[]) => {
  expect(planEvents()).toHaveLength(expected.length);
  expect(planEvents()).toEqual(expect.arrayContaining(expected));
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
  backend.seedPlan(structuredClone(PLAN));
  serveExercises([
    fakeExercise("squat", { name: "Barbell Back Squat" }),
    fakeExercise("bench", { name: "Bench Press" }),
    fakeExercise("lunge", { name: "Walking Lunge" }),
  ]);
});

describe("a Plan Proposal arriving", () => {
  it("is suggested once, with its counts only", async () => {
    await mount();
    await propose(change());

    expect(planEvents()).toEqual([
      { name: "Plan Proposal Suggested", properties: CHANGE_COUNTS },
    ]);

    const user = userEvent.setup();
    await user.type(screen.getByPlaceholderText("Ask for changes…"), "Hmm");
    await user.press(screen.getByLabelText(SEND));
    await screen.findByTestId(PLAN_PROPOSAL_ENDED);
    await settle(queryClient);

    expect(named("Plan Proposal Suggested")).toHaveLength(1);
  });

  it("announces every card, the Plan Proposal included, with the flag on", async () => {
    await mount();
    await propose(change());

    expect(fakeArnold.sent.at(-1)?.clientContext?.cards).toContain(
      "plan_proposal"
    );
  });

  it("announces no card with the flag off", async () => {
    setArnoldRedesignEnabled(false);
    await mount();
    const user = userEvent.setup();
    await user.type(screen.getByPlaceholderText(COMPOSER), "Hi");
    await user.press(screen.getByLabelText(SEND));
    await waitFor(() => {
      expect(fakeArnold.sent).toHaveLength(1);
    });
    await settle(queryClient);

    expect(fakeArnold.sent.at(-1)?.clientContext).not.toHaveProperty("cards");
  });
});

describe("a change saved live", () => {
  it("reads the Plans again and sends Accepted and Plan Edited once", async () => {
    await mount();

    expect(screen.getByText("Plans: 4-Day Strength")).toBeTruthy();

    await propose(change());
    const before = fakePublicApi.count(PLANS_ROUTE);
    renameOnServer("5-Day Strength");
    await press(PLAN_PROPOSAL_ACCEPT);
    await screen.findByTestId(PLAN_PROPOSAL_SAVED);
    await settle(queryClient);

    expect(screen.getByText("Plans: 5-Day Strength")).toBeTruthy();
    expect(fakePublicApi.count(PLANS_ROUTE)).toBe(before + 1);
    expect(
      queryClient.getQueryState(WEEKLY_GOALS_QUERY_KEY)?.isInvalidated ?? true
    ).toBe(true);
    expectEvents([
      { name: "Plan Proposal Suggested", properties: CHANGE_COUNTS },
      { name: "Plan Proposal Accepted", properties: CHANGE_COUNTS },
      { name: "Plan Edited", properties: { plan_id: PLAN_ID } },
    ]);

    // A later turn re-renders the saved card: nothing more is sent or read
    const after = fakePublicApi.count(PLANS_ROUTE);
    const user = userEvent.setup();
    await user.type(screen.getByPlaceholderText(COMPOSER), "Thanks");
    await user.press(screen.getByLabelText(SEND));
    await waitFor(() => {
      expect(fakeArnold.sent).toHaveLength(2);
    });
    await settle(queryClient);

    expect(planEvents()).toHaveLength(3);
    expect(fakePublicApi.count(PLANS_ROUTE)).toBe(after);
  });

  it("sends Declined, and reads nothing, when the User declines", async () => {
    await mount();
    await propose(change());
    const before = fakePublicApi.count(PLANS_ROUTE);
    await press(PLAN_PROPOSAL_DECLINE);
    await screen.findByTestId(PLAN_PROPOSAL_ENDED);
    await settle(queryClient);

    expect(planEvents()).toEqual([
      { name: "Plan Proposal Suggested", properties: CHANGE_COUNTS },
      { name: "Plan Proposal Declined", properties: CHANGE_COUNTS },
    ]);
    expect(fakePublicApi.count(PLANS_ROUTE)).toBe(before);
  });

  it("does nothing when a reopened screen replays it", async () => {
    const view = await mount();
    await propose(change());
    await press(PLAN_PROPOSAL_ACCEPT);
    await screen.findByTestId(PLAN_PROPOSAL_SAVED);
    await settle(queryClient);
    const sent = planEvents().length;
    const reads = fakePublicApi.count(PLANS_ROUTE);

    await view.rerender(tree({ arnold: false }));
    await settle(queryClient);
    await view.rerender(tree());
    await screen.findByTestId(PLAN_PROPOSAL_SAVED);
    await settle(queryClient);

    expect(planEvents()).toHaveLength(sent);
    expect(fakePublicApi.count(PLANS_ROUTE)).toBe(reads);
  });

  it("counts a save a resume brings back, which landed while no screen watched", async () => {
    const view = await mount();
    await propose(change());
    const release = fakeArnold.holdNextSend();
    await press(PLAN_PROPOSAL_ACCEPT);
    // The screen closes while Accept is on its way, so the save lands unseen
    await view.rerender(tree({ arnold: false }));
    release();
    await settle(queryClient);
    renameOnServer("5-Day Strength");

    expect(named("Plan Edited")).toEqual([]);

    await view.rerender(tree());
    await screen.findByTestId(PLAN_PROPOSAL_SAVED);
    await settle(queryClient);

    expect(screen.getByText("Plans: 5-Day Strength")).toBeTruthy();
    expect(named("Plan Edited")).toEqual([
      { name: "Plan Edited", properties: { plan_id: PLAN_ID } },
    ]);
    expect(named("Plan Proposal Suggested")).toHaveLength(1);
  });

  it("sends nothing, and reads nothing, once the User has signed out", async () => {
    await mount();
    await propose(change());
    const sent = planEvents().length;
    const reads = fakePublicApi.count(PLANS_ROUTE);
    const release = fakeArnold.holdNextSend();
    await press(PLAN_PROPOSAL_ACCEPT);
    signInAs(null);
    release();
    await screen.findByTestId(PLAN_PROPOSAL_SAVED);
    await settle(queryClient);

    expect(planEvents()).toHaveLength(sent);
    expect(fakePublicApi.count(PLANS_ROUTE)).toBe(reads);
  });
});

describe("a new Plan saved live", () => {
  it("sends Plan Saved from Arnold and Plan Activated, and reads the Plans again", async () => {
    await mount();
    await propose(NEW_PLAN, NEW_PLAN_ID);
    const before = fakePublicApi.count(PLANS_ROUTE);
    await press(PLAN_PROPOSAL_ACCEPT);
    await screen.findByTestId(PLAN_PROPOSAL_SAVED);
    await settle(queryClient);

    expect(fakePublicApi.count(PLANS_ROUTE)).toBe(before + 1);
    expectEvents([
      { name: "Plan Proposal Suggested", properties: NEW_PLAN_COUNTS },
      { name: "Plan Proposal Accepted", properties: NEW_PLAN_COUNTS },
      {
        name: "Plan Saved",
        properties: { plan_id: NEW_PLAN_ID, source: "arnold" },
      },
      { name: "Plan Activated", properties: { plan_id: NEW_PLAN_ID } },
    ]);
  });
});
