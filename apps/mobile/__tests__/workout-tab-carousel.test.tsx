/**
 * The Workout tab's carousel on the mounted-screen seam: the real tab screen
 * with the Public API swapped for its fake, Exercises served by its
 * Exercise routes (both from `test-utils/`).
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react-native";
import { Alert, Dimensions, ScrollView } from "react-native";

import HomeScreen from "~/app/(tabs)/(home)/index";
import {
  EXERCISE_IMAGE,
  EXERCISE_IMAGE_PLACEHOLDER,
} from "~/components/exercises/exercise-image";
import {
  CARD_GAP,
  CARD_INSET,
  ROUTINE_CAROUSEL_DOT,
  ROUTINE_CAROUSEL_DOTS,
} from "~/components/routines/routine-carousel";
import { fakeExercise, serveExercises } from "~/test-utils/fake-exercises";
import {
  backend,
  FAKE_USER_ID,
  fakePublicApi,
} from "~/test-utils/fake-public-api";
import { createTestQueryClient, settle } from "~/test-utils/query-client";

const mockPush = jest.fn();

// The Create Plan tiles' paywall (no Plan active); its real module is ESM
// Jest can't load.
jest.mock("react-native-purchases-ui", () => ({
  __esModule: true,
  default: { presentPaywall: () => Promise.resolve() },
}));

jest.mock("expo-router", () => ({
  Link: ({ children }: { children: unknown }) => children,
  Stack: { Screen: () => null },
  useNavigation: () => ({}),
  useRouter: () => ({
    back: jest.fn(),
    canGoBack: () => true,
    dismiss: jest.fn(),
    push: mockPush,
    replace: jest.fn(),
  }),
}));

jest.mock("@clerk/expo", () => ({
  useUser: () => ({ isLoaded: true, user: { id: "user-1" } }),
}));

jest.mock("react-native-purchases", () => ({
  __esModule: true,
  default: { invalidateCustomerInfoCache: () => Promise.resolve() },
}));

// The real Clerk SDK (reached through the Routine cards) opens a MessagePort
// at import that keeps Jest alive.
jest.mock("~/lib/clerk", () => ({
  getCurrentUserId: () =>
    jest.requireActual<typeof import("~/test-utils/fake-public-api")>(
      "~/test-utils/fake-public-api"
    ).FAKE_USER_ID,
}));

jest.mock("~/components/symbol-image", () => ({ SymbolImage: () => null }));

jest.mock("~/components/ui/dropdown-menu", () =>
  jest.requireActual("~/test-utils/dropdown-menu-stub")
);

jest.mock("~/components/ui/button", () =>
  jest.requireActual("~/test-utils/button-stub")
);

const START = "POST /v1/workout-sessions";

// Any Finish button, and an elapsed time like 12:34.
const FINISH = /^Finish/u;
const ELAPSED_TIME = /\d+:\d\d/u;

// A card's own testID, `routine-card-<Routine id>`.
const CARD_ID = /^routine-card-routine-/u;

// A Workout Session screen of `routine-legs`.
const LEGS_SESSION_PATH =
  /^\/plans\/plan-1\/routines\/routine-legs\/sessions\/.+/u;

/** Eight Exercises the Library serves, for the "+N" slot. */
const FULL_BODY_SLUGS = [
  "bench-press",
  "push-up",
  "dips",
  "fly",
  "squat",
  "lunge",
  "row",
  "curl",
];

let queryClient = createTestQueryClient();

const pressAlertButton = async (text: string) => {
  const buttons = jest.mocked(Alert.alert).mock.calls.at(-1)?.[2];

  const button = buttons?.find((candidate) => candidate.text === text);
  await act(() => button?.onPress?.());
};

const mount = async () => {
  queryClient = createTestQueryClient();
  await render(
    <QueryClientProvider client={queryClient}>
      <HomeScreen />
    </QueryClientProvider>
  );
  await settle(queryClient);
};

const cardOf = (routineId: string) =>
  screen.getByTestId(`routine-card-${routineId}`);

/** The cards' Routine ids, in the carousel's order. */
const cardIds = () =>
  within(screen.getByTestId("routine-carousel"))
    .getAllByTestId(CARD_ID)
    .map((card) =>
      String(card.props.testID).replace("routine-card-routine-", "")
    );

/** The card's one button opening its Routine screen. */
const cardButtonOf = (routineId: string) =>
  screen.getByTestId(`routine-card-open-${routineId}`);

