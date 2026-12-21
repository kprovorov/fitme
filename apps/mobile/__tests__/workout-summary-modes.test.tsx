/**
 * The Workout Summary's two modes (FIT-968): the celebration, which only the
 * app's own Finish opens, and the History entry, every other way in (a
 * History row, Arnold's Workout Session card, the route opened directly).
 * Mounts the real screens on the real expo-router over the fake Public API;
 * the SwiftUI-backed primitives are swapped for plain stand-ins and the
 * native header for its items as buttons. A session finished elsewhere
 * landing on the History entry is `ended-workout-session.test.tsx`'s.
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
import { act, fireEvent, screen } from "@testing-library/react-native";
import {
  Navigator,
  router,
  Slot,
  TabRouter,
  useNavigationContainerRef,
  usePathname,
} from "expo-router";
import type { Href } from "expo-router";
import { useEffect } from "react";
import { Alert, Platform, Text, View } from "react-native";

import RoutineScreen from "~/app/plans/[planId]/routines/[routineId]/index";
import WorkoutSessionExerciseScreen from "~/app/plans/[planId]/routines/[routineId]/sessions/[sessionId]/exercises/[exerciseId]/index";
import PlanWorkoutSessionRoute from "~/app/plans/[planId]/routines/[routineId]/sessions/[sessionId]/index";
import WorkoutSessionRoute from "~/app/workout-sessions/[workoutSessionId]";
import WorkoutSessionSummaryScreen from "~/app/workout-sessions/[workoutSessionId]/summary";
import { WorkoutSessionCard } from "~/components/chat/cards/workout-session-card";
import WorkoutSessionHistoryRow from "~/components/views/workout-session-history-row";
import { PlanUpdateSheetHost } from "~/components/workout-sessions/plan-update-sheet";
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
import { createTestQueryClient, settle } from "~/test-utils/query-client";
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

const ROUTINE = "/plans/plan-1/routines/routine-1";
const SESSION = `${ROUTINE}/sessions/s1` as const;
const SUMMARY = "/workout-sessions/s1/summary";
const HISTORY = "/history";
const ARNOLD = "/arnold";

const FINISH_BUTTON = "finish-workout-button";

/** Wednesday 7 October 2026, the seeded session's start, in the hero. */
const DATE = "Wed, Oct 7, 2026";

// Each test mounts whole screens and steps through many requests.
jest.setTimeout(60_000);

let queryClient: QueryClient;
let navigation: ReturnType<typeof useNavigationContainerRef>;
let pathname: string;

const HomeStub = () => <Text>Workout tab</Text>;

/** Real tab routing, showing the open tab only: native tabs can't mount. */
const TabsStub = () => (
  <Navigator router={TabRouter}>
    <Slot />
  </Navigator>
);

/** History's rows, each opening its Workout Summary as History's does. */
const HistoryStub = () => {
  const { data } = useWorkoutSessionHistoryQuery();

  return (
    <View>
      {data?.sessions.map((entry) => (
        <WorkoutSessionHistoryRow
          entry={entry}
          key={entry.id}
          testID={`history-row-${entry.id}`}
          weightUnit={data.weightUnit}
        />
      ))}
    </View>
  );
};

/** Arnold's Workout Session card for the seeded session. */
const ArnoldStub = () => (
  <WorkoutSessionCard
    input={{ workout_session_id: "s1" }}
    result={{ workout_session_id: "s1" }}
    toolCallId="call-1"
  />
);

