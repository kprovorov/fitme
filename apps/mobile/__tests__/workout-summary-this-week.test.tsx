/**
 * The Workout Summary's This Week (FIT-972): in the celebration only, this
 * week against the Weekly goal counting the Workout Session just finished,
 * with the Weekly streak, the reached look at or past the goal, shown only
 * once History's read and the Weekly goals have landed since the finish.
 * Mounts the real screens on the real expo-router over the fake Public API,
 * on a pinned clock with sessions seeded relative to it, in English and
 * Ukrainian; the SwiftUI-backed primitives are swapped for plain stand-ins.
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
import { act, fireEvent, screen, within } from "@testing-library/react-native";
import { router, Slot, usePathname } from "expo-router";
import type { Href } from "expo-router";
import { useEffect } from "react";
import { Alert, Text, View } from "react-native";

import WorkoutScreen from "~/app/plans/[planId]/workouts/[workoutId]/index";
import PlanWorkoutSessionRoute from "~/app/plans/[planId]/workouts/[workoutId]/sessions/[sessionId]/index";
import WorkoutSessionRoute from "~/app/workout-sessions/[workoutSessionId]";
import WorkoutSessionSummaryScreen from "~/app/workout-sessions/[workoutSessionId]/summary";
import { PlanUpdateSheetHost } from "~/components/workout-sessions/plan-update-sheet";
import {
  SUMMARY_THIS_WEEK,
  SUMMARY_THIS_WEEK_PIP,
  SUMMARY_THIS_WEEK_PROGRESS,
  SUMMARY_THIS_WEEK_REACHED,
  SUMMARY_THIS_WEEK_STREAK,
} from "~/components/workout-sessions/summary-this-week";
import { useWeeklyGoalsQuery } from "~/hooks/queries/weekly-goals";
import { useWorkoutSessionHistoryQuery } from "~/hooks/queries/workout-sessions";
import { storage } from "~/lib/mmkv";
import { setDeviceLanguages } from "~/test-utils/device-locales";
import { fakeExercise, serveExercises } from "~/test-utils/fake-exercises";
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
import { renderRouter } from "~/test-utils/render-router";

// The real router; only a screen's native header is drawn as plain buttons.
jest.mock("expo-router", () => {
  const actual =
    jest.requireActual<typeof import("expo-router")>("expo-router");

  const { StackScreenStub } = jest.requireActual<
    typeof import("~/test-utils/router-stub")
  >("~/test-utils/router-stub");

  return { ...actual, Stack: { Screen: StackScreenStub } };
});

// There is no app manifest under Jest to read the scheme from.
jest.mock("expo-linking", () => ({
  ...jest.requireActual<typeof import("expo-linking")>("expo-linking"),
  createURL: (path: string) => `fitme://${path}`,
}));

// The real Clerk SDK opens a MessagePort at import that keeps Jest alive.
jest.mock("~/lib/clerk", () => ({
  getCurrentUserId: jest.requireActual<
    typeof import("~/test-utils/signed-in-user")
  >("~/test-utils/signed-in-user").getCurrentUserId,
}));

jest.mock("@sentry/react-native", () => ({ captureException: jest.fn() }));

jest.mock("react-native-keyboard-controller", () => {
  const { ScrollView } =
    jest.requireActual<typeof import("react-native")>("react-native");

  return { KeyboardAwareScrollView: ScrollView };
});

jest.mock("~/components/exercises/exercise-image", () => () => null);

// The body diagram reads theme colors uniwind has no stylesheet for in Jest.
jest.mock("~/components/muscle-map", () => ({
  MuscleMapBack: () => null,
  MuscleMapFront: () => null,
}));

jest.mock("~/components/symbol-image", () => ({ SymbolImage: () => null }));

jest.mock("~/components/workout-sessions/rest-timer", () => () => null);

jest.mock("~/components/ui/button", () =>
  jest.requireActual("~/test-utils/button-stub")
);

jest.mock("~/components/ui/dialog", () =>
  jest.requireActual("~/test-utils/dialog-stub")
);

jest.mock("~/components/ui/dropdown-menu", () => ({
  DropdownMenu: () => null,
}));

const WORKOUT = "/plans/plan-1/workouts/workout-1";
const SESSION = `${WORKOUT}/sessions/s1` as const;
const SUMMARY = "/workout-sessions/s1/summary";
const HISTORY = "/history";

const FINISH_BUTTON = "finish-workout-button";

/** History's read: the list route with `status=finished`. */
const HISTORY_READ = { status: "finished" };

