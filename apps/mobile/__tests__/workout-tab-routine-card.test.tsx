/**
 * The Workout tab's Routine card (FIT-1101) on the mounted-screen seam: the
 * real tab screen under the root layout's language sync, with the Public API
 * swapped for its fake and Exercises served by its Exercise routes (both from
 * `test-utils/`). Jest lays nothing out, so the badge row's fit is driven by
 * firing `layout` events with chosen widths.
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

import HomeScreen from "~/app/(tabs)/(home)/index";
import {
  EXERCISE_IMAGE,
  EXERCISE_IMAGE_PLACEHOLDER,
} from "~/components/exercises/exercise-image";
import { setDeviceLanguages } from "~/test-utils/device-locales";
import { fakeExercise, serveExercises } from "~/test-utils/fake-exercises";
import {
  backend,
  FAKE_USER_ID,
  fakePublicApi,
} from "~/test-utils/fake-public-api";
import { InAppLanguage } from "~/test-utils/in-app-language";
import { createTestQueryClient, settle } from "~/test-utils/query-client";

const mockPush = jest.fn();

// Jest's window answers a text scale of 2, an accessibility size; each test
// says which layout it draws.
let mockStacked = false;

jest.mock("~/hooks/stacked-layout", () => ({
  useStackedLayout: () => mockStacked,
}));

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

/** Eight Exercises the Library serves. */
const SLUGS = ["a", "b", "c", "d", "e", "f", "g", "h"].map(
  (letter) => `exercise-${letter}`
);

const ROUTINE = "routine-mix";
const ROW = `routine-card-muscles-${ROUTINE}`;

let queryClient = createTestQueryClient();

const mount = async () => {
  queryClient = createTestQueryClient();
  await render(
    <QueryClientProvider client={queryClient}>
      <InAppLanguage>
        <HomeScreen />
      </InAppLanguage>
    </QueryClientProvider>
  );
  await settle(queryClient);
};

/** Seeds the active Plan with one Routine of these Exercises. */
const seedRoutine = (
  exercises: { sets: number; slug: string }[],
  name = "Mix"
) => {
  backend.seedPlan({
    id: "plan-1",
    is_active: true,
    name: "Strength",
    routines: [{ exercises, id: ROUTINE, name }],
  });
};

const card = () => within(screen.getByTestId(`routine-card-${ROUTINE}`));

/** The Exercises' slugs, in order, with that many sets each. */
const exercisesOf = (count: number) =>
  SLUGS.slice(0, count).map((slug) => ({ sets: 3, slug }));

/** The keys of the badges the row shows, in order, "+N" as `more`. */
const shownBadges = () =>
  within(screen.getByTestId(ROW))
    .getAllByTestId(new RegExp(`^${ROW}-`, "u"))
    .map((badge) => String(badge.props.testID).replace(`${ROW}-`, ""));

/** Lays the row out at `width` and its hidden badges at `widths`. */
const layOut = async (
  width: number,
  widths: Record<string, number>,
  moreWidth: number
) => {
  const layout = (testID: string, layoutWidth: number) => {
    void fireEvent(
      screen.getByTestId(testID, { includeHiddenElements: true }),
      "layout",
      { nativeEvent: { layout: { height: 22, width: layoutWidth } } }
    );
  };

  await act(() => {
    for (const [key, badgeWidth] of Object.entries(widths)) {
      layout(`${ROW}-measure-${key}`, badgeWidth);
    }

    layout(`${ROW}-measure-more`, moreWidth);
    layout(ROW, width);
  });
};

/**
 * A Routine whose planned sets rank its groups Chest (4), then Glutes and
 * Quadriceps (3 each, core's order), then Back and Biceps (2 each), with an
 * Exercise the Library doesn't have adding nothing.
 */
const seedRankedRoutine = () => {
  serveExercises([
    fakeExercise("squat", {
      muscle_groups: ["quadriceps", "glutes"],
      name: "Squat",
      translations: { uk: { name: "Присідання" } },
    }),
    fakeExercise("bench", { muscle_groups: ["chest"] }),
    fakeExercise("row", { muscle_groups: ["back"] }),
    fakeExercise("curl", { muscle_groups: ["biceps"] }),
  ]);
  seedRoutine([
    { sets: 2, slug: "row" },
    { sets: 3, slug: "squat" },
    { sets: 10, slug: "not-in-the-library" },
    { sets: 4, slug: "bench" },
    { sets: 2, slug: "curl" },
  ]);
};