const Layout = () => {
  const container = useNavigationContainerRef();
  const shown = usePathname();

  useEffect(() => {
    navigation = container;
    pathname = shown;
  }, [container, shown]);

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
      "(tabs)/arnold/index": ArnoldStub,
      "(tabs)/history/index": HistoryStub,
      "plans/[planId]/routines/[routineId]/index": RoutineScreen,
      "plans/[planId]/routines/[routineId]/sessions/[sessionId]/exercises/[exerciseId]/index":
        WorkoutSessionExerciseScreen,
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

const logEverySet = () => {
  for (const set of backend.sets) {
    Object.assign(set, {
      logged_at: "2026-10-07T10:10:00.000Z",
      reps_completed: 8,
      weight_completed: 50,
    });
  }
};

const clearEverySet = () => {
  for (const set of backend.sets) {
    Object.assign(set, {
      logged_at: null,
      reps_completed: null,
      weight_completed: null,
    });
  }
};

const finishSeeded = () => {
  Object.assign(backend.sessions[0], {
    finished_at: "2026-10-07T11:00:00.000Z",
  });
};

/** Finishes the open session through the app's own Finish button. */
const finishInApp = async () => {
  await fireEvent.press(screen.getByTestId(FINISH_BUTTON));
  await settle(queryClient);
};

/** The screens open in the app's root stack, bottom to top. */
const openScreens = () => {
  // expo-router wraps the root layout's stack in a route of its own.
  const [root] = navigation.getRootState().routes;

  return root.state?.routes.map(({ name }) => name);
};

const pressContinue = async () => {
  await fireEvent.press(screen.getByText("Continue"));
  await settle(queryClient);
};

const backItem = (name = "Back") => screen.queryByRole("button", { name });

/** The History entry's hero: the Routine's name as the title, then the date. */
const expectHistoryEntry = (title: string) => {
  expect(screen.getByRole("header", { name: title })).toBeTruthy();
  expect(screen.getByText(DATE)).toBeTruthy();
  expect(screen.queryByText("Workout Complete!")).toBeNull();
  expect(screen.queryByText("Continue")).toBeNull();
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Alert, "alert").mockReturnValue(undefined);
  backend.reset();
  storage.clearAll();
  backend.seedProfile(FAKE_USER_ID);
  serveExercises([
    fakeExercise("squat", { name: "Squat", muscle_groups: ["quadriceps"] }),
  ]);
  backend.seedPlan({
    id: "plan-1",
    name: "Full body",
    routines: [
      {
        exercises: [{ sets: 2, slug: "squat" }],
        id: "routine-1",
        name: "Day A",
      },
    ],
  });
  backend.seed({
    exercises: [{ name: "Squat", sets: [8, null] }],
    id: "s1",
    startedAt: "2026-10-07T10:00:00.000Z",
    routineId: "routine-1",
  });
});

