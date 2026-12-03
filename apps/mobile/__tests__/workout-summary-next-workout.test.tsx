/**
 * The Workout Summary's Next row (FIT-973): in the celebration only, "Next:
 * <Workout>", naming the active Plan's Next Workout once the active Plan has
 * been read since the finish, which moved the finished Workout to the end of
 * the rotation. Never from the Plan cached before the finish, hidden while
 * that read is pending, when it fails and with no active Plan, and never
 * waiting on This Week's reads. Mounts the real screens on the real
 * expo-router over the fake Public API, in English and Ukrainian; the
 * SwiftUI-backed primitives are swapped for plain stand-ins.
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { QueryClientProvider } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import { act, fireEvent, screen } from "@testing-library/react-native";
import { router, Slot, usePathname } from "expo-router";
import type { Href } from "expo-router";
import { useEffect } from "react";
import { Alert, Text } from "react-native";

import RoutineScreen from "~/app/plans/[planId]/routines/[routineId]/index";
import PlanWorkoutSessionRoute from "~/app/plans/[planId]/routines/[routineId]/sessions/[sessionId]/index";
import WorkoutSessionRoute from "~/app/workout-sessions/[workoutSessionId]";
import WorkoutSessionSummaryScreen from "~/app/workout-sessions/[workoutSessionId]/summary";
import { PlanUpdateSheetHost } from "~/components/workout-sessions/plan-update-sheet";
import { SUMMARY_NEXT_WORKOUT } from "~/components/workout-sessions/summary-next-workout";
import { SUMMARY_THIS_WEEK } from "~/components/workout-sessions/summary-this-week";
import {
  ACTIVE_PLAN_QUERY_KEY,
  useActivePlanQuery,
} from "~/hooks/queries/plans";
import { nextRoutineOf } from "~/hooks/start-workout";
import { storage } from "~/lib/mmkv";
import { setDeviceLanguages } from "~/test-utils/device-locales";
import { fakeExercise, serveExercises } from "~/test-utils/fake-exercises";
import {
  backend,
  FAKE_USER_ID,
  fakePublicApi,
} from "~/test-utils/fake-public-api";
import type { SeedPlan } from "~/test-utils/fake-public-api";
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

const WORKOUT = "/plans/plan-1/routines/workout-1";
const SESSION = `${WORKOUT}/sessions/s1` as const;
const SUMMARY = "/workout-sessions/s1/summary";

const FINISH_BUTTON = "finish-workout-button";

/** History's read: the list route with `status=finished`. */
const HISTORY_READ = { status: "finished" };

// Each test mounts whole screens and steps through many requests.
jest.setTimeout(60_000);

let queryClient: QueryClient;
let pathname: string;

/** The Workout tab, reading the active Plan as the real one does. */
const HomeStub = () => {
  const { data } = useActivePlanQuery();
  const next = data ? nextRoutineOf(data) : undefined;

  return <Text>{`Home next: ${next?.name ?? "none"}`}</Text>;
};

const TabsStub = () => <Slot />;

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
      "plans/[planId]/routines/[routineId]/index": RoutineScreen,
      "plans/[planId]/routines/[routineId]/sessions/[sessionId]/index":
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

/** Presses Finish on the session screen shown. */
const pressFinish = async () => {
  await fireEvent.press(screen.getByTestId(FINISH_BUTTON));
};

/** Opens the open session from Home and finishes it, as the User does. */
const finishInApp = async () => {
  await open("/", WORKOUT, SESSION);
  await pressFinish();
  await settle(queryClient);
  expect(pathname).toBe(SUMMARY);
};

const row = () => screen.queryByTestId(SUMMARY_NEXT_WORKOUT);

/** The Plan whose first Workout, `Day A`, is the one being finished. */
const seedPlan = (routines: SeedPlan["routines"], isActive = true) =>
  backend.seedPlan({
    id: "plan-1",
    is_active: isActive,
    name: "Full body",
    routines,
  });

const dayA = {
  exercises: [{ sets: 1, slug: "squat" }],
  id: "workout-1",
  name: "Day A",
};

const dayB = {
  exercises: [{ sets: 1, slug: "squat" }],
  id: "workout-2",
  name: "Day B",
};

const LANGUAGES: [string, string[], string][] = [
  ["English", ["en-US"], "Next: "],
  ["Ukrainian", ["uk-UA"], "Далі: "],
];

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Alert, "alert").mockReturnValue(undefined);
  backend.reset();
  storage.clearAll();
  backend.seedProfile(FAKE_USER_ID);
  serveExercises([
    fakeExercise("squat", { muscle_groups: ["quadriceps"], name: "Squat" }),
  ]);
  // The session being finished, its Squat logged as planned.
  backend.seed({
    exercises: [{ name: "Squat", sets: [8] }],
    id: "s1",
    startedAt: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
    routineId: "workout-1",
  });

  for (const set of backend.sets.filter(({ id }) => id.startsWith("s1-"))) {
    Object.assign(set, {
      logged_at: new Date().toISOString(),
      reps_completed: 8,
      weight_completed: 50,
    });
  }
});