/** Opens Workout Session `s1` of the Plan's Routine `routineId`. */
const openSessionOf = (routineId: string, routineName: string) => {
  backend.seed({ exercises: [], id: "s1" });
  const session = backend.sessions.find(({ id }) => id === "s1");

  if (session) {
    session.routine_id = routineId;
    session.routineName = routineName;
  }
};

/** Opens a Workout Session whose Routine is gone (or of another Plan). */
const openOrphanSession = () => {
  backend.sessions.push({
    finished_at: null,
    id: "orphan",
    plan_id: null,
    started_at: "2026-10-29T09:00:00.000Z",
    routine_id: null,
    routineName: "Gone",
  });
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Alert, "alert").mockReturnValue(undefined);
  backend.reset();
  backend.seedProfile(FAKE_USER_ID);
  serveExercises(FULL_BODY_SLUGS.map((slug) => fakeExercise(slug)));
  backend.seedPlan({
    id: "plan-1",
    is_active: true,
    name: "Strength",
    routines: [
      {
        exercises: [
          { sets: 3, slug: "squat" },
          { sets: 3, slug: "lunge" },
        ],
        id: "routine-legs",
        name: "Legs",
        order: 3,
      },
      {
        exercises: [
          { sets: 3, slug: "bench-press" },
          { sets: 3, slug: "push-up" },
          { sets: 3, slug: "dips" },
          { sets: 3, slug: "fly" },
        ],
        id: "routine-push",
        name: "Push",
        order: 1,
      },
      {
        exercises: [{ sets: 3, slug: "not-in-the-library" }],
        id: "routine-pull",
        name: "Pull",
        order: 2,
      },
      {
        exercises: FULL_BODY_SLUGS.map((slug) => ({ sets: 2, slug })),
        id: "routine-full",
        name: "Full Body",
        order: 4,
      },
    ],
  });
});