describe("the celebration", () => {
  it("opens on the app's own Finish, with no back item and a pinned Continue", async () => {
    logEverySet();
    await open("/", ROUTINE, SESSION);
    await finishInApp();

    expect(pathname).toBe(SUMMARY);
    expect(
      screen.getByRole("header", { name: "Workout Complete!" })
    ).toBeTruthy();
    expect(screen.getByText("Workout s1")).toBeTruthy();
    expect(screen.getByText(DATE)).toBeTruthy();
    expect(screen.getByLabelText("Sets: 2 sets")).toBeTruthy();
    expect(backItem()).toBeNull();

    // The system back gesture pops to what's under it.
    await go(() => router.back());
    expect(pathname).toBe(ROUTINE);
  });

  it("opens once Update your plan? is answered", async () => {
    // An Exercise added to it: something to save to the Plan.
    backend.exercises.push({
      exercise_slug: "lunge",
      id: "s1-e2",
      order: 2,
      workout_session_id: "s1",
    });
    backend.sets.push({
      ...backend.sets[0],
      id: "s1-e2-s1",
      order: 1,
      reps_recommended: null,
      weight_recommended: null,
      workout_session_exercise_id: "s1-e2",
    });
    logEverySet();
    await open("/", ROUTINE, SESSION);
    await finishInApp();

    expect(screen.getByText("Update your plan?")).toBeTruthy();
    expect(pathname).toBe(SESSION);

    await fireEvent.press(screen.getByText("Keep plan as is"));
    await settle(queryClient);

    expect(pathname).toBe(SUMMARY);
    expect(screen.getByText("Workout Complete!")).toBeTruthy();
    expect(backItem()).toBeNull();
  });

  it("goes to the Workout tab on Continue", async () => {
    logEverySet();
    await open("/", ROUTINE, SESSION);
    await finishInApp();

    await pressContinue();

    expect(pathname).toBe("/");
    expect(screen.getByText("Workout tab")).toBeTruthy();
  });

  it("leaves one set of tabs on Continue, however many workouts were finished", async () => {
    logEverySet();
    await open("/", ROUTINE, SESSION);
    await finishInApp();
    await pressContinue();
    expect(openScreens()).toEqual(["(tabs)"]);

    backend.seed({
      exercises: [{ name: "Squat", sets: [8] }],
      id: "s2",
      startedAt: "2026-10-08T10:00:00.000Z",
      routineId: "routine-1",
    });
    await go(() => router.push(`${ROUTINE}/sessions/s2`));
    await finishInApp();
    expect(pathname).toBe("/workout-sessions/s2/summary");
    await pressContinue();

    expect(openScreens()).toEqual(["(tabs)"]);
    expect(pathname).toBe("/");
  });

  it("goes to the Workout tab on Continue from another tab's workout", async () => {
    logEverySet();
    await open("/");
    await go(() => router.navigate(ARNOLD));
    await go(() => router.push(SESSION));
    await finishInApp();
    await pressContinue();

    expect(openScreens()).toEqual(["(tabs)"]);
    expect(pathname).toBe("/");
    expect(screen.getByText("Workout tab")).toBeTruthy();
  });

  it("goes to the Workout tab on Continue with nothing underneath", async () => {
    logEverySet();
    finishSeeded();
    await open(`${SUMMARY}?celebrate=true`);
    await pressContinue();

    expect(openScreens()).toEqual(["(tabs)"]);
    expect(pathname).toBe("/");
    expect(screen.getByText("Workout tab")).toBeTruthy();
  });

  it("is muted and says nothing was logged when no set was", async () => {
    clearEverySet();
    await open("/", ROUTINE, SESSION);
    await fireEvent.press(screen.getByTestId(FINISH_BUTTON));

    // Nothing logged: Finish asks first, offering Discard too.
    const finish = jest
      .mocked(Alert.alert)
      .mock.lastCall?.[2]?.find(({ text }) => text === "Finish");

    await act(async () => {
      finish?.onPress?.();
      await Promise.resolve();
    });
    await settle(queryClient);

    expect(pathname).toBe(SUMMARY);
    expect(
      screen.getByRole("header", { name: "Workout Finished" })
    ).toBeTruthy();
    expect(screen.queryByText("Workout Complete!")).toBeNull();
    expect(screen.getByText("No sets logged in this workout.")).toBeTruthy();
    expect(screen.queryByLabelText(/^Sets:/u)).toBeNull();
    expect(screen.queryByLabelText(/^Squat/u)).toBeNull();
    expect(screen.getByText("Continue")).toBeTruthy();
  });

  it("keeps a back item while its session can't be read, so it's never a dead end", async () => {
    logEverySet();
    finishSeeded();
    fakePublicApi.failNext("GET /v1/workout-sessions/{id}", { status: 500 });
    await open(`${SUMMARY}?celebrate=true`);

    expect(screen.getByText("Couldn't Load Workout")).toBeTruthy();
    expect(screen.queryByText("Continue")).toBeNull();

    await fireEvent.press(backItem() ?? screen.getByText("missing"));
    await settle(queryClient);
    expect(pathname).toBe("/");
  });
});

