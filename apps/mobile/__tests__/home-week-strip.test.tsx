/**
 * The top of the Workout tab with an active Plan: the month heading, the week
 * strip and the Weekly streak's pill, in place of the old Plan header. The
 * real tab screen over the fake Public API (from `test-utils/`), on a clock
 * pinned to Thursday 10 December 2026, 18:00 in Kyiv (Monday is the 7th), in
 * English and Ukrainian.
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
  within,
} from "@testing-library/react-native";
import type { ReactNode } from "react";

import HomeScreen from "~/app/(tabs)/(home)/index";
import {
  WEEK_STRIP,
  WEEK_STRIP_DAY,
  WEEK_STRIP_HEADING,
  WEEK_STRIP_MONTH,
  WEEK_STRIP_STREAK,
  WEEK_STRIP_YEAR,
} from "~/components/home/week-strip";
import type { WeekDayState } from "~/components/home/week-strip";
import { setDeviceLanguages } from "~/test-utils/device-locales";
import {
  backend,
  FAKE_USER_ID,
  fakePublicApi,
} from "~/test-utils/fake-public-api";
import { InAppLanguage } from "~/test-utils/in-app-language";
import {
  createTestQueryClient,
  settle,
  until,
} from "~/test-utils/query-client";

const mockNavigate = jest.fn();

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
    push: jest.fn(),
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

/** The clock's timers but the ones `settle()` needs real. */
const REAL_TIMERS = [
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
] as const;

/** A local time in Kyiv, where the device is. */
const kyiv = (local: string) => new Date(`${local}+02:00`);

/** Thursday 10 December 2026, 18:00: Monday is the 7th. */
const NOW = kyiv("2026-12-10T18:00");

const originalTimeZone = process.env.TZ;

let seeded = 0;

/** A finished 45-minute Workout Session started at `local`, one set logged. */
const workoutAt = (local: string, reps = 10) => {
  seeded += 1;
  const id = `session-${seeded}`;
  const start = kyiv(local);

  backend.sessions.push({
    finished_at: new Date(start.getTime() + 45 * MINUTE_MS).toISOString(),
    id,
    plan_id: "plan-1",
    routine_id: "routine-1",
    routineName: "Legs",
    started_at: start.toISOString(),
  });
  backend.exercises.push({
    exercise_slug: "squat",
    id: `${id}-e1`,
    order: 1,
    workout_session_id: id,
  });
  backend.sets.push({
    id: `${id}-e1-s1`,
    logged_at: start.toISOString(),
    order: 1,
    reps_completed: reps,
    reps_recommended: 10,
    rest_recommended: null,
    weight_completed: 50,
    weight_recommended: 50,
    workout_session_exercise_id: `${id}-e1`,
  });
};

const seedActivePlan = () =>
  backend.seedPlan({
    frequency: 4,
    goal: "strength-performance",
    id: "plan-1",
    is_active: true,
    name: "Strength",
    place: "gym",
    routines: [
      {
        exercises: [{ sets: 3, slug: "squat" }],
        id: "routine-1",
        name: "Legs",
      },
    ],
  });