const DAY_MS = 24 * 60 * 60 * 1000;

/** A local time in Kyiv, where the device is. */
const kyiv = (local: string) => new Date(`${local}+03:00`);

/** Wednesday 7 October 2026, noon: Monday is the 5th. */
const NOW = kyiv("2026-10-07T12:00");

/** `days` days before now, as the API writes an instant. */
const daysAgo = (days: number) =>
  new Date(NOW.getTime() - days * DAY_MS).toISOString();

const originalTimeZone = process.env.TZ;

// Each test mounts whole screens and steps through many requests.
jest.setTimeout(60_000);

let queryClient: QueryClient;
let pathname: string;

const HomeStub = () => <Text>Workout tab</Text>;

const TabsStub = () => <Slot />;

/** History, reading what the real tab reads: its sessions and the goals. */
const HistoryStub = () => {
  const { data } = useWorkoutSessionHistoryQuery();
  useWeeklyGoalsQuery({ variables: { timeZone: "UTC" } });

  return (
    <View>
      <Text>{`History: ${data?.sessions.length ?? 0}`}</Text>
    </View>
  );
};

const Layout = () => {
  const shown = usePathname();

  useEffect(() => {
    pathname = shown;
  }, [shown]);

  const { Stack } =
    jest.requireActual<typeof import("expo-router")>("expo-router");

  return (
    <QueryClientProvider client={queryClient}>
      <InAppLanguage>
        <Stack screenOptions={{ headerShown: false }} />
        <PlanUpdateSheetHost />
      </InAppLanguage>
    </QueryClientProvider>
  );
};

const go = async (navigate: () => void) => {
  await act(async () => {
    navigate();
    await Promise.resolve();
  });
  await settle(queryClient);
};

/** Opens the app on `path`, then pushes the others over it. */
const open = async (path: string, ...pushed: Href[]) => {
  queryClient = createTestQueryClient();
  await renderRouter(
    {
      "(tabs)/_layout": TabsStub,
      "(tabs)/index": HomeStub,
      _layout: Layout,
      "(tabs)/history/index": HistoryStub,
      "plans/[planId]/workouts/[workoutId]/index": WorkoutScreen,
      "plans/[planId]/workouts/[workoutId]/sessions/[sessionId]/index":
        PlanWorkoutSessionRoute,
      "workout-sessions/[workoutSessionId]": WorkoutSessionRoute,
      "workout-sessions/[workoutSessionId]/summary":
        WorkoutSessionSummaryScreen,
    },
    path
  );
  await settle(queryClient);

  for (const next of pushed) {
    // oxlint-disable-next-line no-await-in-loop -- Each is pushed over the last.
    await go(() => router.push(next));
  }
};

/** A finished Workout Session started `days` days ago, `reps` logged. */
const finishedDaysAgo = (id: string, days: number, reps: number | null = 8) =>
  backend.seed({
    exercises: [{ name: "Squat", sets: [reps] }],
    finished: true,
    id,
    startedAt: daysAgo(days),
    workoutId: "workout-1",
  });

/** Every set of the open session `s1` logged with `reps` (0 counts nothing). */
const logOpenSession = (reps: number | null) => {
  for (const set of backend.sets.filter(({ id }) => id.startsWith("s1-"))) {
    Object.assign(set, {
      logged_at: reps === null ? null : daysAgo(0),
      reps_completed: reps,
      weight_completed: reps === null ? null : 50,
    });
  }
};