describe("the History entry", () => {
  beforeEach(() => {
    logEverySet();
    finishSeeded();
  });

  it("opens from a History row, back going to History", async () => {
    await open("/", HISTORY);
    await fireEvent.press(screen.getByTestId("history-row-s1"));
    await settle(queryClient);

    expect(pathname).toBe(SUMMARY);
    expectHistoryEntry("Workout s1");

    await fireEvent.press(backItem() ?? screen.getByText("missing"));
    await settle(queryClient);
    expect(pathname).toBe(HISTORY);
  });

  it("opens from Arnold's Workout Session card", async () => {
    await open("/", ARNOLD);
    await fireEvent.press(screen.getByText("Workout s1"));
    await settle(queryClient);

    expect(pathname).toBe(SUMMARY);
    expectHistoryEntry("Workout s1");
  });

  it("opens on the route directly, back going to the Workout tab", async () => {
    await open(SUMMARY);

    expectHistoryEntry("Workout s1");
    expect(screen.getByLabelText("Sets: 2 sets")).toBeTruthy();

    await fireEvent.press(backItem() ?? screen.getByText("missing"));
    await settle(queryClient);
    expect(pathname).toBe("/");
    expect(screen.getByText("Workout tab")).toBeTruthy();
  });

  it("says nothing was logged when no set was", async () => {
    clearEverySet();

    await open(SUMMARY);

    expectHistoryEntry("Workout s1");
    expect(screen.queryByText("Workout Finished")).toBeNull();
    expect(screen.getByText("No sets logged in this workout.")).toBeTruthy();
    expect(screen.queryByLabelText(/^Sets:/u)).toBeNull();
  });

  it("names a session whose Routine is gone as History does", async () => {
    backend.sessions[0].routine_id = null;
    await open(SUMMARY);

    expect(screen.getByRole("header", { name: "Workout" })).toBeTruthy();
    expectHistoryEntry("Workout");
  });
});

describe("on Android", () => {
  beforeEach(() => {
    // Android's native stack draws no header items: back is `headerLeft`.
    jest.replaceProperty(Platform, "OS", "android");
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("gives the History entry a back button, going to the Workout tab", async () => {
    logEverySet();
    finishSeeded();
    await open(SUMMARY);

    await fireEvent.press(screen.getByText("Back"));
    await settle(queryClient);
    expect(pathname).toBe("/");
  });

  it("gives the celebration no back button once it shows", async () => {
    logEverySet();
    await open("/", ROUTINE, SESSION);
    await finishInApp();

    expect(screen.getByText("Workout Complete!")).toBeTruthy();
    expect(screen.queryByText("Back")).toBeNull();
  });
});

describe("in Ukrainian", () => {
  beforeEach(() => {
    setDeviceLanguages(["uk-UA"]);
  });

  it("celebrates the app's own Finish", async () => {
    logEverySet();
    await open("/", ROUTINE, SESSION);
    await finishInApp();

    expect(screen.getByText("Тренування завершено!")).toBeTruthy();
    expect(screen.getByText("ср, 7 жовт. 2026 р.")).toBeTruthy();
    expect(screen.getByText("Продовжити")).toBeTruthy();
    expect(backItem("Назад")).toBeNull();
  });

  it("shows the History entry, back going to the Workout tab", async () => {
    logEverySet();
    finishSeeded();
    await open(SUMMARY);

    expect(screen.getByRole("header", { name: "Workout s1" })).toBeTruthy();
    expect(screen.queryByText("Тренування завершено!")).toBeNull();
    expect(screen.queryByText("Продовжити")).toBeNull();

    await fireEvent.press(backItem("Назад") ?? screen.getByText("missing"));
    await settle(queryClient);
    expect(pathname).toBe("/");
  });

  it("says nothing was logged, in both modes", async () => {
    clearEverySet();
    await open("/", ROUTINE, SESSION);
    await fireEvent.press(screen.getByTestId(FINISH_BUTTON));

    const finish = jest
      .mocked(Alert.alert)
      .mock.lastCall?.[2]?.find(({ text }) => text === "Завершити");

    await act(async () => {
      finish?.onPress?.();
      await Promise.resolve();
    });
    await settle(queryClient);

    expect(screen.getByText("Тренування завершено")).toBeTruthy();
    expect(
      screen.getByText("У цьому тренуванні немає записаних підходів.")
    ).toBeTruthy();

    await open(SUMMARY);

    expect(screen.getByRole("header", { name: "Workout s1" })).toBeTruthy();
    expect(
      screen.getByText("У цьому тренуванні немає записаних підходів.")
    ).toBeTruthy();
  });

  it("names a session whose Routine is gone as History does", async () => {
    logEverySet();
    finishSeeded();
    backend.sessions[0].routine_id = null;
    await open(SUMMARY);

    expect(screen.getByRole("header", { name: "Тренування" })).toBeTruthy();
  });
});