/** Monday and Wednesday trained; last Sunday too, which isn't this week. */
const seedWeek = () => {
  workoutAt("2026-12-07T08:00");
  workoutAt("2026-12-09T19:00");
  workoutAt("2026-12-06T10:00");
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

/** A Text's whole string, its nested parts joined. */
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

const stripLabel = () =>
  screen.getByTestId(WEEK_STRIP).props.accessibilityLabel as string;

/** How each day is drawn, Monday to Sunday. */
const dayStates = () =>
  Array.from({ length: 7 }, (_, index) => {
    const states: WeekDayState[] = [
      "future",
      "missed",
      "today",
      "trained",
      "trainedToday",
    ];

    return states.find(
      (state) =>
        screen.queryByTestId(`${WEEK_STRIP_DAY}-${index}-${state}`, {
          includeHiddenElements: true,
        }) !== null
    );
  });

beforeEach(() => {
  process.env.TZ = "Europe/Kyiv";
  jest.useFakeTimers({ doNotFake: [...REAL_TIMERS], now: NOW });
  mockNavigate.mockClear();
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

describe("the month heading on the Workout tab", () => {
  it("shows this month's name and the year", async () => {
    seedActivePlan();
    await mount();

    expect(textOf(WEEK_STRIP_MONTH)).toBe("December");
    expect(textOf(WEEK_STRIP_YEAR)).toBe("2026");
  });

  it("shows no Plan header in its place", async () => {
    seedActivePlan();
    await mount();

    expect(screen.queryByRole("heading", { name: "Strength" })).toBeNull();
    expect(screen.queryByText("Strength")).toBeNull();
    expect(screen.queryByText("4× per week")).toBeNull();
    expect(screen.queryByText("Strength & Performance")).toBeNull();
    expect(screen.queryByText("Gym")).toBeNull();
    expect(screen.queryByText("About Strength")).toBeNull();
  });

  it("isn't there without an active Plan", async () => {
    backend.seedPlan({ id: "plan-2", name: "Old", routines: [] });
    await mount();

    expect(screen.getByText("No Active Plan")).toBeTruthy();
    expect(screen.queryByTestId(WEEK_STRIP)).toBeNull();
  });
});

describe("the week strip on the Workout tab", () => {
  it("fills the days trained, rings today and greys the days missed", async () => {
    seedActivePlan();
    seedWeek();
    await mount();

    expect(dayStates()).toEqual([
      "trained",
      "missed",
      "trained",
      "today",
      "future",
      "future",
      "future",
    ]);
  });

  it("fills and rings today once it's trained", async () => {
    seedActivePlan();
    seedWeek();
    workoutAt("2026-12-10T07:30");
    await mount();

    expect(dayStates()[3]).toBe("trainedToday");
  });

  it("doesn't count a finished Workout Session with nothing logged", async () => {
    seedActivePlan();
    workoutAt("2026-12-08T08:00", 0);
    await mount();

    expect(dayStates()[1]).toBe("missed");
  });

  it("fills no day while History is unread", async () => {
    seedActivePlan();
    seedWeek();

    const release = fakePublicApi.pause("GET /v1/workout-sessions", {
      status: "finished",
    });

    queryClient = createTestQueryClient();
    await render(
      <QueryClientProvider client={queryClient}>
        <InAppLanguage>
          <HomeScreen />
        </InAppLanguage>
      </QueryClientProvider>
    );
    // Every other read lands; the held one is the only one left.
    await until(
      () =>
        screen.queryByTestId(WEEK_STRIP) !== null &&
        queryClient.isFetching() === 1
    );

    expect(screen.getByTestId(WEEK_STRIP)).toBeTruthy();
    expect(dayStates()).toEqual([
      "future",
      "future",
      "future",
      "today",
      "future",
      "future",
      "future",
    ]);

    release();
    await settle(queryClient);

    expect(dayStates()[0]).toBe("trained");
  });

  it("fills no day when History's read fails, with no banner and no —", async () => {
    seedActivePlan();
    seedWeek();
    fakePublicApi.failNext(
      "GET /v1/workout-sessions",
      { status: 500 },
      { status: "finished" }
    );
    await mount();

    expect(dayStates()).toEqual([
      "future",
      "future",
      "future",
      "today",
      "future",
      "future",
      "future",
    ]);
    expect(screen.queryByText("Couldn't load your plan")).toBeNull();
    expect(stripLabel()).toBe("December 2026");
  });

  it("moves to the new week when the clock crosses Monday midnight", async () => {
    jest.useFakeTimers({
      doNotFake: [...REAL_TIMERS],
      // On the device clock: Sunday 13 December, 23:59:30.
      now: new Date(2026, 11, 13, 23, 59, 30),
    });
    seedActivePlan();
    seedWeek();
    await mount();

    expect(dayStates()[6]).toBe("today");
    expect(dayStates()[0]).toBe("trained");

    await act(() => {
      jest.advanceTimersByTime(MINUTE_MS);
    });
    await settle(queryClient);

    // Monday 14 December: today, and nothing of last week filled.
    expect(dayStates()).toEqual([
      "today",
      "future",
      "future",
      "future",
      "future",
      "future",
      "future",
    ]);
    expect(textOf(WEEK_STRIP_MONTH)).toBe("December");
  });
});

describe("the Weekly streak's pill on the Workout tab", () => {
  it("shows the streak", async () => {
    seedActivePlan();
    backend.weeklyStreak = 4;
    await mount();

    expect(textOf(WEEK_STRIP_STREAK)).toBe("4 wk streak");
  });

  it("is hidden at 0", async () => {
    seedActivePlan();
    backend.weeklyStreak = 0;
    await mount();

    expect(screen.queryByTestId(WEEK_STRIP_STREAK)).toBeNull();
    expect(stripLabel()).not.toMatch(/streak/u);
  });

  it("is hidden while the Weekly goals are loading", async () => {
    seedActivePlan();
    backend.weeklyStreak = 4;
    const resume = fakePublicApi.pause("GET /v1/weekly-goals");
    queryClient = createTestQueryClient();
    await render(
      <QueryClientProvider client={queryClient}>
        <InAppLanguage>
          <HomeScreen />
        </InAppLanguage>
      </QueryClientProvider>
    );
    // Every other read lands; the held one is the only one left.
    await until(
      () =>
        screen.queryByTestId(WEEK_STRIP) !== null &&
        queryClient.isFetching() === 1
    );

    expect(screen.getByTestId(WEEK_STRIP)).toBeTruthy();
    expect(screen.queryByTestId(WEEK_STRIP_STREAK)).toBeNull();

    resume();
    await settle(queryClient);

    expect(textOf(WEEK_STRIP_STREAK)).toBe("4 wk streak");
  });

  it("is hidden when the Weekly goals' read fails", async () => {
    seedActivePlan();
    backend.weeklyStreak = 4;
    fakePublicApi.failNext("GET /v1/weekly-goals", { status: 500 });
    await mount();

    expect(screen.queryByTestId(WEEK_STRIP_STREAK)).toBeNull();
  });
});

describe("the heading, strip and streak as one control", () => {
  it("reads as one button with the month, the days trained and the streak", async () => {
    seedActivePlan();
    seedWeek();
    backend.weeklyStreak = 3;
    await mount();

    const strip = screen.getByRole("button", {
      name: "December 2026. Trained on Monday, Wednesday. Weekly streak: 3 weeks",
    });

    expect(strip.props.accessibilityHint).toBe("Opens History");
  });

  it("says when no day is trained yet", async () => {
    seedActivePlan();
    await mount();

    expect(stripLabel()).toBe("December 2026. No workouts yet this week");
  });

  it("opens History", async () => {
    seedActivePlan();
    await mount();

    await fireEvent.press(screen.getByTestId(WEEK_STRIP));

    expect(mockNavigate).toHaveBeenCalledWith("/history");
  });
});

describe("the top of the Workout tab in Ukrainian", () => {
  beforeEach(() => {
    setDeviceLanguages(["uk-UA"]);
  });

  it("shows the month in its own form, never as part of a date", async () => {
    seedActivePlan();
    await mount();

    expect(textOf(WEEK_STRIP_MONTH)).toBe("Грудень");
    expect(screen.queryByText(/грудня/u)).toBeNull();
    expect(textOf(WEEK_STRIP_YEAR)).toBe("2026");
  });

  it("shows the streak's plural form and reads the strip in Ukrainian", async () => {
    seedActivePlan();
    seedWeek();
    backend.weeklyStreak = 3;
    await mount();

    expect(textOf(WEEK_STRIP_STREAK)).toBe("3 тиж. поспіль");
    expect(stripLabel()).toBe(
      "грудень 2026 р. Дні тренувань: понеділок, середа. Серія тренувань: 3 тижні"
    );
    expect(screen.getByTestId(WEEK_STRIP).props.accessibilityHint).toBe(
      "Відкриває історію"
    );
  });

  it("shows no Plan header", async () => {
    seedActivePlan();
    await mount();

    expect(screen.queryByText("Сила")).toBeNull();
    expect(screen.queryByText("4 рази на тиждень")).toBeNull();
    expect(screen.queryByText("Спортзал")).toBeNull();
  });
});

describe("the top of the Workout tab in Japanese", () => {
  beforeEach(() => {
    setDeviceLanguages(["ja-JP"]);
  });

  it("puts the year before the month and draws each day as a bare number", async () => {
    seedActivePlan();
    await mount();

    expect(textOf(WEEK_STRIP_MONTH)).toBe("12月");
    expect(
      within(screen.getByTestId(WEEK_STRIP_HEADING))
        .getAllByText(/\S/u)
        .map((node) => flatten(node.props.children))
    ).toEqual(["2026", "12月"]);
    expect(screen.getByText("10")).toBeTruthy();
    expect(screen.queryByText("10日")).toBeNull();
  });
});