const RANKED = ["chest", "glutes", "quadriceps", "back", "biceps"];

/** The ranked groups' badge widths, and the "+N" badge's. */
const RANKED_WIDTHS = {
  back: 45,
  biceps: 55,
  chest: 50,
  glutes: 60,
  quadriceps: 90,
};

const MORE_WIDTH = 30;

beforeEach(() => {
  jest.clearAllMocks();
  mockStacked = false;
  backend.reset();
  backend.seedProfile(FAKE_USER_ID);
  serveExercises(SLUGS.map((slug) => fakeExercise(slug)));
});

describe("the Routine card's thumbnails", () => {
  it("shows one Exercise in the first of four slots, the rest blank", async () => {
    seedRoutine(exercisesOf(1));
    await mount();

    expect(card().getAllByTestId(EXERCISE_IMAGE)).toHaveLength(1);
    expect(card().queryByTestId(`routine-card-more-${ROUTINE}`)).toBeNull();
  });

  it("fills all four slots with four Exercises and no +N", async () => {
    seedRoutine(exercisesOf(4));
    await mount();

    expect(card().getAllByTestId(EXERCISE_IMAGE)).toHaveLength(4);
    expect(card().queryByTestId(`routine-card-more-${ROUTINE}`)).toBeNull();
  });

  it("shows three Exercises and +N in the fourth slot past four", async () => {
    seedRoutine(exercisesOf(6));
    await mount();

    // Six Exercises: three thumbnails, then "+3" (six less three).
    expect(card().getAllByTestId(EXERCISE_IMAGE)).toHaveLength(3);
    expect(
      within(card().getByTestId(`routine-card-more-${ROUTINE}`)).getByText("+3")
    ).toBeTruthy();
  });

  it("shows the dumbbell tile for an Exercise the Library doesn't have", async () => {
    seedRoutine([
      { sets: 3, slug: "not-in-the-library" },
      { sets: 3, slug: SLUGS[0] ?? "" },
    ]);
    await mount();

    expect(card().getAllByTestId(EXERCISE_IMAGE)).toHaveLength(1);
    // The tiles are decoration, hidden from VoiceOver.
    expect(
      card().getAllByTestId(EXERCISE_IMAGE_PLACEHOLDER, {
        includeHiddenElements: true,
      })
    ).toHaveLength(2);
  });
});

describe("the Routine card's name", () => {
  it("cuts a long name at two lines", async () => {
    seedRoutine(
      exercisesOf(1),
      "Upper body push and pull with a long finisher circuit"
    );
    await mount();

    expect(
      card().getByTestId(`routine-card-name-${ROUTINE}`).props.numberOfLines
    ).toBe(2);
  });
});

describe("the Routine card's layout", () => {
  const classes = () =>
    String(card().getByTestId(`routine-card-open-${ROUTINE}`).props.className);

  it("puts the thumbnails beside the name", async () => {
    seedRoutine(exercisesOf(2));
    await mount();

    expect(classes()).toContain("flex-row");
    expect(classes()).not.toContain("flex-col");
  });

  it("puts the thumbnails above the name at an accessibility text size", async () => {
    mockStacked = true;
    seedRoutine(exercisesOf(2));
    await mount();

    expect(classes()).toContain("flex-col");
    expect(classes()).not.toContain("flex-row");
  });
});