/** Opens the open session and finishes it in the app, as the User does. */
const finishInApp = async (...before: Href[]) => {
  await open("/", ...before, WORKOUT, SESSION);
  await fireEvent.press(screen.getByTestId(FINISH_BUTTON));

  // With nothing logged, Finish asks first: the User finishes anyway.
  const finish = jest
    .mocked(Alert.alert)
    .mock.lastCall?.[2]?.find(
      ({ style }) => style !== "cancel" && style !== "destructive"
    );

  if (finish) {
    await act(async () => {
      finish.onPress?.();
      await Promise.resolve();
    });
  }

  await settle(queryClient);
  expect(pathname).toBe(SUMMARY);
};

const card = () => screen.queryByTestId(SUMMARY_THIS_WEEK);

/** The pips, filled ones first: how many the progress fills. */
const pips = () =>
  screen
    .getAllByTestId(SUMMARY_THIS_WEEK_PIP)
    .map(({ props }) => String(props.className).includes("bg-primary"));

/** What a language shows and reads. */
interface Expected {
  heading: string;
  nothingLogged: string;
  oneOfThree: string;
  overGoal: string;
  reached: string;
  streakBadge: string;
  streakSpoken: string;
  threeOfThree: string;
  twoOfThree: string;
}

const LANGUAGES: [string, string[], Expected][] = [
  [
    "English",
    ["en-US"],
    {
      heading: "This Week",
      nothingLogged: "No sets logged in this workout.",
      oneOfThree: "1 of 3 workouts",
      overGoal: "1 over the goal",
      reached: "Weekly Goal Reached",
      streakBadge: "4-week streak!",
      streakSpoken: "Weekly streak: 4 weeks",
      threeOfThree: "3 of 3 workouts",
      twoOfThree: "2 of 3 workouts",
    },
  ],
  [
    "Ukrainian",
    ["uk-UA"],
    {
      heading: "Цей тиждень",
      nothingLogged: "У цьому тренуванні немає записаних підходів.",
      oneOfThree: "1 з 3 тренувань",
      overGoal: "понад ціль: 1",
      reached: "Ціль на тиждень досягнуто",
      streakBadge: "Серія: 4 тижні!",
      streakSpoken: "Серія тренувань: 4 тижні",
      threeOfThree: "3 з 3 тренувань",
      twoOfThree: "2 з 3 тренувань",
    },
  ],
];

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
  jest.clearAllMocks();
  jest.spyOn(Alert, "alert").mockReturnValue(undefined);
  backend.reset();
  storage.clearAll();
  backend.seedProfile(FAKE_USER_ID);
  serveExercises([
    fakeExercise("squat", { muscle_groups: ["quadriceps"], name: "Squat" }),
  ]);
  backend.seedPlan({
    id: "plan-1",
    name: "Full body",
    workouts: [
      {
        exercises: [{ sets: 1, slug: "squat" }],
        id: "workout-1",
        name: "Day A",
      },
    ],
  });
  // Three a week since long before this week.
  backend.weeklyGoalChanges.push({
    recorded_at: daysAgo(60),
    target: 3,
  });
  backend.weeklyStreak = 4;
  // The session being finished: started this morning, its Squat logged.
  backend.seed({
    exercises: [{ name: "Squat", sets: [8] }],
    id: "s1",
    startedAt: new Date(NOW.getTime() - 2 * 60 * 60 * 1000).toISOString(),
    workoutId: "workout-1",
  });
  logOpenSession(8);
  // Last Wednesday's never counts toward this week.
  finishedDaysAgo("last-week", 7);
});

afterEach(() => {
  jest.useRealTimers();
  setDeviceLanguages(["en-US"]);

  if (originalTimeZone === undefined) {
    delete process.env.TZ;
  } else {
    process.env.TZ = originalTimeZone;
  }
});