describe("the Workout tab's carousel", () => {
  it("shows the Next Routine first, then the rest in rotation order", async () => {
    await mount();

    expect(cardIds()).toEqual(["push", "pull", "legs", "full"]);
    expect(screen.queryByText("Next Workout")).toBeNull();
  });

  it("shows each card's name, Exercise count and the Plan's duration", async () => {
    await mount();

    const push = within(cardOf("routine-push"));
    expect(push.getByText("Push")).toBeTruthy();
    expect(push.getByText("4 exercises")).toBeTruthy();
    expect(push.getByText("60 min")).toBeTruthy();
    expect(within(cardOf("routine-pull")).getByText("1 exercise")).toBeTruthy();
  });

  it("shows a thumbnail per Exercise, in the Routine's order", async () => {
    await mount();

    const push = within(cardOf("routine-push"));
    expect(push.getAllByTestId(EXERCISE_IMAGE)).toHaveLength(4);
    expect(push.queryByTestId("routine-card-more-routine-push")).toBeNull();
  });

  it("puts +N in the fourth of four slots past them", async () => {
    await mount();

    // Eight Exercises: three thumbnails, then "+5" in the fourth slot.
    const full = within(cardOf("routine-full"));
    expect(full.getAllByTestId(EXERCISE_IMAGE)).toHaveLength(3);
    expect(
      within(full.getByTestId("routine-card-more-routine-full")).getByText("+5")
    ).toBeTruthy();
  });

  it("shows a dumbbell tile for an Exercise the Library hasn't resolved", async () => {
    await mount();

    const pull = within(cardOf("routine-pull"));
    // The tile is decoration, hidden from VoiceOver.
    expect(
      pull.getAllByTestId(EXERCISE_IMAGE_PLACEHOLDER, {
        includeHiddenElements: true,
      })
    ).toHaveLength(1);
    expect(pull.queryByTestId(EXERCISE_IMAGE)).toBeNull();
  });

  it("shows no Cover or Preview", async () => {
    await mount();

    expect(screen.queryByTestId("routine-cover-routine-push")).toBeNull();
    expect(screen.queryByText("Preview")).toBeNull();
    expect(screen.queryByRole("button", { name: "Preview Push" })).toBeNull();
  });

  it("reads each card as one button with its details, then its Start", async () => {
    await mount();

    const card = cardButtonOf("routine-push");
    expect(card.props).toMatchObject({
      accessibilityHint: "Opens the routine",
      accessibilityLabel: "Push, 4 exercises, 60 minutes, Muscle groups: Chest",
      accessibilityRole: "button",
    });
    expect(
      screen.getByRole("button", {
        name: "Full Body, 8 exercises, 60 minutes, Muscle groups: Chest",
      })
    ).toBeTruthy();

    for (const name of ["Push", "Pull", "Legs", "Full Body"]) {
      expect(
        screen.getByRole("button", { name: `Start ${name}` })
      ).toBeTruthy();
    }
  });

  it("leaves the duration out of the card and its label while it's unset", async () => {
    backend.reset();
    backend.seedProfile(FAKE_USER_ID);
    backend.seedPlan({
      id: "plan-1",
      is_active: true,
      name: "Strength",
      workout_duration: null,
      routines: [
        {
          exercises: [{ sets: 3, slug: "squat" }],
          id: "routine-legs",
          name: "Legs",
        },
      ],
    });
    await mount();

    expect(screen.queryByText("60 min")).toBeNull();
    expect(cardButtonOf("routine-legs").props.accessibilityLabel).toBe(
      "Legs, 1 exercise, Muscle groups: Chest"
    );
  });

  it("opens the Routine screen when the card is tapped", async () => {
    await mount();

    await fireEvent.press(cardButtonOf("routine-pull"));

    expect(mockPush).toHaveBeenCalledWith(
      "/plans/plan-1/routines/routine-pull"
    );
    expect(fakePublicApi.count(START)).toBe(0);
  });

  it("gives only the Next Routine the lime Start, the others outlined", async () => {
    await mount();

    expect(
      screen.getByRole("button", { name: "Start Push" }).props.variant
    ).toBe("default");

    for (const name of ["Pull", "Legs", "Full Body"]) {
      expect(
        screen.getByRole("button", { name: `Start ${name}` }).props.variant
      ).toBe("secondary");
    }
  });

  it("starts any card's Routine and opens its session", async () => {
    await mount();

    await fireEvent.press(screen.getByRole("button", { name: "Start Legs" }));
    await settle(queryClient);

    expect(fakePublicApi.count(START)).toBe(1);
    expect(
      fakePublicApi.requests.findLast(({ route }) => route === START)?.body
    ).toEqual({
      routine_id: "routine-legs",
    });
    expect(mockPush).toHaveBeenCalledWith(
      expect.stringMatching(LEGS_SESSION_PATH)
    );
    expect(Alert.alert).not.toHaveBeenCalled();
  });

  it("alerts on a failed Start and opens nothing", async () => {
    await mount();
    fakePublicApi.failNext(START, { status: 500 });

    await fireEvent.press(screen.getByRole("button", { name: "Start Push" }));
    await settle(queryClient);

    expect(Alert.alert).toHaveBeenCalledWith(
      "Couldn't start workout",
      "Check your connection and try again."
    );
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("puts the open session's Routine first, reading Continue in lime", async () => {
    openSessionOf("routine-legs", "Legs");
    await mount();

    expect(cardIds()).toEqual(["legs", "push", "pull", "full"]);
    expect(
      within(cardOf("routine-legs")).queryByRole("button", {
        name: "Start Legs",
      })
    ).toBeNull();

    const continueLegs = screen.getByRole("button", { name: "Continue Legs" });
    expect(continueLegs.props.variant).toBe("default");
    expect(
      screen.getByRole("button", { name: "Start Push" }).props.variant
    ).toBe("secondary");

    await fireEvent.press(continueLegs);

    expect(within(cardOf("routine-legs")).getByText("Continue")).toBeTruthy();
    expect(mockPush).toHaveBeenCalledWith(
      "/plans/plan-1/routines/routine-legs/sessions/s1"
    );
    expect(fakePublicApi.count(START)).toBe(0);
  });

  it("scrolls back to the front when a later card's Start promotes it", async () => {
    await mount();
    const scrollTo = jest.spyOn(ScrollView.prototype, "scrollTo");
    // Swiped to Legs, the third page.
    await fireEvent.scroll(screen.getByTestId("routine-carousel"), {
      nativeEvent: { contentOffset: { x: 10_000, y: 0 } },
    });

    await fireEvent.press(screen.getByRole("button", { name: "Start Legs" }));
    await settle(queryClient);

    expect(cardIds()).toEqual(["legs", "push", "pull", "full"]);
    expect(scrollTo).toHaveBeenLastCalledWith({ animated: false, x: 0 });
  });

  it("asks the API on another card's Start and alerts its 409", async () => {
    openSessionOf("routine-legs", "Legs");
    await mount();

    await fireEvent.press(screen.getByRole("button", { name: "Start Push" }));
    await settle(queryClient);

    expect(fakePublicApi.count(START)).toBe(1);
    expect(Alert.alert).toHaveBeenCalledWith(
      "Couldn't start workout",
      "Finish or discard Legs first",
      expect.anything()
    );
    expect(backend.sessions.map(({ id }) => id)).toEqual(["s1"]);
    expect(mockPush).not.toHaveBeenCalled();
    await pressAlertButton("Continue Legs");
    expect(mockPush).toHaveBeenCalledWith(
      "/plans/plan-1/routines/routine-legs/sessions/s1"
    );
  });

  it("alerts the same when Start finds a session opened elsewhere", async () => {
    await mount();
    // Opened elsewhere (MCP, another device) after the tab was read.
    openSessionOf("routine-legs", "Legs");

    await fireEvent.press(screen.getByRole("button", { name: "Start Push" }));
    await settle(queryClient);

    expect(fakePublicApi.count(START)).toBe(1);
    expect(Alert.alert).toHaveBeenCalledWith(
      "Couldn't start workout",
      "Finish or discard Legs first",
      expect.anything()
    );
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("blocks the first card's Start while a Routine outside the Plan is in progress", async () => {
    openOrphanSession();
    await mount();

    const push = within(cardOf("routine-push"));
    expect(push.queryByRole("button", { name: "Start Push" })).toBeNull();
    expect(push.getByTestId("start-workout-button").props).toMatchObject({
      accessibilityState: expect.objectContaining({ disabled: true }),
    });
    expect(
      push.getByText("Finish or discard your workout in progress first")
    ).toBeTruthy();

    await fireEvent.press(
      push.getByRole("button", { name: "Continue Workout" })
    );
    expect(mockPush).toHaveBeenCalledWith("/workout-sessions/orphan");
    expect(fakePublicApi.count(START)).toBe(0);

    // The other cards keep their outlined Start.
    expect(
      screen.getByRole("button", { name: "Start Pull" }).props.variant
    ).toBe("secondary");
  });

  it("names the Routine on the blocked card when the session is another Plan's", async () => {
    backend.seedPlan({
      id: "plan-2",
      name: "Old",
      routines: [
        {
          exercises: [{ sets: 3, slug: "squat" }],
          id: "routine-old",
          name: "Old Legs",
        },
      ],
    });
    openSessionOf("routine-old", "Old Legs");
    await mount();

    const push = within(cardOf("routine-push"));
    expect(push.getByText("Finish or discard Old Legs first")).toBeTruthy();
    expect(
      push.getByRole("button", { name: "Continue Old Legs" })
    ).toBeTruthy();
  });

  it("alerts without a name when another card's Start finds the session's Routine gone", async () => {
    openOrphanSession();
    await mount();

    await fireEvent.press(screen.getByRole("button", { name: "Start Pull" }));
    await settle(queryClient);

    expect(Alert.alert).toHaveBeenCalledWith(
      "Couldn't start workout",
      "Finish or discard your workout in progress first",
      expect.anything()
    );
    await pressAlertButton("Continue Workout");
    expect(mockPush).toHaveBeenCalledWith("/workout-sessions/orphan");
  });

  it("alerts the wait when Start is rate limited", async () => {
    await mount();
    fakePublicApi.failNext(START, { retryAfterSeconds: 12, status: 429 });

    await fireEvent.press(screen.getByRole("button", { name: "Start Push" }));
    await settle(queryClient);

    expect(Alert.alert).toHaveBeenCalledWith(
      "Couldn't start workout",
      "Too many requests: please try again in 12 s."
    );
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("has no Finish button or timer", async () => {
    openSessionOf("routine-legs", "Legs");
    await mount();

    expect(screen.queryByRole("button", { name: FINISH })).toBeNull();
    expect(screen.queryByText(ELAPSED_TIME)).toBeNull();
  });
});

describe("the carousel's dots", () => {
  /** Three Routines in rotation order, each with one Exercise. */
  const seedThreeRoutines = () => {
    backend.reset();
    backend.seedProfile(FAKE_USER_ID);
    backend.seedPlan({
      id: "plan-3",
      is_active: true,
      name: "Split",
      routines: ["push", "pull", "legs"].map((name, order) => ({
        exercises: [{ sets: 3, slug: "squat" }],
        id: `routine-${name}`,
        name,
        order: order + 1,
      })),
    });
  };

  /** Each of three dots' state, `current`, `other` or `null` for none. */
  const dotStates = () =>
    [0, 1, 2].map((index) => {
      if (screen.queryByTestId(`${ROUTINE_CAROUSEL_DOT}-${index}-current`)) {
        return "current";
      }

      return screen.queryByTestId(`${ROUTINE_CAROUSEL_DOT}-${index}-other`)
        ? "other"
        : null;
    });

  // A card is the window less its insets, the next one a gap away.
  const pageWidth = Dimensions.get("window").width - 2 * CARD_INSET + CARD_GAP;

  /** Swipes the carousel to `page`, counted from 0. */
  const swipeTo = async (page: number) => {
    await fireEvent.scroll(screen.getByTestId("routine-carousel"), {
      nativeEvent: { contentOffset: { x: page * pageWidth, y: 0 } },
    });
  };

  it("shows a dot per Routine, the first one current", async () => {
    seedThreeRoutines();
    await mount();

    expect(dotStates()).toEqual(["current", "other", "other"]);
  });

  it("moves the current dot to the card swiped to", async () => {
    seedThreeRoutines();
    await mount();

    await swipeTo(1);
    expect(dotStates()).toEqual(["other", "current", "other"]);

    await swipeTo(2);
    expect(dotStates()).toEqual(["other", "other", "current"]);
  });

  it("reads the dots to VoiceOver as one element naming the card in view", async () => {
    seedThreeRoutines();
    await mount();

    const dots = screen.getByTestId(ROUTINE_CAROUSEL_DOTS);
    expect(dots.props.accessible).toBe(true);
    expect(dots.props.accessibilityLabel).toBe("Routine 1 of 3");

    await swipeTo(2);
    expect(
      screen.getByTestId(ROUTINE_CAROUSEL_DOTS).props.accessibilityLabel
    ).toBe("Routine 3 of 3");
  });

  it("keeps the first dot current through an overscroll past the start", async () => {
    seedThreeRoutines();
    await mount();

    await fireEvent.scroll(screen.getByTestId("routine-carousel"), {
      nativeEvent: { contentOffset: { x: -0.6 * pageWidth, y: 0 } },
    });

    expect(dotStates()).toEqual(["current", "other", "other"]);
    expect(
      screen.getByTestId(ROUTINE_CAROUSEL_DOTS).props.accessibilityLabel
    ).toBe("Routine 1 of 3");
  });

  it("brings the next or previous card into view when VoiceOver adjusts the dots", async () => {
    seedThreeRoutines();
    await mount();
    const scrollTo = jest.spyOn(ScrollView.prototype, "scrollTo");
    const dots = () => screen.getByTestId(ROUTINE_CAROUSEL_DOTS);

    expect(dots().props.accessibilityRole).toBe("adjustable");
    await fireEvent(dots(), "accessibilityAction", {
      nativeEvent: { actionName: "increment" },
    });

    expect(scrollTo).toHaveBeenLastCalledWith({ animated: true, x: pageWidth });
    expect(dots().props.accessibilityLabel).toBe("Routine 2 of 3");
    expect(dotStates()).toEqual(["other", "current", "other"]);

    await fireEvent(dots(), "accessibilityAction", {
      nativeEvent: { actionName: "decrement" },
    });
    expect(scrollTo).toHaveBeenLastCalledWith({ animated: true, x: 0 });
    expect(dots().props.accessibilityLabel).toBe("Routine 1 of 3");

    // Nothing before the first card.
    scrollTo.mockClear();
    await fireEvent(dots(), "accessibilityAction", {
      nativeEvent: { actionName: "decrement" },
    });
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it("shows no dots for a Plan with one Routine", async () => {
    backend.reset();
    backend.seedProfile(FAKE_USER_ID);
    backend.seedPlan({
      id: "plan-1",
      is_active: true,
      name: "Solo",
      routines: [
        {
          exercises: [{ sets: 3, slug: "squat" }],
          id: "routine-solo",
          name: "Solo",
        },
      ],
    });
    await mount();

    expect(screen.getByText("Solo")).toBeTruthy();
    expect(screen.queryByTestId(ROUTINE_CAROUSEL_DOTS)).toBeNull();
    expect(dotStates()).toEqual([null, null, null]);
  });
});
