/**
 * This Week on the Workout tab: the real tab screen over the fake Public API
 * (from `test-utils/`), its Workout Sessions seeded around a clock pinned to
 * Friday 27 November 2026, 18:00 in Kyiv, in English and Ukrainian.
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
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react-native";
import type { ReactNode } from "react";

import HomeScreen from "~/app/(tabs)/(home)/index";
import {
  THIS_WEEK_SECTION,
  THIS_WEEK_VOLUME_AND_TIME,
} from "~/components/home/this-week";
import {
  THIS_WEEK_MUSCLE_MAP,
  THIS_WEEK_MUSCLES_CARD,
  THIS_WEEK_MUSCLES_COUNT,
  THIS_WEEK_MUSCLES_NAMES,
  THIS_WEEK_MUSCLES_SUMMARY,
} from "~/components/home/this-week-muscles-card";
import {
  THIS_WEEK_TIME,
  THIS_WEEK_TIME_CARD,
  THIS_WEEK_TIME_DELTA,
} from "~/components/home/this-week-time-card";
import {
  THIS_WEEK_VOLUME,
  THIS_WEEK_VOLUME_BAR,
  THIS_WEEK_VOLUME_CARD,
} from "~/components/home/this-week-volume-card";
import { useWorkoutSessionHistoryQuery } from "~/hooks/queries/workout-sessions";
import { setDeviceLanguages } from "~/test-utils/device-locales";
import {
  EXERCISES_UNAVAILABLE,
  failExercises,
  fakeExercise,
  serveExercises,
} from "~/test-utils/fake-exercises";
import {
  backend,
  FAKE_USER_ID,
  fakePublicApi,
} from "~/test-utils/fake-public-api";
import { InAppLanguage } from "~/test-utils/in-app-language";
import { createTestQueryClient, settle } from "~/test-utils/query-client";

const mockPush = jest.fn();
const mockNavigate = jest.fn();

/** Whether the text is at an accessibility size, which stacks side-by-side content. */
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
  Link: ({ children }: { children: ReactNode }) => children,
  Stack: { Screen: () => null },
  useNavigation: () => ({}),
  useRouter: () => ({
    back: jest.fn(),
    canGoBack: () => true,
    dismiss: jest.fn(),
    navigate: mockNavigate,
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

jest.mock("~/hooks/revenueCat", () => ({
  useIsProQuery: () => ({ data: false }),
}));

jest.mock("~/components/exercises/exercise-image", () => () => null);

jest.mock("~/components/symbol-image", () => ({ SymbolImage: () => null }));

jest.mock("~/components/ui/dropdown-menu", () =>
  jest.requireActual("~/test-utils/dropdown-menu-stub")
);

jest.mock("~/components/ui/button", () =>
  jest.requireActual("~/test-utils/button-stub")
);

const MINUTE_MS = 60_000;

/** A local time in Kyiv, where the device is. */
const kyiv = (local: string) => new Date(`${local}+02:00`);

/** Friday 27 November 2026, 18:00: Monday is the 23rd. */
const NOW = kyiv("2026-11-27T18:00");

const originalTimeZone = process.env.TZ;

let seeded = 0;

/**
 * A finished Workout Session started at `local`, `minutes` long, its one
 * Exercise holding `sets` of `[reps, weight]`.
 */
const workoutAt = (
  local: string,
  minutes: number,
  sets: [number, number][] = [[10, 50]]
) => {
  seeded += 1;
  const id = `session-${seeded}`;
  const start = kyiv(local);

  backend.sessions.push({
    finished_at: new Date(start.getTime() + minutes * MINUTE_MS).toISOString(),
    id,
    plan_id: "plan-1",
    started_at: start.toISOString(),
    routine_id: "routine-1",
    routineName: "Legs",
  });
  backend.exercises.push({
    exercise_slug: "squat",
    id: `${id}-e1`,
    order: 1,
    workout_session_id: id,
  });

  for (const [index, [reps, weight]] of sets.entries()) {
    backend.sets.push({
      id: `${id}-e1-s${index + 1}`,
      logged_at: start.toISOString(),
      order: index + 1,
      reps_completed: reps,
      reps_recommended: reps,
      rest_recommended: null,
      weight_completed: weight,
      weight_recommended: weight,
      workout_session_exercise_id: `${id}-e1`,
    });
  }
};

/**
 * A finished 45-minute Workout Session started at `local`, each of its
 * Exercises holding `sets` logged sets of 10 × 50.
 */
const sessionAt = (local: string, exercises: [string, number][]) => {
  seeded += 1;
  const id = `session-${seeded}`;
  const start = kyiv(local);

  backend.sessions.push({
    finished_at: new Date(start.getTime() + 45 * MINUTE_MS).toISOString(),
    id,
    plan_id: "plan-1",
    started_at: start.toISOString(),
    routine_id: "routine-1",
    routineName: "Legs",
  });

  for (const [exerciseIndex, [slug, sets]] of exercises.entries()) {
    const exerciseId = `${id}-e${exerciseIndex + 1}`;

    backend.exercises.push({
      exercise_slug: slug,
      id: exerciseId,
      order: exerciseIndex + 1,
      workout_session_id: id,
    });

    for (let index = 0; index < sets; index += 1) {
      backend.sets.push({
        id: `${exerciseId}-s${index + 1}`,
        logged_at: start.toISOString(),
        order: index + 1,
        reps_completed: 10,
        reps_recommended: 10,
        rest_recommended: null,
        weight_completed: 50,
        weight_recommended: 50,
        workout_session_exercise_id: exerciseId,
      });
    }
  }
};

/**
 * The Library: a squat (quadriceps and glutes, hamstrings secondary), a
 * bench press (chest, triceps secondary), a row (back), a calf raise
 * (calves), a hip adduction (adductors, which the map has no region for) and
 * a deadlift (hamstrings); not the old `bench-press`, a slug it no longer
 * has.
 */
const serveTestExercises = () =>
  serveExercises([
    fakeExercise("squat", {
      muscle_groups: ["quadriceps", "glutes"],
      secondary_muscle_groups: ["hamstrings"],
    }),
    fakeExercise("barbell-bench-press", {
      muscle_groups: ["chest"],
      secondary_muscle_groups: ["triceps"],
    }),
    fakeExercise("barbell-row", { muscle_groups: ["back"] }),
    fakeExercise("calf-raise", { muscle_groups: ["calves"] }),
    // Each read by one test only, so no earlier test has kept a copy
    fakeExercise("seated-calf-raise", { muscle_groups: ["calves"] }),
    fakeExercise("donkey-calf-raise", { muscle_groups: ["calves"] }),
    fakeExercise("cable-row", { muscle_groups: ["back"] }),
    fakeExercise("hip-adduction", { muscle_groups: ["adductors"] }),
    fakeExercise("deadlift", { muscle_groups: ["hamstrings"] }),
  ]);

/**
 * This week: chest 4 sets, quadriceps, glutes and back 3 each, calves 2, and
 * two Exercises the Library doesn't know (an old slug among them); last week
 * a deadlift, which doesn't count.
 */
const seedMuscles = () => {
  sessionAt("2026-11-23T08:00", [["squat", 3]]);
  sessionAt("2026-11-24T19:00", [
    ["bench-press", 2],
    ["barbell-bench-press", 4],
    ["mystery-move", 5],
  ]);
  sessionAt("2026-11-26T07:30", [
    ["barbell-row", 3],
    ["calf-raise", 2],
  ]);
  sessionAt("2026-11-18T08:00", [["deadlift", 6]]);
};

/** How many of the Muscle Map's regions are lit, front and back. */
const litRegions = () => {
  let lit = 0;

  const walk = (node: unknown) => {
    const element = node as {
      children?: unknown[];
      props?: { d?: string; fillOpacity?: number };
    } | null;

    if (!element || typeof element !== "object") {
      return;
    }

    if (element.props?.d && element.props.fillOpacity === 1) {
      lit += 1;
    }

    for (const child of element.children ?? []) {
      walk(child);
    }
  };

  walk(
    screen.getByTestId(THIS_WEEK_MUSCLE_MAP, { includeHiddenElements: true })
  );

  return lit;
};

/** The Weekly goal set to `target` in October, long before this week. */
const goalOf = (target: number) => {
  backend.weeklyGoalChanges.push({
    recorded_at: kyiv("2026-10-01T10:00").toISOString(),
    target,
  });
};

const seedActivePlan = () =>
  backend.seedPlan({
    frequency: 4,
    id: "plan-1",
    is_active: true,
    name: "Strength",
    routines: [
      {
        exercises: [{ sets: 3, slug: "squat" }],
        id: "routine-1",
        name: "Legs",
      },
    ],
  });

/**
 * This week: Monday 2 t in an hour, Tuesday 1.5 t in 75 minutes, Thursday
 * 1 t in 45 minutes (3 h, 4.5 t); last week, by Friday 18:00, 155 minutes,
 * and a Saturday that comes after that point.
 */
const seedWeek = () => {
  workoutAt("2026-11-23T08:00", 60, [
    [10, 100],
    [10, 100],
  ]);
  workoutAt("2026-11-24T19:00", 75, [[10, 150]]);
  workoutAt("2026-11-26T07:30", 45, [[10, 100]]);
  workoutAt("2026-11-16T08:00", 60);
  workoutAt("2026-11-18T08:00", 95);
  workoutAt("2026-11-21T10:00", 120);
};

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

/** A Text's whole string, its nested parts (the progress line's) joined. */
const flatten = (children: unknown): string => {
  if (Array.isArray(children)) {
    return children.map(flatten).join("");
  }

  if (typeof children === "string" || typeof children === "number") {
    return String(children);
  }

  const element = children as { props?: { children?: unknown } } | null;

  return element?.props ? flatten(element.props.children) : "";
};

const textOf = (testID: string) =>
  flatten(screen.getByTestId(testID).props.children);

const labelOf = (testID: string) =>
  screen.getByTestId(testID).props.accessibilityLabel as string;

/** Each day's bar height, Monday to Sunday. */
const barHeights = () =>
  screen
    .getAllByTestId(THIS_WEEK_VOLUME_BAR, { includeHiddenElements: true })
    .map((bar) => (bar.props.style as { height: number }).height);

beforeEach(() => {
  process.env.TZ = "Europe/Kyiv";
  // Only the clock: settle() needs real timers.
  jest.useFakeTimers({
    doNotFake: [
      "hrtime",
      "nextTick",
      "performance",
      "queueMicrotask",
      "requestAnimationFrame",
      "cancelAnimationFrame",
      "requestIdleCallback",
      "cancelIdleCallback",
      "setImmediate",
      "clearImmediate",
      "setInterval",
      "clearInterval",
      "setTimeout",
      "clearTimeout",
    ],
    now: NOW,
  });
  mockNavigate.mockClear();
  mockPush.mockClear();
  mockStacked = false;
  seeded = 0;
  backend.reset();
  backend.seedProfile(FAKE_USER_ID);
});

afterEach(() => {
  jest.useRealTimers();

  if (originalTimeZone === undefined) {
    delete process.env.TZ;
  } else {
    process.env.TZ = originalTimeZone;
  }
});

/** This Week's cards in the order they're drawn, top to bottom. */
const cardOrder = () =>
  within(screen.getByTestId(THIS_WEEK_SECTION))
    .getAllByTestId(
      new RegExp(
        `^(${THIS_WEEK_MUSCLES_CARD}|${THIS_WEEK_VOLUME_CARD}|${THIS_WEEK_TIME_CARD})$`,
        "u"
      )
    )
    .map((card) => card.props.testID as string);

/** Whether the Volume and Time cards sit side by side in one row. */
const volumeAndTimeSideBySide = () =>
  String(screen.getByTestId(THIS_WEEK_VOLUME_AND_TIME).props.className)
    .split(" ")
    .includes("flex-row");

describe("This Week on the Workout tab", () => {
  it("shows Muscles Trained first, then Volume and Time side by side", async () => {
    seedActivePlan();
    goalOf(4);
    seedWeek();
    await mount();

    expect(cardOrder()).toEqual([
      THIS_WEEK_MUSCLES_CARD,
      THIS_WEEK_VOLUME_CARD,
      THIS_WEEK_TIME_CARD,
    ]);
    expect(volumeAndTimeSideBySide()).toBe(true);

    const row = within(screen.getByTestId(THIS_WEEK_VOLUME_AND_TIME));
    expect(row.getByTestId(THIS_WEEK_VOLUME_CARD)).toBeTruthy();
    expect(row.getByTestId(THIS_WEEK_TIME_CARD)).toBeTruthy();
  });

  it("stacks Volume and Time at an accessibility text size", async () => {
    mockStacked = true;
    seedActivePlan();
    goalOf(4);
    seedWeek();
    await mount();

    expect(cardOrder()).toEqual([
      THIS_WEEK_MUSCLES_CARD,
      THIS_WEEK_VOLUME_CARD,
      THIS_WEEK_TIME_CARD,
    ]);
    expect(volumeAndTimeSideBySide()).toBe(false);
    expect(textOf(THIS_WEEK_VOLUME)).toBe("4.5 t");
    expect(textOf(THIS_WEEK_TIME)).toBe("3h 00m");
  });

  it("shows no Workouts card, goal progress or streak", async () => {
    seedActivePlan();
    goalOf(4);
    seedWeek();
    backend.weeklyStreak = 3;
    await mount();

    const section = within(screen.getByTestId(THIS_WEEK_SECTION));
    expect(section.queryByText("Workouts")).toBeNull();
    expect(section.queryByText(/of 4/u)).toBeNull();
    // The week strip above shows the streak; This Week doesn't.
    expect(section.queryByText("3 wk streak")).toBeNull();
    expect(screen.queryByLabelText(/Workouts this week/u)).toBeNull();
  });

  it("shows this week's volume and time", async () => {
    seedActivePlan();
    goalOf(4);
    seedWeek();
    await mount();

    expect(textOf(THIS_WEEK_VOLUME)).toBe("4.5 t");
    expect(textOf(THIS_WEEK_TIME)).toBe("3h 00m");
    expect(textOf(THIS_WEEK_TIME_DELTA)).toBe("+25m vs last week");
    // Scaled to Monday's 2 t; a stub on the days off
    expect(barHeights()).toEqual([44, 33, 4, 22, 4, 4, 4]);
  });

  it("reads each card with its values and units spelled out", async () => {
    seedActivePlan();
    goalOf(4);
    seedWeek();
    await mount();

    expect(labelOf(THIS_WEEK_VOLUME_CARD)).toBe("Volume this week: 4.5 tonnes");
    expect(labelOf(THIS_WEEK_TIME_CARD)).toBe(
      "Training time this week: 3 hours. 25 minutes more than last week"
    );
  });

  it("shows an empty week as zeros, with no comparison", async () => {
    seedActivePlan();
    goalOf(4);
    await mount();

    expect(textOf(THIS_WEEK_VOLUME)).toBe("0 kg");
    expect(textOf(THIS_WEEK_TIME)).toBe("0m");
    expect(screen.queryByTestId(THIS_WEEK_TIME_DELTA)).toBeNull();
    expect(barHeights()).toEqual([4, 4, 4, 4, 4, 4, 4]);
    expect(labelOf(THIS_WEEK_TIME_CARD)).toBe(
      "Training time this week: 0 minutes"
    );
  });

  it("says less time than last week with a minus", async () => {
    seedActivePlan();
    goalOf(4);
    workoutAt("2026-11-23T08:00", 50);
    workoutAt("2026-11-16T08:00", 60);
    await mount();

    expect(textOf(THIS_WEEK_TIME_DELTA)).toBe("−10m vs last week");
    expect(labelOf(THIS_WEEK_TIME_CARD)).toBe(
      "Training time this week: 50 minutes. 10 minutes less than last week"
    );
  });

  it("has no card that's a button, so a tap on one does nothing", async () => {
    seedActivePlan();
    goalOf(4);
    serveTestExercises();
    seedMuscles();
    await mount();

    expect(
      within(screen.getByTestId(THIS_WEEK_SECTION)).queryAllByRole("button")
    ).toEqual([]);

    await fireEvent.press(screen.getByTestId(THIS_WEEK_MUSCLES_SUMMARY));
    await fireEvent.press(screen.getByTestId(THIS_WEEK_VOLUME_CARD));
    await fireEvent.press(screen.getByTestId(THIS_WEEK_TIME_CARD));

    expect(mockNavigate).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("shows — for what History's failed read leaves unread, and the cards still work", async () => {
    seedActivePlan();
    goalOf(4);
    seedWeek();
    fakePublicApi.failNext(
      "GET /v1/workout-sessions",
      { status: 500 },
      { status: "finished" }
    );
    await mount();

    expect(textOf(THIS_WEEK_VOLUME)).toBe("—");
    expect(textOf(THIS_WEEK_TIME)).toBe("—");
    expect(screen.queryByTestId(THIS_WEEK_TIME_DELTA)).toBeNull();
    expect(labelOf(THIS_WEEK_VOLUME_CARD)).toBe(
      "Volume this week: Not available"
    );
    expect(labelOf(THIS_WEEK_TIME_CARD)).toBe(
      "Training time this week: Not available"
    );
    // No banner, and the Routine's card still starts it
    expect(screen.queryByText("Couldn't load your plan")).toBeNull();
    expect(screen.getByRole("button", { name: "Start Legs" })).toBeTruthy();
  });

  it("keeps Volume and Time when the Weekly goals' read fails", async () => {
    seedActivePlan();
    goalOf(4);
    seedWeek();
    fakePublicApi.failNext("GET /v1/weekly-goals", { status: 500 });
    await mount();

    expect(textOf(THIS_WEEK_VOLUME)).toBe("4.5 t");
    expect(textOf(THIS_WEEK_TIME)).toBe("3h 00m");
  });

  it("keeps what it read when a refresh fails", async () => {
    seedActivePlan();
    goalOf(4);
    seedWeek();
    await mount();

    fakePublicApi.failNext(
      "GET /v1/workout-sessions",
      { status: 500 },
      { status: "finished" }
    );
    await queryClient.invalidateQueries({
      queryKey: useWorkoutSessionHistoryQuery.getKey(),
    });
    await settle(queryClient);

    expect(textOf(THIS_WEEK_VOLUME)).toBe("4.5 t");
    expect(textOf(THIS_WEEK_TIME)).toBe("3h 00m");
  });

  it("is hidden while no Plan is active", async () => {
    backend.seedPlan({ id: "plan-2", name: "Old", routines: [] });
    goalOf(4);
    await mount();

    expect(screen.getByText("No Active Plan")).toBeTruthy();
    expect(screen.queryByTestId(THIS_WEEK_SECTION)).toBeNull();
  });
});

describe("Muscles Trained on the Workout tab", () => {
  it("counts this week's primary Muscle groups and names the first three by sets", async () => {
    seedActivePlan();
    goalOf(4);
    serveTestExercises();
    seedMuscles();
    await mount();

    // Chest 4; back, glutes and quadriceps 3 each, in core's order; calves 2.
    // Triceps and hamstrings (secondary), the unknown Exercise and last
    // week's deadlift count toward none.
    expect(textOf(THIS_WEEK_MUSCLES_COUNT)).toBe("5 muscle groups");
    expect(textOf(THIS_WEEK_MUSCLES_NAMES)).toBe("Chest, Back, Glutes +2");
    expect(
      screen.getByText("Highlighted from this week's workouts")
    ).toBeTruthy();
  });

  it("reads the card, and the map as the Muscle groups trained", async () => {
    seedActivePlan();
    goalOf(4);
    serveTestExercises();
    seedMuscles();
    await mount();

    expect(labelOf(THIS_WEEK_MUSCLES_SUMMARY)).toBe(
      "Muscles Trained, 5 muscle groups, Chest, Back, Glutes and 2 more muscle groups"
    );
    expect(labelOf(THIS_WEEK_MUSCLE_MAP)).toBe(
      "Muscle map. Trained this week: Chest, Back, Glutes, Quadriceps, Calves"
    );
  });

  it("counts an old slug the Library no longer has toward no Muscle group", async () => {
    seedActivePlan();
    goalOf(4);
    serveTestExercises();
    sessionAt("2026-11-24T19:00", [
      ["bench-press", 3],
      ["calf-raise", 2],
    ]);
    await mount();

    expect(textOf(THIS_WEEK_MUSCLES_COUNT)).toBe("1 muscle group");
    expect(textOf(THIS_WEEK_MUSCLES_NAMES)).toBe("Calves");
  });

  it("counts an Exercise the Library doesn't know toward no Muscle group", async () => {
    seedActivePlan();
    goalOf(4);
    serveTestExercises();
    sessionAt("2026-11-24T19:00", [
      ["mystery-move", 8],
      ["calf-raise", 2],
    ]);
    await mount();

    expect(textOf(THIS_WEEK_MUSCLES_COUNT)).toBe("1 muscle group");
    expect(textOf(THIS_WEEK_MUSCLES_NAMES)).toBe("Calves");
  });

  it("lights the trained Muscle groups on the map", async () => {
    seedActivePlan();
    goalOf(4);
    serveTestExercises();
    sessionAt("2026-11-24T19:00", [["calf-raise", 2]]);
    await mount();

    // Calves: four regions on the front, four on the back
    expect(litRegions()).toBe(8);
  });

  it("counts and names adductors but lights nothing for them", async () => {
    seedActivePlan();
    goalOf(4);
    serveTestExercises();
    sessionAt("2026-11-24T19:00", [["hip-adduction", 3]]);
    await mount();

    expect(textOf(THIS_WEEK_MUSCLES_COUNT)).toBe("1 muscle group");
    expect(textOf(THIS_WEEK_MUSCLES_NAMES)).toBe("Adductors");
    expect(labelOf(THIS_WEEK_MUSCLE_MAP)).toBe(
      "Muscle map. Trained this week: Adductors"
    );
    expect(litRegions()).toBe(0);
  });

  it("says nothing is trained yet over a grey map in an empty week", async () => {
    seedActivePlan();
    goalOf(4);
    serveTestExercises();
    sessionAt("2026-11-18T08:00", [["deadlift", 6]]);
    await mount();

    expect(textOf(THIS_WEEK_MUSCLES_COUNT)).toBe("No muscles trained yet");
    expect(textOf(THIS_WEEK_MUSCLES_NAMES)).toBe(
      "Finish a workout to see your focus."
    );
    expect(
      screen.queryByText("Highlighted from this week's workouts")
    ).toBeNull();
    expect(labelOf(THIS_WEEK_MUSCLE_MAP)).toBe(
      "Muscle map. No muscles trained this week"
    );
    expect(litRegions()).toBe(0);
  });

  it("shows — rather than an empty week while the Exercises load", async () => {
    seedActivePlan();
    goalOf(4);
    serveTestExercises();
    sessionAt("2026-11-24T19:00", [["seated-calf-raise", 2]]);
    const release = fakePublicApi.pause("GET /v1/exercises");
    queryClient = createTestQueryClient();
    await render(
      <QueryClientProvider client={queryClient}>
        <InAppLanguage>
          <HomeScreen />
        </InAppLanguage>
      </QueryClientProvider>
    );
    await waitFor(() => expect(textOf(THIS_WEEK_TIME)).toBe("45m"));

    expect(textOf(THIS_WEEK_MUSCLES_COUNT)).toBe("—");
    expect(screen.queryByText("No muscles trained yet")).toBeNull();

    release();
    await settle(queryClient);

    expect(textOf(THIS_WEEK_MUSCLES_COUNT)).toBe("1 muscle group");
  });

  it("shows — rather than a partial count when one Exercise can't be read", async () => {
    seedActivePlan();
    goalOf(4);
    serveTestExercises();
    // The squat is read (and kept) first; the row's first read then fails
    sessionAt("2026-11-23T08:00", [["squat", 3]]);
    await mount();

    expect(textOf(THIS_WEEK_MUSCLES_COUNT)).toBe("2 muscle groups");

    sessionAt("2026-11-24T19:00", [["cable-row", 3]]);
    failExercises(EXERCISES_UNAVAILABLE);
    await mount();

    expect(textOf(THIS_WEEK_TIME)).toBe("1h 30m");
    expect(textOf(THIS_WEEK_MUSCLES_COUNT)).toBe("—");
    expect(litRegions()).toBe(0);
  });

  it("shows — when the Exercises can't be read, never an empty week", async () => {
    seedActivePlan();
    goalOf(4);
    serveTestExercises();
    sessionAt("2026-11-24T19:00", [["donkey-calf-raise", 2]]);
    failExercises(EXERCISES_UNAVAILABLE);
    await mount();

    expect(textOf(THIS_WEEK_TIME)).toBe("45m");
    expect(textOf(THIS_WEEK_MUSCLES_COUNT)).toBe("—");
    expect(screen.queryByText("No muscles trained yet")).toBeNull();
    expect(litRegions()).toBe(0);
  });

  it("shows — when History's read fails with nothing read", async () => {
    seedActivePlan();
    goalOf(4);
    serveTestExercises();
    seedMuscles();
    fakePublicApi.failNext(
      "GET /v1/workout-sessions",
      { status: 500 },
      { status: "finished" }
    );
    await mount();

    expect(textOf(THIS_WEEK_MUSCLES_COUNT)).toBe("—");
    expect(screen.queryByTestId(THIS_WEEK_MUSCLES_NAMES)).toBeNull();
    expect(labelOf(THIS_WEEK_MUSCLES_SUMMARY)).toBe(
      "Muscles Trained, Not available"
    );
    expect(litRegions()).toBe(0);
  });
});

describe("This Week across Monday midnight", () => {
  beforeEach(() => {
    // The minute clock too, so the test can move it past midnight.
    jest.useFakeTimers({
      doNotFake: [
        "hrtime",
        "nextTick",
        "performance",
        "queueMicrotask",
        "requestAnimationFrame",
        "cancelAnimationFrame",
        "requestIdleCallback",
        "cancelIdleCallback",
        "setImmediate",
        "clearImmediate",
        "setTimeout",
        "clearTimeout",
      ],
      // On the device clock, whatever zone the test runs in.
      now: new Date(2026, 10, 29, 23, 59, 30),
    });
  });

  it("reads the Weekly goals again once a new week starts, for the streak", async () => {
    seedActivePlan();
    goalOf(4);
    backend.weeklyStreak = 2;
    await mount();

    const reads = fakePublicApi.count("GET /v1/weekly-goals");

    // The clock's next tick, a minute on, lands on Monday 00:00:30.
    await act(() => {
      jest.advanceTimersByTime(60_000);
    });
    await settle(queryClient);

    expect(fakePublicApi.count("GET /v1/weekly-goals")).toBe(reads + 1);
  });

  it("reads them no more often than that within a week", async () => {
    seedActivePlan();
    goalOf(4);
    await mount();

    const reads = fakePublicApi.count("GET /v1/weekly-goals");
    // Back to 23:58, so the minute the clock ticks stays on Sunday.
    jest.setSystemTime(new Date(2026, 10, 29, 23, 58, 0));
    await act(() => {
      jest.advanceTimersByTime(60_000);
    });
    await settle(queryClient);

    expect(fakePublicApi.count("GET /v1/weekly-goals")).toBe(reads);
  });
});

describe("This Week in Ukrainian", () => {
  beforeEach(() => {
    setDeviceLanguages(["uk-UA"]);
  });

  it("shows Muscles Trained, then Volume and Time, with no Workouts card, in Ukrainian", async () => {
    seedActivePlan();
    goalOf(4);
    seedWeek();
    backend.weeklyStreak = 3;
    await mount();

    expect(screen.getByText("Цей тиждень")).toBeTruthy();
    expect(cardOrder()).toEqual([
      THIS_WEEK_MUSCLES_CARD,
      THIS_WEEK_VOLUME_CARD,
      THIS_WEEK_TIME_CARD,
    ]);
    expect(volumeAndTimeSideBySide()).toBe(true);
    expect(
      within(screen.getByTestId(THIS_WEEK_SECTION)).queryByText(/з 4/u)
    ).toBeNull();
    expect(
      within(screen.getByTestId(THIS_WEEK_SECTION)).queryByText(
        "3 тиж. поспіль"
      )
    ).toBeNull();
    expect(
      within(screen.getByTestId(THIS_WEEK_SECTION)).queryAllByRole("button")
    ).toEqual([]);
  });

  it("stacks Volume and Time at an accessibility text size in Ukrainian", async () => {
    mockStacked = true;
    seedActivePlan();
    goalOf(4);
    seedWeek();
    await mount();

    expect(volumeAndTimeSideBySide()).toBe(false);
    expect(textOf(THIS_WEEK_VOLUME)).toBe("4,5 т");
    expect(textOf(THIS_WEEK_TIME)).toBe("3 год 00 хв");
  });

  it("shows and reads every card in Ukrainian", async () => {
    seedActivePlan();
    goalOf(4);
    seedWeek();
    await mount();

    expect(textOf(THIS_WEEK_VOLUME)).toBe("4,5 т");
    expect(textOf(THIS_WEEK_TIME)).toBe("3 год 00 хв");
    expect(textOf(THIS_WEEK_TIME_DELTA)).toBe("+25 хв проти минулого тижня");
    expect(labelOf(THIS_WEEK_VOLUME_CARD)).toBe("Обсяг цього тижня: 4,5 тонни");
    expect(labelOf(THIS_WEEK_TIME_CARD)).toBe(
      "Час тренувань цього тижня: 3 години. на 25 хвилин більше, ніж минулого тижня"
    );
  });

  it("shows — for Volume and Time on a failed read in Ukrainian", async () => {
    seedActivePlan();
    goalOf(4);
    seedWeek();
    fakePublicApi.failNext(
      "GET /v1/workout-sessions",
      { status: 500 },
      { status: "finished" }
    );
    await mount();

    expect(textOf(THIS_WEEK_VOLUME)).toBe("—");
    expect(textOf(THIS_WEEK_TIME)).toBe("—");
    expect(labelOf(THIS_WEEK_VOLUME_CARD)).toBe(
      "Обсяг цього тижня: Недоступно"
    );
    expect(labelOf(THIS_WEEK_TIME_CARD)).toBe(
      "Час тренувань цього тижня: Недоступно"
    );
  });

  it("shows and reads Muscles Trained in Ukrainian", async () => {
    seedActivePlan();
    goalOf(4);
    serveTestExercises();
    seedMuscles();
    await mount();

    expect(textOf(THIS_WEEK_MUSCLES_COUNT)).toBe("5 груп м’язів");
    expect(textOf(THIS_WEEK_MUSCLES_NAMES)).toBe("Груди, Спина, Сідниці +2");
    expect(labelOf(THIS_WEEK_MUSCLES_SUMMARY)).toBe(
      "Треновані м’язи, 5 груп м’язів, Груди, Спина, Сідниці і ще 2 групи м’язів"
    );
    expect(labelOf(THIS_WEEK_MUSCLE_MAP)).toBe(
      "Карта м’язів. Треновано цього тижня: Груди, Спина, Сідниці, Квадрицепс, Литки"
    );
  });

  it("counts adductors, an old slug and an unknown Exercise in Ukrainian", async () => {
    seedActivePlan();
    goalOf(4);
    serveTestExercises();
    sessionAt("2026-11-24T19:00", [
      ["bench-press", 3],
      ["barbell-bench-press", 3],
      ["hip-adduction", 2],
      ["mystery-move", 5],
    ]);
    await mount();

    expect(textOf(THIS_WEEK_MUSCLES_COUNT)).toBe("2 групи м’язів");
    expect(textOf(THIS_WEEK_MUSCLES_NAMES)).toBe("Груди, Привідні м’язи");
  });

  it("says nothing is trained yet, and shows — on a failed read, in Ukrainian", async () => {
    seedActivePlan();
    goalOf(4);
    await mount();

    expect(textOf(THIS_WEEK_MUSCLES_COUNT)).toBe("Ще немає тренованих м’язів");
    expect(textOf(THIS_WEEK_MUSCLES_NAMES)).toBe(
      "Завершіть тренування, щоб побачити свій фокус."
    );
    expect(labelOf(THIS_WEEK_MUSCLE_MAP)).toBe(
      "Карта м’язів. Цього тижня м’язи ще не треновано"
    );

    fakePublicApi.failNext(
      "GET /v1/workout-sessions",
      { status: 500 },
      { status: "finished" }
    );
    await mount();

    expect(textOf(THIS_WEEK_MUSCLES_COUNT)).toBe("—");
    expect(labelOf(THIS_WEEK_MUSCLES_SUMMARY)).toBe(
      "Треновані м’язи, Недоступно"
    );
  });
});
