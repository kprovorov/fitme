/**
 * Arnold's Plan Proposal card for a waiting change (ADR 0027, FIT-930): the
 * real Arnold screen over the fake Arnold, whose turn holds a `propose_plan`
 * call for the User's approval, and the fake Public API's Plan, which the card
 * compares the proposal with. The proposal is built from the fake's own rows,
 * so each mark is the comparison with the Plan as the fake holds it: a changed,
 * an added and a removed set, an added and a replaced Exercise, an added and a
 * removed Routine, a changed detail and the line for the Routines left as they
 * are. While the Plan loads nothing is marked; when it can't be read the card
 * says so.
 *
 * Then answering it (FIT-931): Accept approves the held call, which Arnold's
 * save runs, and the card ends saved with a link to the Plan; Decline denies
 * it; a typed message withdraws it; a failed save ends not saved with its
 * reason. Every state is read from the Conversation alone, so a reopened screen
 * shows it again, and only the newest proposal can be answered. The app itself
 * writes no Plan.
 *
 * A whole new Plan (FIT-932) is drawn the same way: nothing marked, only its
 * first Routine open, its weights in the Profile's unit, and Save Plan for
 * Accept; saved, it says the Plan was saved and made active.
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
  PLAN_PROPOSAL_ENDED,
  PLAN_PROPOSAL_NOT_SAVED,
  PLAN_PROPOSAL_SAVED,
  PLAN_PROPOSAL_VIEW_PLAN,
  PLAN_PROPOSAL_EXERCISE,
  PLAN_PROPOSAL_MARKS_UNAVAILABLE,
  PLAN_PROPOSAL_UNCHANGED,
  PLAN_PROPOSAL_ROUTINE,
} from "~/components/chat/cards/plan-proposal-card";
import {
  PLAN_PROPOSAL_ACCEPT,
  PLAN_PROPOSAL_DECLINE,
} from "~/components/chat/cards/plan-proposal-ids";
import { storage } from "~/lib/mmkv";
import { setDeviceLanguages } from "~/test-utils/device-locales";
import { fakeArnold } from "~/test-utils/fake-arnold";
import type { FakeToolCall } from "~/test-utils/fake-arnold";
import { fakeExercise, serveExercises } from "~/test-utils/fake-exercises";
import {
  backend,
  FAKE_PUBLIC_API_URL,
  FAKE_USER_ID,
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
  routines: [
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
      exercises: [
        {
          sets: [
            set(10, 60),
            { ...set(10, 65), rest_recommended: 45 },
            set(10, 60),
          ],
          slug: "row",
        },
      ],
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
  const [lower] = plan.routines;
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

/**
 * A proposal changing rests, and two weights: Lower A's Squat rests 120 s,
 * 120 s (at 85 kg too) and not at all, and gains a set; Pull's first Row set
 * now rests 45 s, its second already did and only changes its weight, and its
 * third stays as it is.
 */