describe.each(LANGUAGES)("in %s", (_language, deviceLanguages, expected) => {
  beforeEach(() => {
    setDeviceLanguages(deviceLanguages);
  });

  it("counts the session just finished, under the goal", async () => {
    // Monday's.
    finishedDaysAgo("monday", 2);
    await finishInApp();

    expect(screen.getByRole("header", { name: expected.heading })).toBeTruthy();
    expect(
      within(screen.getByTestId(SUMMARY_THIS_WEEK)).getByText(
        expected.twoOfThree
      )
    ).toBeTruthy();
    expect(pips()).toEqual([true, true, false]);
    expect(screen.queryByTestId(SUMMARY_THIS_WEEK_REACHED)).toBeNull();
    expect(card()?.props.className).not.toContain("border-primary");
    expect(screen.getByText(expected.streakBadge)).toBeTruthy();
  });

  it("reads as one element, not a button: progress and streak", async () => {
    finishedDaysAgo("monday", 2);
    await finishInApp();

    const shown = screen.getByTestId(SUMMARY_THIS_WEEK);
    expect(shown.props.accessible).toBe(true);
    expect(shown.props.accessibilityRole).toBeUndefined();
    expect(shown.props.accessibilityLabel).toBe(
      `${expected.twoOfThree}. ${expected.streakSpoken}`
    );
  });

  it("takes the reached look once this session reaches the goal", async () => {
    finishedDaysAgo("monday", 2);
    finishedDaysAgo("tuesday", 1);
    await finishInApp();

    expect(screen.getByTestId(SUMMARY_THIS_WEEK_PROGRESS).props.children).toBe(
      expected.threeOfThree
    );
    expect(pips()).toEqual([true, true, true]);
    // The reached look: a lime stroke and the line.
    expect(card()?.props.className).toContain("border-primary");
    expect(
      within(screen.getByTestId(SUMMARY_THIS_WEEK_REACHED)).getByText(
        expected.reached
      )
    ).toBeTruthy();
    expect(card()?.props.accessibilityLabel).toBe(
      `${expected.threeOfThree}. ${expected.reached}. ${expected.streakSpoken}`
    );
  });

  it("adds +N past the goal, VoiceOver hearing how far over", async () => {
    finishedDaysAgo("monday-1", 2);
    finishedDaysAgo("monday-2", 2);
    finishedDaysAgo("tuesday", 1);
    await finishInApp();

    expect(screen.getByTestId(SUMMARY_THIS_WEEK_PROGRESS).props.children).toBe(
      `${expected.threeOfThree} +1`
    );
    expect(pips()).toEqual([true, true, true]);
    expect(screen.getByTestId(SUMMARY_THIS_WEEK_REACHED)).toBeTruthy();
    expect(card()?.props.accessibilityLabel).toBe(
      `${expected.threeOfThree}. ${expected.overGoal}. ${expected.reached}. ${expected.streakSpoken}`
    );
  });

  it("keeps the reached look for a goal reached before this session, which logged nothing", async () => {
    finishedDaysAgo("monday-1", 2);
    finishedDaysAgo("monday-2", 2);
    finishedDaysAgo("tuesday", 1);
    logOpenSession(null);
    await finishInApp();

    expect(screen.getByText(expected.nothingLogged)).toBeTruthy();
    expect(screen.getByTestId(SUMMARY_THIS_WEEK_PROGRESS).props.children).toBe(
      expected.threeOfThree
    );
    expect(screen.getByTestId(SUMMARY_THIS_WEEK_REACHED)).toBeTruthy();
  });

  it("doesn't count a session with nothing logged", async () => {
    finishedDaysAgo("monday", 2);
    logOpenSession(null);
    await finishInApp();

    expect(screen.getByTestId(SUMMARY_THIS_WEEK_PROGRESS).props.children).toBe(
      expected.oneOfThree
    );
    expect(pips()).toEqual([true, false, false]);
  });

  it("doesn't count one whose sets were logged with no reps", async () => {
    finishedDaysAgo("monday", 2);
    logOpenSession(0);
    await finishInApp();

    expect(screen.getByTestId(SUMMARY_THIS_WEEK_PROGRESS).props.children).toBe(
      expected.oneOfThree
    );
  });

  it("hides the streak badge at 0", async () => {
    backend.weeklyStreak = 0;
    await finishInApp();

    expect(screen.queryByTestId(SUMMARY_THIS_WEEK_STREAK)).toBeNull();
    expect(card()?.props.accessibilityLabel).toBe(expected.oneOfThree);
  });

  it("shows no card with no active Plan", async () => {
    backend.weeklyGoalChanges.push({ recorded_at: daysAgo(1), target: null });
    await finishInApp();

    expect(card()).toBeNull();
    expect(screen.queryByRole("header", { name: expected.heading })).toBeNull();
    // Every page of History, for nothing: never read without a goal.
    expect(fakePublicApi.count("GET /v1/workout-sessions", HISTORY_READ)).toBe(
      0
    );
  });

  it("shows no card on the History entry", async () => {
    finishedDaysAgo("s1-done", 0);
    await open("/workout-sessions/s1-done/summary");

    expect(card()).toBeNull();
    expect(fakePublicApi.count("GET /v1/weekly-goals")).toBe(0);
    expect(fakePublicApi.count("GET /v1/workout-sessions", HISTORY_READ)).toBe(
      0
    );
  });
});