describe.each(LANGUAGES)("in %s", (_language, deviceLanguages, prefix) => {
  beforeEach(() => {
    setDeviceLanguages(deviceLanguages);
  });

  it("names the Workout after the finished one, in a Plan with several", async () => {
    seedPlan([dayA, dayB]);
    await finishInApp();

    expect(row()).not.toBeNull();
    expect(screen.getByText(`${prefix}Day B`)).toBeTruthy();
    expect(screen.queryByText(`${prefix}Day A`)).toBeNull();
  });

  it("names the same Workout in a Plan with one", async () => {
    seedPlan([dayA]);
    await finishInApp();

    expect(screen.getByText(`${prefix}Day A`)).toBeTruthy();
  });

  it("is a plain row, not a button, read as its text", async () => {
    seedPlan([dayA, dayB]);
    await finishInApp();

    const shown = screen.getByTestId(SUMMARY_NEXT_WORKOUT);
    expect(shown.props.accessible).toBe(true);
    expect(shown.props.accessibilityRole).toBeUndefined();
    expect(shown.props.onPress).toBeUndefined();
  });

  it("shows no row with no active Plan", async () => {
    seedPlan([dayA, dayB], false);
    await finishInApp();

    expect(row()).toBeNull();
  });

  it("shows no row on the History entry", async () => {
    seedPlan([dayA, dayB]);
    backend.seed({
      exercises: [{ name: "Squat", sets: [8] }],
      finished: true,
      id: "done",
      routineId: "workout-1",
    });
    await open("/workout-sessions/done/summary");

    expect(row()).toBeNull();
    expect(fakePublicApi.count("GET /v1/plans/active")).toBe(0);
  });
});

describe("waiting for the active Plan after the finish", () => {
  it("shows nothing while the read is held, never the Plan cached before the finish, then the rotated Workout", async () => {
    seedPlan([dayA, dayB]);
    // Home read the active Plan before the finish: Day A next.
    await open("/");
    expect(screen.getByText("Home next: Day A")).toBeTruthy();
    // Home closes, its read kept: the finish only marks it stale.
    await go(() => router.replace(WORKOUT));
    await go(() => router.push(SESSION));

    const release = fakePublicApi.pause("GET /v1/plans/active");
    await pressFinish();
    // The read after the finish is on its way, held.
    await until(
      () =>
        pathname === SUMMARY &&
        screen.queryByText("Workout Complete!") !== null &&
        queryClient.isFetching({ queryKey: ACTIVE_PLAN_QUERY_KEY }) > 0
    );

    expect(row()).toBeNull();
    expect(screen.queryByText("Next: Day A")).toBeNull();

    release();
    await settle(queryClient);

    expect(screen.getByText("Next: Day B")).toBeTruthy();
  });

  it("shows no row when the read fails", async () => {
    seedPlan([dayA, dayB]);
    // Home's read before the finish lands; then Home closes, its read kept,
    // and the Summary's own read after the finish fails.
    await open("/");
    await go(() => router.replace(WORKOUT));
    await go(() => router.push(SESSION));
    fakePublicApi.failNext("GET /v1/plans/active", { status: 500 });
    await pressFinish();
    await settle(queryClient);
    expect(pathname).toBe(SUMMARY);

    expect(screen.getByText("Workout Complete!")).toBeTruthy();
    expect(row()).toBeNull();
  });

  it("shows the row while This Week's reads are held", async () => {
    seedPlan([dayA, dayB]);
    backend.weeklyGoalChanges.push({
      recorded_at: new Date(
        Date.now() - 30 * 24 * 60 * 60 * 1000
      ).toISOString(),
      target: 3,
    });
    const releaseGoals = fakePublicApi.pause("GET /v1/weekly-goals");

    const releaseHistory = fakePublicApi.pause(
      "GET /v1/workout-sessions",
      HISTORY_READ
    );

    await open("/", WORKOUT, SESSION);
    await pressFinish();
    await until(
      () => pathname === SUMMARY && screen.queryByText("Next: Day B") !== null
    );

    expect(screen.queryByTestId(SUMMARY_THIS_WEEK)).toBeNull();
    expect(row()).not.toBeNull();

    releaseGoals();
    releaseHistory();
    await settle(queryClient);

    expect(screen.getByTestId(SUMMARY_THIS_WEEK)).toBeTruthy();
    expect(screen.getByText("Next: Day B")).toBeTruthy();
  });
});