const restProposal = (): FakeToolCall["input"] => {
  const plan = backend.nestedPlan(PLAN);
  const [lower, , pull] = plan.routines;
  const squat = lower?.exercises[0];
  const row = pull?.exercises[0];

  if (!lower || !pull || !squat || !row) {
    throw new Error("The seeded Plan should have Lower A and Pull");
  }

  const restingFor = (
    rest: number,
    read: { id: string } | undefined,
    reps: number,
    weight: number
  ) => ({ ...proposed(read ?? null, reps, weight), rest_recommended: rest });

  return {
    plan_id: PLAN_ID,
    plan_version: "v1",
    routines: [
      {
        description: "",
        exercises: [
          {
            exercise_slug: "squat",
            id: squat.id,
            sets: [
              restingFor(120, squat.sets[0], 8, 80),
              restingFor(120, squat.sets[1], 8, 85),
              restingFor(0, squat.sets[2], 8, 80),
              proposed(null, 8, 80),
            ],
          },
        ],
        id: lower.id,
        name: lower.name,
      },
      {
        description: "",
        exercises: [
          {
            exercise_slug: "row",
            id: row.id,
            sets: [
              restingFor(45, row.sets[0], 10, 60),
              restingFor(45, row.sets[1], 10, 60),
              restingFor(90, row.sets[2], 10, 60),
            ],
          },
        ],
        id: pull.id,
        name: pull.name,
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
    restLines: [
      "8×80kg, rest 2:00 · 8×85kg, rest 2:00 · 8×80kg, no rest · 8×80kg",
      "10×60kg, rest 0:45 · 10×60kg · 10×60kg",
    ],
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
    restLines: [
      "8×80кг, відпочинок 2:00 · 8×85кг, відпочинок 2:00 · 8×80кг, без відпочинку · 8×80кг",
      "10×60кг, відпочинок 0:45 · 10×60кг · 10×60кг",
    ],
    send: "Надіслати повідомлення",
    squatLabel: undefined,
    unchanged: "Upper A без змін.",
  },
])("the Plan Proposal card in $name", (copy) => {
  beforeEach(() => {
    setDeviceLanguages([copy.device]);
  });

  /** Sends a message whose turn holds Arnold's proposal for approval. */
  const propose = async ({
    input = proposal(),
    settles = true,
  }: { input?: FakeToolCall["input"]; settles?: boolean } = {}) => {
    fakeArnold.holdNextToolCallForApproval({
      input,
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

  it("is drawn from the waiting call, outside Arnold's bubble, and is announced", async () => {
    await mount();
    await propose();

    expect(
      within(screen.getByTestId(ARNOLD_CARDS)).getByTestId(PLAN_PROPOSAL_CARD)
    ).toBeTruthy();

    for (const bubble of screen.queryAllByTestId(ARNOLD_BUBBLE)) {
      expect(within(bubble).queryByTestId(PLAN_PROPOSAL_CARD)).toBeNull();
    }

    const { clientContext } = fakeArnold.sent.at(-1) ?? {};

    expect(clientContext?.cards).toContain("plan_proposal");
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

  it("shows a set's new rest only where the rest changed", async () => {
    await mount();
    const card = await propose({ input: restProposal() });

    for (const line of copy.restLines) {
      expect(within(card).getByText(line)).toBeTruthy();
    }
  });

  it("marks a replaced and an added Exercise, and their Routine changed", async () => {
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

    const [lower] = screen.getAllByTestId(PLAN_PROPOSAL_ROUTINE);

    expect(
      within(lower ?? screen.getByTestId(PLAN_PROPOSAL_CARD)).getByRole(
        "button",
        { expanded: true }
      ).props.accessibilityLabel
    ).toMatch(new RegExp(`^Lower A, ${copy.changed}, `, "u"));
  });

  it("shows an added Routine in full and a removed one folded, each marked", async () => {
    await mount();
    await propose();

    const routines = screen.getAllByTestId(PLAN_PROPOSAL_ROUTINE);

    const heads = routines.map(
      (routine) =>
        within(routine).getAllByRole("button")[0]?.props.accessibilityLabel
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
    const [, pull] = routines;

    if (!pull) {
      throw new Error("Pull should be drawn");
    }

    await user.press(within(pull).getAllByRole("button")[0] ?? pull);

    expect(exerciseLabel("row")).toContain(copy.names.row);
  });

  it("marks the changed detail and names the Routines left as they are", async () => {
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

/** The save's answer, as Arnold's `propose_plan` gives it on Accept. */
const SAVED = {
  changes: {
    exercises_added: 1,
    exercises_removed: 0,
    sets_added: 1,
    sets_changed: 1,
    sets_removed: 1,
    workouts_added: 1,
    workouts_changed: 1,
    workouts_removed: 1,
  },
  plan_id: PLAN_ID,
};

/** The tool error Arnold's save throws when the Plan moved on. */
const PLAN_CHANGED =
  "The plan changed since you read it (the user trained, edited it or took a plan update), so nothing was saved. Read it again with get_plan and propose the change afresh from what it is now.";

/** Every Plan write the app could make itself. */
const isPlanWrite = (route: string) =>
  /^(POST|PUT|PATCH|DELETE) \/v1\/plans/u.test(route);

describe.each([
  {
    accept: "Accept",
    askForChanges: "Ask for changes…",
    composer: "Message Arnold",
    decline: "Decline",
    declined: "You declined this proposal.",
    device: "en-US",
    name: "English",
    notSaved: "Couldn't save this proposal",
    planChanged:
      "Your Plan changed since Arnold read it. He can propose again from the latest Plan.",
    saved:
      "Saved: 1 Routine added, 1 Routine changed, 1 Routine removed, 1 Exercise added, 1 set added, 1 set updated, 1 set removed.",
    saving: "Saving…",
    send: "Send message",
    viewPlan: "View Plan",
    withdrawn: "This proposal is no longer active.",
  },
  {
    accept: "Прийняти",
    askForChanges: "Попросити змін…",
    composer: "Повідомлення для Arnold",
    decline: "Відхилити",
    declined: "Ви відхилили цю пропозицію.",
    device: "uk-UA",
    name: "Ukrainian",
    notSaved: "Не вдалося зберегти пропозицію",
    planChanged:
      "Ваш план змінився відтоді, як Arnold його прочитав. Він може запропонувати зміни знову на основі останнього плану.",
    saved:
      "Збережено: 1 комплекс додано, 1 комплекс змінено, 1 комплекс видалено, 1 вправу додано, 1 підхід додано, 1 підхід оновлено, 1 підхід видалено.",
    saving: "Збереження…",
    send: "Надіслати повідомлення",
    viewPlan: "Переглянути план",
    withdrawn: "Ця пропозиція більше не активна.",
  },
])("answering the Plan Proposal in $name", (copy) => {
  beforeEach(() => {
    setDeviceLanguages([copy.device]);
  });

  const send = async (text: string, placeholder = copy.composer) => {
    const user = userEvent.setup();
    await user.type(screen.getByPlaceholderText(placeholder), text);
    await user.press(screen.getByLabelText(copy.send));
  };

  /**
   * Sends a message whose turn holds Arnold's proposal for approval; on
   * Accept its save answers `SAVED`, or fails with `error`.
   */
  const propose = async (error?: string) => {
    const base = { input: proposal(), name: "propose_plan" };

    fakeArnold.holdNextToolCallForApproval(
      error === undefined ? { ...base, output: SAVED } : { ...base, error }
    );
    await send("Add a set to my squats");
    await screen.findByTestId(PLAN_PROPOSAL_ACCEPT);
    await settle(queryClient);
  };

  const press = async (testID: string) => {
    await userEvent.setup().press(screen.getByTestId(testID));
  };

  const expectNoPlanWrite = () => {
    expect(
      fakePublicApi.requests.filter(({ route }) => isPlanWrite(route))
    ).toEqual([]);
  };

  it("asks for changes in the composer only while the proposal waits", async () => {
    await mount();

    expect(screen.getByPlaceholderText(copy.composer)).toBeTruthy();

    await propose();

    expect(screen.getByPlaceholderText(copy.askForChanges)).toBeTruthy();

    await press(PLAN_PROPOSAL_ACCEPT);
    await screen.findByTestId(PLAN_PROPOSAL_SAVED);

    expect(screen.getByPlaceholderText(copy.composer)).toBeTruthy();
  });

  it("approves the held call on Accept and ends saved, with a link to the Plan", async () => {
    await mount();
    await propose();
    await press(PLAN_PROPOSAL_ACCEPT);

    const saved = await screen.findByTestId(PLAN_PROPOSAL_SAVED);

    expect(within(saved).getByText(copy.saved)).toBeTruthy();
    expect(fakeArnold.responses.map(({ answers }) => answers)).toEqual([
      [{ interactionId: expect.any(String), optionId: "approve" }],
    ]);
    expect(screen.queryByTestId(PLAN_PROPOSAL_ACCEPT)).toBeNull();
    expect(screen.queryByTestId(PLAN_PROPOSAL_DECLINE)).toBeNull();
    expectNoPlanWrite();

    const viewPlan = within(saved).getByTestId(PLAN_PROPOSAL_VIEW_PLAN);

    expect(viewPlan).toHaveTextContent(copy.viewPlan);
    expect(viewPlan.props.accessibilityRole).toBe("link");

    await userEvent.setup().press(viewPlan);

    expect(pushedRoutes().map(({ pathname }) => pathname)).toEqual([
      `/plans/${PLAN_ID}`,
    ]);
  });

  it("shows it's saving while the approval is on its way, and a second tap answers nothing", async () => {
    await mount();
    await propose();
    const release = fakeArnold.holdNextSend();
    await press(PLAN_PROPOSAL_ACCEPT);

    await waitFor(() => {
      expect(screen.getByText(copy.saving)).toBeTruthy();
    });
    expect(screen.getByTestId(PLAN_PROPOSAL_DECLINE)).toBeDisabled();
    expect(screen.getByTestId(PLAN_PROPOSAL_ACCEPT)).toBeDisabled();

    await press(PLAN_PROPOSAL_DECLINE);
    release();
    await screen.findByTestId(PLAN_PROPOSAL_SAVED);
    await settle(queryClient);

    expect(fakeArnold.responses).toHaveLength(1);
  });

  it("denies the held call on Decline, saving nothing", async () => {
    await mount();
    await propose();
    await press(PLAN_PROPOSAL_DECLINE);

    const ended = await screen.findByTestId(PLAN_PROPOSAL_ENDED);

    expect(within(ended).getByText(copy.declined)).toBeTruthy();
    expect(fakeArnold.responses.map(({ answers }) => answers)).toEqual([
      [{ interactionId: expect.any(String), optionId: "deny" }],
    ]);
    expect(screen.queryByTestId(PLAN_PROPOSAL_ACCEPT)).toBeNull();
    expect(screen.getByPlaceholderText(copy.composer)).toBeTruthy();
    expectNoPlanWrite();
  });

  it("is withdrawn by a typed message, which Arnold answers", async () => {
    await mount();
    await propose();
    await send("Make it 10 reps instead", copy.askForChanges);

    const ended = await screen.findByTestId(PLAN_PROPOSAL_ENDED);

    expect(within(ended).getByText(copy.withdrawn)).toBeTruthy();
    expect(fakeArnold.responses).toEqual([]);
    expect(fakeArnold.sent.at(-1)?.parts).toEqual([
      { text: "Make it 10 reps instead", type: "text" },
    ]);
    expect(screen.queryByTestId(PLAN_PROPOSAL_ACCEPT)).toBeNull();
    await waitFor(() => {
      expect(screen.getByPlaceholderText(copy.composer)).toBeTruthy();
    });
    expectNoPlanWrite();
  });

  it("ends not saved with the reason when the save fails", async () => {
    await mount();
    await propose(PLAN_CHANGED);
    await press(PLAN_PROPOSAL_ACCEPT);

    const notSaved = await screen.findByTestId(PLAN_PROPOSAL_NOT_SAVED);

    expect(within(notSaved).getByText(copy.notSaved)).toBeTruthy();
    expect(within(notSaved).getByText(copy.planChanged)).toBeTruthy();
    expect(screen.queryByTestId(PLAN_PROPOSAL_ACCEPT)).toBeNull();
  });

  it("still waits with its buttons on a reopened screen, then shows how it ended", async () => {
    await mount();
    await propose();
    await screen.unmount();

    await mount();
    await screen.findByTestId(PLAN_PROPOSAL_ACCEPT);

    expect(screen.getByPlaceholderText(copy.askForChanges)).toBeTruthy();

    await press(PLAN_PROPOSAL_ACCEPT);
    await screen.findByTestId(PLAN_PROPOSAL_SAVED);
    await settle(queryClient);
    await screen.unmount();

    await mount();
    await screen.findByTestId(PLAN_PROPOSAL_SAVED);

    expect(screen.queryByTestId(PLAN_PROPOSAL_ACCEPT)).toBeNull();
    expect(screen.getByPlaceholderText(copy.composer)).toBeTruthy();
  });

  it.each([
    ["declined", PLAN_PROPOSAL_DECLINE, PLAN_PROPOSAL_ENDED],
    ["not saved", PLAN_PROPOSAL_ACCEPT, PLAN_PROPOSAL_NOT_SAVED],
  ] as const)(
    "shows a %s proposal in that state on a reopened screen",
    async (_state, button, shown) => {
      await mount();
      await propose(
        shown === PLAN_PROPOSAL_NOT_SAVED ? PLAN_CHANGED : undefined
      );
      await press(button);
      await screen.findByTestId(shown);
      await settle(queryClient);
      await screen.unmount();

      await mount();

      await expect(screen.findByTestId(shown)).resolves.toBeTruthy();
      expect(screen.queryByTestId(PLAN_PROPOSAL_ACCEPT)).toBeNull();
    }
  );

  it("goes through the screen's error handling when Accept is refused, and gives the buttons back", async () => {
    const { presentPaywall } = jest.requireMock<{
      default: { presentPaywall: jest.Mock };
    }>("react-native-purchases-ui").default;

    presentPaywall.mockClear();

    await mount();
    await propose();
    fakeArnold.failNextSend("pro-required");
    await press(PLAN_PROPOSAL_ACCEPT);
    await settle(queryClient);

    expect(presentPaywall).toHaveBeenCalled();
    expect(fakeArnold.responses).toEqual([]);
    await waitFor(() => {
      expect(screen.getByTestId(PLAN_PROPOSAL_ACCEPT)).toBeEnabled();
    });
    expect(screen.getByTestId(PLAN_PROPOSAL_DECLINE)).toBeEnabled();
  });

  it("shows a withdrawn proposal in that state on a reopened screen", async () => {
    await mount();
    await propose();
    await send("Make it 10 reps instead", copy.askForChanges);
    await screen.findByTestId(PLAN_PROPOSAL_ENDED);
    await settle(queryClient);
    await screen.unmount();

    await mount();

    await expect(
      screen.findByTestId(PLAN_PROPOSAL_ENDED)
    ).resolves.toHaveTextContent(copy.withdrawn);
    expect(screen.queryByTestId(PLAN_PROPOSAL_ACCEPT)).toBeNull();
    expect(screen.getByPlaceholderText(copy.composer)).toBeTruthy();
  });

  it("lets only the newest of two proposals be answered", async () => {
    await mount();
    await propose();
    // A message withdraws the first; the next turn proposes again
    await send("Make it 10 reps instead", copy.askForChanges);
    await screen.findByTestId(PLAN_PROPOSAL_ENDED);
    await settle(queryClient);
    await propose();

    expect(screen.getAllByTestId(PLAN_PROPOSAL_ACCEPT)).toHaveLength(1);
    expect(screen.getByTestId(PLAN_PROPOSAL_ENDED)).toHaveTextContent(
      copy.withdrawn
    );

    await press(PLAN_PROPOSAL_ACCEPT);
    await screen.findByTestId(PLAN_PROPOSAL_SAVED);

    expect(fakeArnold.responses).toHaveLength(1);
  });
});

const NEW_PLAN_ID = "new-plan-1";

/**
 * A new Plan's proposal, as Arnold sends `propose_plan` one: no Plan id, its
 * details (the experience level and Workout duration left unset) and every
 * Routine. The Dip's sets have no weight.
 */
/** The details of the new Plan the tests propose. */
const NEW_PLAN_DETAILS = {
  frequency: 3,
  goal: "strength-performance",
  name: "3-Day Full Body",
  place: "gym",
};

const newPlanProposal = (
  details: FakeToolCall["input"] = NEW_PLAN_DETAILS
): FakeToolCall["input"] => ({
  details,
  workouts: [
    {
      description: "",
      exercises: [
        {
          exercise_slug: "squat",
          sets: [proposed(null, 8, 60), proposed(null, 8, 60)],
        },
        {
          exercise_slug: "dip",
          sets: [1, 2, 3].map(() => ({
            reps_recommended: 8,
            rest_recommended: 90,
            weight_recommended: null,
          })),
        },
      ],
      name: "Full Body A",
    },
    {
      description: "",
      exercises: [{ exercise_slug: "row", sets: [proposed(null, 10, 40)] }],
      name: "Full Body B",
    },
  ],
});

/** The new Plan's save, as Arnold's `propose_plan` answers it. */
const SAVED_NEW_PLAN = {
  changes: {
    exercises_added: 3,
    exercises_removed: 0,
    sets_added: 6,
    sets_changed: 0,
    sets_removed: 0,
    workouts_added: 2,
    workouts_changed: 0,
    workouts_removed: 0,
  },
  plan_id: NEW_PLAN_ID,
};

describe.each([
  {
    askForChanges: "Ask for changes…",
    composer: "Message Arnold",
    declined: "You declined this proposal.",
    details: [
      "Goal: Strength & Performance",
      "Workouts a week: 3× per week",
      "Place: Gym",
    ],
    device: "en-US",
    kg: "kg",
    lbs: "lbs",
    dipLabel:
      "Dip. Set 1: 8 reps, rest 90 seconds. Set 2: 8 reps, rest 90 seconds. Set 3: 8 reps, rest 90 seconds",
    name: "English",
    names: Object.fromEntries(EXERCISES.map(([slug, name]) => [slug, name])),
    saved: "Saved and made active: 2 Routines, 3 Exercises.",
    saveNewPlan: "Save Plan",
    send: "Send message",
    viewPlan: "View Plan",
    withdrawn: "This proposal is no longer active.",
  },
  {
    askForChanges: "Попросити змін…",
    composer: "Повідомлення для Arnold",
    declined: "Ви відхилили цю пропозицію.",
    details: undefined,
    device: "uk-UA",
    dipLabel: undefined,
    kg: "кг",
    lbs: "фунт",
    name: "Ukrainian",
    names: Object.fromEntries(EXERCISES.map(([slug, , uk]) => [slug, uk])),
    saved: "Збережено й активовано: 2 комплекси, 3 вправи.",
    saveNewPlan: "Зберегти план",
    send: "Надіслати повідомлення",
    viewPlan: "Переглянути план",
    withdrawn: "Ця пропозиція більше не активна.",
  },
])("a new Plan's Proposal in $name", (copy) => {
  beforeEach(() => {
    setDeviceLanguages([copy.device]);
  });

  const send = async (text: string, placeholder = copy.composer) => {
    const user = userEvent.setup();
    await user.type(screen.getByPlaceholderText(placeholder), text);
    await user.press(screen.getByLabelText(copy.send));
  };

  /** Sends a message whose turn holds Arnold's new Plan for approval. */
  const propose = async (input = newPlanProposal()) => {
    fakeArnold.holdNextToolCallForApproval({
      input,
      name: "propose_plan",
      output: SAVED_NEW_PLAN,
    });
    await send("Build me a 3-day plan");
    await screen.findByTestId(PLAN_PROPOSAL_ACCEPT);
    await settle(queryClient);

    return screen.getByTestId(PLAN_PROPOSAL_CARD);
  };

  const press = async (testID: string) => {
    await userEvent.setup().press(screen.getByTestId(testID));
  };

  const exerciseLabels = () =>
    screen
      .getAllByTestId(PLAN_PROPOSAL_EXERCISE)
      .map((row) => String(row.props.accessibilityLabel));

  const expectNoPlanWrite = () => {
    expect(
      fakePublicApi.requests.filter(({ route }) => isPlanWrite(route))
    ).toEqual([]);
  };

  it("shows the name, the details it sets and every Routine, only the first open, nothing marked", async () => {
    await mount();
    const card = await propose();

    expect(within(card).getByRole("header")).toHaveTextContent(
      "3-Day Full Body"
    );

    const details = screen
      .getAllByTestId(PLAN_PROPOSAL_DETAIL)
      .map((detail) => String(detail.props.accessibilityLabel));

    expect(details).toHaveLength(3);

    if (copy.details) {
      expect(details).toEqual(copy.details);
    }

    const heads = screen
      .getAllByTestId(PLAN_PROPOSAL_ROUTINE)
      .map((routine) => within(routine).getAllByRole("button")[0]?.props);

    expect(
      heads.map((head) => [
        String(head?.accessibilityLabel).split(",")[0],
        head?.accessibilityState?.expanded,
      ])
    ).toEqual([
      ["Full Body A", true],
      ["Full Body B", false],
    ]);
    // Full Body B is folded: its Row isn't drawn until it's opened
    expect(exerciseLabels().map((label) => label.split(".")[0])).toEqual([
      copy.names.squat,
      copy.names.dip,
    ]);
    expect(within(card).getByText(`2×8×60${copy.kg}`)).toBeTruthy();
    // Nothing is marked as added, changed or removed, and nothing unchanged
    expect(screen.queryByTestId(PLAN_PROPOSAL_UNCHANGED)).toBeNull();
    expect(screen.queryByTestId(PLAN_PROPOSAL_MARKS_UNAVAILABLE)).toBeNull();
    expect(screen.getByTestId(PLAN_PROPOSAL_ACCEPT)).toHaveTextContent(
      copy.saveNewPlan
    );

    const user = userEvent.setup();
    const [, fullBodyB] = screen.getAllByTestId(PLAN_PROPOSAL_ROUTINE);

    await user.press(
      within(fullBodyB ?? card).getAllByRole("button")[0] ?? card
    );

    expect(exerciseLabels()).toHaveLength(3);
    // The new Plan is never read: there's none yet
    expect(
      fakePublicApi.requests.filter(
        ({ route }) => route === "GET /v1/plans/{id}"
      )
    ).toEqual([]);
  });

  it("shows a set with no weight without one", async () => {
    await mount();
    const card = await propose();

    expect(within(card).getByText("3×8")).toBeTruthy();

    const dip = exerciseLabels().find((label) =>
      label.startsWith(String(copy.names.dip))
    );

    if (copy.dipLabel) {
      expect(dip).toBe(copy.dipLabel);
    }

    expect(dip).not.toMatch(/\d+(\.\d+)? ?(kg|кг)/u);
  });

  it("shows its weights in the Profile's unit", async () => {
    backend.seedProfile(FAKE_USER_ID, { measurement_system: "us" });
    await mount();
    const card = await propose();

    expect(within(card).getByText(`2×8×60${copy.lbs}`)).toBeTruthy();
  });

  it("shows its weights with no unit until the Profile is read, never a guessed one", async () => {
    backend.seedProfile(FAKE_USER_ID, { measurement_system: "us" });
    fakePublicApi.failNext("GET /v1/profile", { status: 500 });
    await mount();
    const card = await propose();

    expect(within(card).getByText("2×8×60")).toBeTruthy();
    expect(within(card).queryByText(`2×8×60${copy.kg}`)).toBeNull();
  });

  it("shows none of the details it leaves unset", async () => {
    await mount();
    await propose(newPlanProposal({ frequency: 3, name: "Bare Plan" }));

    expect(screen.getAllByTestId(PLAN_PROPOSAL_DETAIL)).toHaveLength(1);
  });

  it("approves the held call on Save Plan and ends saved and made active, with a link to the new Plan", async () => {
    await mount();
    await propose();
    await press(PLAN_PROPOSAL_ACCEPT);

    const saved = await screen.findByTestId(PLAN_PROPOSAL_SAVED);

    expect(within(saved).getByText(copy.saved)).toBeTruthy();
    expect(fakeArnold.responses.map(({ answers }) => answers)).toEqual([
      [{ interactionId: expect.any(String), optionId: "approve" }],
    ]);
    expectNoPlanWrite();

    const viewPlan = within(saved).getByTestId(PLAN_PROPOSAL_VIEW_PLAN);

    expect(viewPlan).toHaveTextContent(copy.viewPlan);

    await userEvent.setup().press(viewPlan);

    expect(pushedRoutes().map(({ pathname }) => pathname)).toEqual([
      `/plans/${NEW_PLAN_ID}`,
    ]);
  });

  it("never offers Save Plan again on a reopened screen once saved", async () => {
    await mount();
    await propose();
    await press(PLAN_PROPOSAL_ACCEPT);
    await screen.findByTestId(PLAN_PROPOSAL_SAVED);
    await settle(queryClient);
    await screen.unmount();

    await mount();

    const saved = await screen.findByTestId(PLAN_PROPOSAL_SAVED);

    expect(within(saved).getByText(copy.saved)).toBeTruthy();
    expect(screen.queryByTestId(PLAN_PROPOSAL_ACCEPT)).toBeNull();
  });

  it("denies the held call on Decline, saving nothing", async () => {
    await mount();
    await propose();
    await press(PLAN_PROPOSAL_DECLINE);

    const ended = await screen.findByTestId(PLAN_PROPOSAL_ENDED);

    expect(within(ended).getByText(copy.declined)).toBeTruthy();
    expect(fakeArnold.responses.map(({ answers }) => answers)).toEqual([
      [{ interactionId: expect.any(String), optionId: "deny" }],
    ]);
    expectNoPlanWrite();
  });

  it("is withdrawn by a typed message", async () => {
    await mount();
    await propose();
    await send("Make it four days", copy.askForChanges);

    const ended = await screen.findByTestId(PLAN_PROPOSAL_ENDED);

    expect(within(ended).getByText(copy.withdrawn)).toBeTruthy();
    expect(fakeArnold.responses).toEqual([]);
    expectNoPlanWrite();
  });
});

/**
 * `input` with its Routines under the names Arnold sends after the contract
 * (ADR 0029): `routines` and `removed_routine_ids` for `workouts` and
 * `removed_workout_ids`.
 */
const underRoutineNames = (input: FakeToolCall["input"]) => {
  const { removed_workout_ids, workouts, ...rest } = input ?? {};
  const renamed: FakeToolCall["input"] = { ...rest, routines: workouts };

  if (removed_workout_ids !== undefined) {
    renamed.removed_routine_ids = removed_workout_ids;
  }

  return renamed;
};

/** `saved` with its Routine counts as `routines_*` for `workouts_*`. */
const countedAsRoutines = (saved: typeof SAVED) => {
  const { workouts_added, workouts_changed, workouts_removed, ...counts } =
    saved.changes;

  return {
    ...saved,
    changes: {
      ...counts,
      routines_added: workouts_added,
      routines_changed: workouts_changed,
      routines_removed: workouts_removed,
    },
  };
};

type ProposalNames = "routine" | "workout";

/** Where the test takes the proposal once it's drawn, and how. */
const STATES = {
  declined: { button: PLAN_PROPOSAL_DECLINE, shown: PLAN_PROPOSAL_ENDED },
  notSaved: { button: PLAN_PROPOSAL_ACCEPT, shown: PLAN_PROPOSAL_NOT_SAVED },
  saved: { button: PLAN_PROPOSAL_ACCEPT, shown: PLAN_PROPOSAL_SAVED },
  saving: { button: PLAN_PROPOSAL_ACCEPT, shown: null },
  waiting: { button: null, shown: PLAN_PROPOSAL_ACCEPT },
  withdrawn: { button: null, shown: PLAN_PROPOSAL_ENDED },
} as const;

describe("a Plan Proposal under either set of names", () => {
  beforeEach(() => {
    setDeviceLanguages(["en-US"]);
  });

  /**
   * The whole screen, as it serializes, once a proposal sent under `names`
   * has reached `state`, in a Conversation of its own; the screen is
   * unmounted after.
   */
  const drawnIn = async ({
    input,
    names,
    saved,
    state,
  }: {
    input: FakeToolCall["input"];
    names: ProposalNames;
    saved: typeof SAVED;
    state: keyof typeof STATES;
  }) => {
    storage.clearAll();
    fileSystem.reset();
    await mount();

    const base = {
      input: names === "routine" ? underRoutineNames(input) : input,
      name: "propose_plan",
    };

    const output = names === "routine" ? countedAsRoutines(saved) : saved;

    fakeArnold.holdNextToolCallForApproval(
      state === "notSaved"
        ? { ...base, error: PLAN_CHANGED }
        : { ...base, output }
    );

    const user = userEvent.setup();
    await user.type(screen.getByPlaceholderText("Message Arnold"), "Plan it");
    await user.press(screen.getByLabelText("Send message"));
    await screen.findByTestId(PLAN_PROPOSAL_ACCEPT);
    await settle(queryClient);

    const { button, shown } = STATES[state];
    const release = state === "saving" ? fakeArnold.holdNextSend() : null;

    if (state === "withdrawn") {
      await user.type(
        screen.getByPlaceholderText("Ask for changes…"),
        "Make it 10 reps"
      );
      await user.press(screen.getByLabelText("Send message"));
    }

    if (button !== null) {
      await user.press(screen.getByTestId(button));
    }

    if (release === null) {
      await screen.findByTestId(shown ?? PLAN_PROPOSAL_CARD);
      await settle(queryClient);
    } else {
      await screen.findByText("Saving…");
    }

    // As it serializes: its handlers are new closures each mount
    const drawn = JSON.stringify(screen.toJSON());

    release?.();
    await settle(queryClient);
    await screen.unmount();

    return drawn;
  };

  it.each(Object.keys(STATES) as (keyof typeof STATES)[])(
    "draws a change %s under the Routine names exactly as under the old ones",
    async (state) => {
      const routineNamed = await drawnIn({
        input: proposal(),
        names: "routine",
        saved: SAVED,
        state,
      });

      const oldNamed = await drawnIn({
        input: proposal(),
        names: "workout",
        saved: SAVED,
        state,
      });

      expect(routineNamed).toBe(oldNamed);
    }
  );

  it("counts the saved Routines from either set of count names", async () => {
    await drawnIn({
      input: proposal(),
      names: "routine",
      saved: SAVED,
      state: "saved",
    });

    // Drawn again on a fresh mount of the same Conversation
    await mount();

    await expect(
      screen.findByText(
        "Saved: 1 Routine added, 1 Routine changed, 1 Routine removed, 1 Exercise added, 1 set added, 1 set updated, 1 set removed."
      )
    ).resolves.toBeTruthy();
  });

  it.each(Object.keys(STATES) as (keyof typeof STATES)[])(
    "draws a new Plan %s under the Routine names exactly as under the old ones",
    async (state) => {
      const routineNamed = await drawnIn({
        input: newPlanProposal(),
        names: "routine",
        saved: SAVED_NEW_PLAN,
        state,
      });

      const oldNamed = await drawnIn({
        input: newPlanProposal(),
        names: "workout",
        saved: SAVED_NEW_PLAN,
        state,
      });

      expect(routineNamed).toBe(oldNamed);
    }
  );

  it("draws nothing for a new Plan whose Routines go under neither name", async () => {
    const { workouts: _workouts, ...neither } = newPlanProposal() ?? {};

    await mount();
    fakeArnold.holdNextToolCallForApproval({
      input: neither,
      name: "propose_plan",
      output: SAVED_NEW_PLAN,
    });

    const user = userEvent.setup();
    await user.type(screen.getByPlaceholderText("Message Arnold"), "Plan it");
    await user.press(screen.getByLabelText("Send message"));
    // The held call has arrived: the composer asks for changes
    await screen.findByPlaceholderText("Ask for changes…");
    await settle(queryClient);

    expect(screen.queryByTestId(PLAN_PROPOSAL_CARD)).toBeNull();
  });
});