describe("waiting for the reads after the finish", () => {
  it("shows nothing while History's read is held, then the new count, never the count read before the finish", async () => {
    finishedDaysAgo("monday", 2);
    // History read before the finish, holding Monday's alone.
    await open("/", HISTORY);
    expect(screen.getByText("History: 2")).toBeTruthy();

    // History closes, its reads kept: the finish only marks them stale.
    await go(() => router.replace(WORKOUT));
    await go(() => router.push(SESSION));

    const release = fakePublicApi.pause(
      "GET /v1/workout-sessions",
      HISTORY_READ
    );

    await fireEvent.press(screen.getByTestId(FINISH_BUTTON));
    await until(
      () =>
        pathname === SUMMARY &&
        screen.queryByText("Workout Complete!") !== null &&
        fakePublicApi.count("GET /v1/weekly-goals") >= 2 &&
        queryClient.isFetching({ queryKey: ["weekly-goals"] }) === 0
    );

    expect(card()).toBeNull();

    release();
    await settle(queryClient);

    expect(screen.getByTestId(SUMMARY_THIS_WEEK_PROGRESS).props.children).toBe(
      "2 of 3 workouts"
    );
  });

  it("shows nothing while the Weekly goals are held, then the card", async () => {
    finishedDaysAgo("monday", 2);
    await open("/", HISTORY);
    // History closes, its reads kept: the finish only marks them stale.
    await go(() => router.replace(WORKOUT));
    await go(() => router.push(SESSION));
    const release = fakePublicApi.pause("GET /v1/weekly-goals");
    await fireEvent.press(screen.getByTestId(FINISH_BUTTON));
    await until(
      () =>
        pathname === SUMMARY &&
        screen.queryByText("Workout Complete!") !== null &&
        fakePublicApi.count("GET /v1/weekly-goals") >= 2
    );
    // Room for anything the stale Weekly goals could start to land.
    let ticks = 0;
    await until(() => {
      ticks += 1;

      return ticks > 50;
    });

    expect(card()).toBeNull();
    // Without a goal read since the finish, History isn't read again yet.
    expect(fakePublicApi.count("GET /v1/workout-sessions", HISTORY_READ)).toBe(
      1
    );

    release();
    await settle(queryClient);

    expect(screen.getByTestId(SUMMARY_THIS_WEEK_PROGRESS).props.children).toBe(
      "2 of 3 workouts"
    );
  });

  it("shows no card when History's read fails", async () => {
    fakePublicApi.failNext(
      "GET /v1/workout-sessions",
      { status: 500 },
      HISTORY_READ
    );
    await finishInApp();

    expect(screen.getByText("Workout Complete!")).toBeTruthy();
    expect(card()).toBeNull();
  });

  it("shows no card when the Weekly goals' read fails", async () => {
    fakePublicApi.failNext("GET /v1/weekly-goals", { status: 500 });
    await finishInApp();

    expect(screen.getByText("Workout Complete!")).toBeTruthy();
    expect(card()).toBeNull();
  });
});