describe("the Routine card's Muscle badges", () => {
  it("ranks the primary groups by planned sets, ties in core's order", async () => {
    seedRankedRoutine();
    await mount();

    expect(shownBadges()).toEqual(RANKED);
    expect(
      within(screen.getByTestId(ROW)).getByText("Quadriceps")
    ).toBeTruthy();
  });

  it("shows no row when no Exercise resolves", async () => {
    seedRoutine([{ sets: 3, slug: "not-in-the-library" }]);
    await mount();

    expect(screen.queryByTestId(ROW)).toBeNull();
    expect(
      screen.queryByTestId(ROW, { includeHiddenElements: true })
    ).toBeNull();
  });

  it("shows every badge that fits one line", async () => {
    seedRankedRoutine();
    await mount();

    await layOut(400, RANKED_WIDTHS, MORE_WIDTH);

    expect(shownBadges()).toEqual(RANKED);
  });

  it("shows as many as fit, then +N for the rest", async () => {
    seedRankedRoutine();
    await mount();

    // Chest and Glutes with "+3" take 50 + 8 + 60 + 8 + 30 = 156 of 200;
    // Quadriceps would need 98 more.
    await layOut(200, RANKED_WIDTHS, MORE_WIDTH);

    expect(shownBadges()).toEqual(["chest", "glutes", "more"]);
    expect(
      within(screen.getByTestId(`${ROW}-more`)).getByText("+3")
    ).toBeTruthy();
  });

  it("always shows the first badge, even when it doesn't fit", async () => {
    seedRankedRoutine();
    await mount();

    await layOut(60, RANKED_WIDTHS, MORE_WIDTH);

    expect(shownBadges()).toEqual(["chest", "more"]);
    expect(
      within(screen.getByTestId(`${ROW}-more`)).getByText("+4")
    ).toBeTruthy();
  });

  it("follows a new width when the row is laid out again", async () => {
    seedRankedRoutine();
    await mount();

    await layOut(200, RANKED_WIDTHS, MORE_WIDTH);
    await layOut(400, RANKED_WIDTHS, MORE_WIDTH);

    expect(shownBadges()).toEqual(RANKED);
  });

  it("reads every group in the card's label, the ones cut to +N included", async () => {
    seedRankedRoutine();
    await mount();

    await layOut(200, RANKED_WIDTHS, MORE_WIDTH);

    expect(
      screen.getByTestId(`routine-card-open-${ROUTINE}`).props
        .accessibilityLabel
    ).toBe(
      "Mix, 5 exercises, 60 minutes, Muscle groups: Chest, Glutes, Quadriceps, Back, Biceps"
    );
  });
});

describe("the Routine card's actions", () => {
  it("gives Start its play icon", async () => {
    seedRoutine(exercisesOf(2));
    await mount();

    expect(screen.getByRole("button", { name: "Start Mix" }).props.icon).toBe(
      "play.fill"
    );
  });

  it("opens the Routine screen from anywhere on the card but Start", async () => {
    seedRoutine(exercisesOf(2));
    await mount();

    await fireEvent.press(screen.getByTestId(`routine-card-open-${ROUTINE}`));

    expect(mockPush).toHaveBeenCalledWith(`/plans/plan-1/routines/${ROUTINE}`);
    expect(fakePublicApi.count(START)).toBe(0);
  });
});

describe("the Routine card in Ukrainian", () => {
  beforeEach(() => {
    setDeviceLanguages(["uk-UA"]);
  });

  it("names the ranked groups in Ukrainian", async () => {
    seedRankedRoutine();
    await mount();

    expect(shownBadges()).toEqual(RANKED);

    const row = within(screen.getByTestId(ROW));

    for (const name of ["Груди", "Сідниці", "Квадрицепс", "Спина", "Біцепс"]) {
      expect(row.getByText(name)).toBeTruthy();
    }
  });

  it("cuts the badges to +N and reads every group in Ukrainian", async () => {
    seedRankedRoutine();
    await mount();

    await layOut(200, RANKED_WIDTHS, MORE_WIDTH);

    expect(shownBadges()).toEqual(["chest", "glutes", "more"]);
    expect(
      within(screen.getByTestId(`${ROW}-more`)).getByText("+3")
    ).toBeTruthy();
    expect(
      screen.getByTestId(`routine-card-open-${ROUTINE}`).props
        .accessibilityLabel
    ).toBe(
      "Mix, 5 вправ, 60 хвилин, Групи м’язів: Груди, Сідниці, Квадрицепс, Спина, Біцепс"
    );
  });

  it("shows +N in the fourth slot and Start with its icon", async () => {
    seedRoutine(exercisesOf(6));
    await mount();

    expect(
      within(card().getByTestId(`routine-card-more-${ROUTINE}`)).getByText("+3")
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Почати: Mix" }).props.icon).toBe(
      "play.fill"
    );
  });
});
