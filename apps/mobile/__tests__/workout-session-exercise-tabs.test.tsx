/**
 * The Exercise tabs on the Workout Session Exercise screen (FIT-1293): one
 * tab per Workout Session Exercise in its order, each read with how many of
 * its sets are logged (added sets counted), the one on screen selected.
 * Tapping one switches to it in place, so back goes to the Workout Session
 * however often the User switched; an unsaved note asks first, a rest keeps
 * counting, a save failing after the switch says so in a toast, and a
 * Workout Session finished elsewhere still moves on without asking. While
 * the Workout Session is open the row ends with "+" (FIT-1294), which opens
 * the Exercise picker and lands on the Exercise it adds, with one blank set;
 * so it shows with a single Exercise too. A finished Workout Session has no
 * "+", and no row with a single Exercise.
 *
 * Mounts the real screens on the real expo-router over the fake Public API,
 * with the app's Toaster beside them.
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
import { Alert, Keyboard, Text } from "react-native";

import RoutineScreen from "~/app/plans/[planId]/routines/[routineId]/index";
import WorkoutSessionExerciseScreen from "~/app/plans/[planId]/routines/[routineId]/sessions/[sessionId]/exercises/[exerciseId]/index";
import PlanWorkoutSessionRoute from "~/app/plans/[planId]/routines/[routineId]/sessions/[sessionId]/index";
import WorkoutSessionRoute from "~/app/workout-sessions/[workoutSessionId]";
import ExercisePickerScreen from "~/app/workout-sessions/[workoutSessionId]/exercise-picker";
import WorkoutSessionSummaryScreen from "~/app/workout-sessions/[workoutSessionId]/summary";
import { Toaster } from "~/components/ui/toast";
import {
  EXERCISE_TAB_DONE,
  EXERCISE_TAB_PROGRESS,
} from "~/components/workout-sessions/exercise-tabs";
import { PlanUpdateSheetHost } from "~/components/workout-sessions/plan-update-sheet";
import { storage } from "~/lib/mmkv";
import { setDeviceLanguages } from "~/test-utils/device-locales";
import { sentAnalytics } from "~/test-utils/fake-analytics";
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

// The countdown animates through Reanimated: only whether it shows, and the
// set it names, matter.
jest.mock("~/components/workout-sessions/rest-timer", () => {
  const { Text: MockText } =
    jest.requireActual<typeof import("react-native")>("react-native");

  return ({ nextSetNumber }: { nextSetNumber: number | null }) => (
    <MockText>
      {nextSetNumber === null
        ? "Resting"
        : `Resting, then set ${nextSetNumber}`}
    </MockText>
  );
});

jest.mock("~/components/ui/button", () =>
  jest.requireActual("~/test-utils/button-stub")
);

jest.mock("~/components/ui/dialog", () =>
  jest.requireActual("~/test-utils/dialog-stub")
);

jest.mock("~/components/ui/dropdown-menu", () =>
  jest.requireActual("~/test-utils/dropdown-menu-stub")
);

const LOG_SET = "PATCH /v1/workout-session-sets/{id}";
const READ = "GET /v1/workout-sessions/{id}";
const ADD = "POST /v1/workout-sessions/{id}/exercises";

const ROUTINE = "/plans/plan-1/routines/routine-1";
const SESSION = `${ROUTINE}/sessions/s1` as const;
const SQUAT = `${SESSION}/exercises/s1-e1` as const;
const BENCH = `${SESSION}/exercises/s1-e2` as const;
const DEADLIFT = `${SESSION}/exercises/s1-e3` as const;
const SUMMARY = "/workout-sessions/s1/summary";
const PICKER = "/workout-sessions/s1/exercise-picker";

const SESSION_KEY = ["workout-session", { sessionId: "s1" }];

const SQUAT_TAB = "Squat, sets logged: 1 of 2";
const BENCH_TAB = "Bench Press, sets logged: 0 of 2";
const DEADLIFT_TAB = "Deadlift, sets logged: 2 of 2";

// Each test mounts whole screens and steps through many requests.
jest.setTimeout(60_000);

let queryClient: QueryClient;
let pathname: string;

const HomeStub = () => <Text>Home</Text>;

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
        <Toaster />
      </InAppLanguage>
    </QueryClientProvider>
  );
};

const navigate = async (to: () => void) => {
  await act(async () => {
    to();
    await Promise.resolve();
  });
  await settle(queryClient);
};

/** Opens the app on Home, then pushes each of `pushed` over it. */
const open = async (...pushed: Href[]) => {
  queryClient = createTestQueryClient();
  await renderRouter(
    {
      "(tabs)/_layout": TabsStub,
      "(tabs)/index": HomeStub,
      _layout: Layout,
      "plans/[planId]/routines/[routineId]/index": RoutineScreen,
      "plans/[planId]/routines/[routineId]/sessions/[sessionId]/exercises/[exerciseId]/index":
        WorkoutSessionExerciseScreen,
      "plans/[planId]/routines/[routineId]/sessions/[sessionId]/index":
        PlanWorkoutSessionRoute,
      "workout-sessions/[workoutSessionId]": WorkoutSessionRoute,
      "workout-sessions/[workoutSessionId]/exercise-picker":
        ExercisePickerScreen,
      "workout-sessions/[workoutSessionId]/summary":
        WorkoutSessionSummaryScreen,
    },
    "/"
  );
  await settle(queryClient);

  for (const next of pushed) {
    // oxlint-disable-next-line no-await-in-loop -- Each is pushed over the last.
    await navigate(() => router.push(next));
  }
};

const tabNames = () =>
  screen
    .queryAllByRole("tab")
    .map((tab) => tab.props.accessibilityLabel as string);

const tap = async (name: string) => {
  await fireEvent.press(screen.getByRole("tab", { name }));
  await settle(queryClient);
};

const alerts = () =>
  jest.mocked(Alert.alert).mock.calls.map(([title]) => title);

/** Presses `text` in the last alert shown. */
const answerAlert = async (text: string) => {
  const buttons = jest.mocked(Alert.alert).mock.calls.at(-1)?.[2];

  await act(async () => {
    buttons?.find((button) => button.text === text)?.onPress?.();
    await Promise.resolve();
  });
  await settle(queryClient);
};

const readSessionAgain = async () => {
  await act(async () => {
    await queryClient.invalidateQueries({ queryKey: SESSION_KEY });
  });
  await settle(queryClient);
};

const setOf = (setId: string) => backend.sets.find(({ id }) => id === setId);

beforeEach(() => {
  jest.spyOn(Alert, "alert").mockReturnValue(undefined);
  backend.reset();
  storage.clearAll();
  backend.seedProfile(FAKE_USER_ID);
  serveExercises([
    fakeExercise("squat", {
      muscle_groups: ["quadriceps"],
      name: "Squat",
      translations: { uk: { name: "Присідання" } },
    }),
    fakeExercise("bench-press", {
      muscle_groups: ["chest"],
      name: "Bench Press",
      translations: { uk: { name: "Жим лежачи" } },
    }),
    fakeExercise("deadlift", {
      muscle_groups: ["hamstrings"],
      name: "Deadlift",
      translations: { uk: { name: "Станова тяга" } },
    }),
    fakeExercise("lunge", {
      muscle_groups: ["glutes"],
      name: "Lunge",
      translations: { uk: { name: "Випад" } },
    }),
  ]);
  backend.seedPlan({
    id: "plan-1",
    name: "Full body",
    routines: [
      {
        exercises: [
          { sets: 2, slug: "squat" },
          { sets: 2, slug: "bench-press" },
          { sets: 2, slug: "deadlift" },
        ],
        id: "routine-1",
        name: "Day A",
      },
    ],
  });
});

afterEach(() => {
  jest.restoreAllMocks();
});

const seedSession = (finished = false) =>
  backend.seed({
    exercises: [
      { name: "Squat", sets: [8, null] },
      { name: "Bench Press", sets: [null, null] },
      { name: "Deadlift", sets: [5, 5] },
    ],
    finished,
    id: "s1",
    routineId: "routine-1",
  });

describe("the Exercise tabs", () => {
  beforeEach(() => {
    seedSession();
  });

  it("shows each Exercise in the session's order with its progress, the one on screen selected", async () => {
    await open(ROUTINE, SESSION, SQUAT);

    expect(tabNames()).toEqual([SQUAT_TAB, BENCH_TAB, DEADLIFT_TAB]);
    expect(
      screen.getByRole("tab", { name: SQUAT_TAB, selected: true })
    ).toBeTruthy();
    expect(
      screen.getByRole("tab", { name: BENCH_TAB, selected: false })
    ).toBeTruthy();
    // Nothing logged, nothing drawn; a bar from the first logged set.
    expect(
      within(screen.getByRole("tab", { name: BENCH_TAB })).queryByTestId(
        EXERCISE_TAB_PROGRESS
      )
    ).toBeNull();
    expect(
      within(screen.getByRole("tab", { name: SQUAT_TAB })).getByTestId(
        EXERCISE_TAB_PROGRESS
      )
    ).toBeTruthy();
    expect(
      within(screen.getByRole("tab", { name: DEADLIFT_TAB })).getByTestId(
        EXERCISE_TAB_PROGRESS
      )
    ).toBeTruthy();
    // Faded only once every set is logged.
    expect(
      within(screen.getByRole("tab", { name: SQUAT_TAB })).queryByTestId(
        EXERCISE_TAB_DONE
      )
    ).toBeNull();
    expect(
      within(screen.getByRole("tab", { name: DEADLIFT_TAB })).getByTestId(
        EXERCISE_TAB_DONE
      )
    ).toBeTruthy();
  });

  it("counts a set logged with 0 reps, and gives the same Exercise twice two tabs", async () => {
    backend.reset();
    backend.seedProfile(FAKE_USER_ID);
    backend.seed({
      exercises: [
        { name: "Squat", sets: [0, null] },
        { name: "Squat", sets: [null] },
      ],
      id: "s1",
      routineId: "routine-1",
    });
    await open(SQUAT);

    expect(tabNames()).toEqual([
      "Squat, sets logged: 1 of 2",
      "Squat, sets logged: 0 of 1",
    ]);
  });

  it("counts a logged set and an added one, taking a done Exercise back to partial", async () => {
    await open(ROUTINE, SESSION, DEADLIFT);

    await fireEvent.press(screen.getByRole("button", { name: "Add Set" }));
    await settle(queryClient);

    expect(tabNames()).toContain("Deadlift, sets logged: 2 of 3");
    expect(screen.queryByTestId(EXERCISE_TAB_DONE)).toBeNull();

    await fireEvent.press(screen.getByTestId("log-set-button-3"));
    await settle(queryClient);

    expect(tabNames()).toContain("Deadlift, sets logged: 3 of 3");
    expect(
      within(
        screen.getByRole("tab", { name: "Deadlift, sets logged: 3 of 3" })
      ).getByTestId(EXERCISE_TAB_DONE)
    ).toBeTruthy();
  });

  it("switches in place, so one back goes to the Workout Session", async () => {
    await open(ROUTINE, SESSION, SQUAT);

    await tap(BENCH_TAB);

    expect(pathname).toBe(BENCH);
    expect(screen.getByRole("header", { name: "Bench Press" })).toBeTruthy();
    expect(
      screen.getByRole("tab", { name: BENCH_TAB, selected: true })
    ).toBeTruthy();

    await tap(DEADLIFT_TAB);

    expect(pathname).toBe(DEADLIFT);

    await navigate(() => router.back());

    expect(pathname).toBe(SESSION);
    expect(alerts()).toEqual([]);
  });

  it("logs on the Exercise switched to", async () => {
    await open(ROUTINE, SESSION, SQUAT);
    await tap(BENCH_TAB);

    await fireEvent.press(screen.getByTestId("log-set-button-1"));
    await settle(queryClient);

    expect(setOf("s1-e2-s1")?.reps_completed).not.toBeNull();
    expect(setOf("s1-e1-s2")?.reps_completed).toBeNull();
    expect(tabNames()).toContain("Bench Press, sets logged: 1 of 2");
  });

  it("stays on an Exercise after its last set", async () => {
    await open(ROUTINE, SESSION, SQUAT);

    await fireEvent.press(screen.getByTestId("log-set-button-2"));
    await settle(queryClient);

    expect(pathname).toBe(SQUAT);
    expect(tabNames()).toContain("Squat, sets logged: 2 of 2");
  });

  it("keeps a running rest counting across a switch, naming the next set on screen", async () => {
    Object.assign(setOf("s1-e2-s1") ?? {}, { rest_recommended: 60 });
    await open(ROUTINE, SESSION, BENCH);

    await fireEvent.press(screen.getByTestId("log-set-button-1"));
    await settle(queryClient);

    expect(screen.getByText("Resting, then set 2")).toBeTruthy();

    // It names the next set of the Exercise on screen: none on a done one.
    await tap(DEADLIFT_TAB);

    expect(pathname).toBe(DEADLIFT);
    expect(screen.getByText("Resting")).toBeTruthy();

    await tap(SQUAT_TAB);

    expect(pathname).toBe(SQUAT);
    expect(screen.getByText("Resting, then set 2")).toBeTruthy();
  });

  it("says in a toast that a set didn't save after the User switched away", async () => {
    await open(ROUTINE, SESSION, SQUAT);
    const sent = fakePublicApi.count(LOG_SET);
    const resume = fakePublicApi.pause(LOG_SET);
    await fireEvent.press(screen.getByTestId("log-set-button-2"));
    await until(() => fakePublicApi.count(LOG_SET) > sent);

    await fireEvent.press(screen.getByRole("tab", { name: BENCH_TAB }));
    await until(() => pathname === BENCH);
    fakePublicApi.failNext(LOG_SET, "network");
    resume();
    await settle(queryClient);

    expect(
      screen.getAllByText("Couldn't save your Squat set. Try again.")
    ).toHaveLength(1);
  });

  it("moves on to the Summary without asking when the session finishes elsewhere after a switch", async () => {
    await open(ROUTINE, SESSION, SQUAT);
    await tap(BENCH_TAB);
    await fireEvent.press(screen.getByTestId("exercise-note-add"));
    await fireEvent.changeText(
      screen.getByTestId("exercise-note-field"),
      "Grip wider."
    );

    Object.assign(backend.sessions[0], {
      finished_at: "2026-10-08T11:00:00.000Z",
    });
    await readSessionAgain();
    await until(() => pathname === SUMMARY);

    expect(pathname).toBe(SUMMARY);
    expect(alerts()).toEqual([]);
  });
});

describe("switching with an unsaved note", () => {
  beforeEach(() => {
    seedSession();
  });

  it("asks about the Exercise note: keeping it stays, discarding it switches", async () => {
    await open(ROUTINE, SESSION, SQUAT);
    await fireEvent.press(screen.getByTestId("exercise-note-add"));
    await fireEvent.changeText(
      screen.getByTestId("exercise-note-field"),
      "Seat on hole 4."
    );

    await tap(BENCH_TAB);

    expect(alerts()).toEqual(["Discard your note?"]);
    expect(pathname).toBe(SQUAT);

    await answerAlert("Keep Editing");

    expect(pathname).toBe(SQUAT);
    expect(screen.getByTestId("exercise-note-field").props.value).toBe(
      "Seat on hole 4."
    );

    await tap(BENCH_TAB);
    await answerAlert("Discard");

    expect(pathname).toBe(BENCH);
    expect(screen.queryByTestId("exercise-note-field")).toBeNull();
    expect(backend.exerciseNotes).toEqual([]);
  });

  it("asks about a set's note", async () => {
    await open(ROUTINE, SESSION, SQUAT);
    await fireEvent.press(screen.getByTestId("set-menu-1"));
    await fireEvent.press(screen.getByRole("menuitem", { name: "Add Note" }));
    await fireEvent.changeText(
      screen.getByTestId("set-note-1-field"),
      "Felt easy."
    );

    await tap(BENCH_TAB);

    expect(alerts()).toEqual(["Discard your note?"]);
    expect(pathname).toBe(SQUAT);

    await answerAlert("Discard");

    expect(pathname).toBe(BENCH);
    expect(setOf("s1-e1-s1")?.note).toBeNull();
  });

  it("switches without asking once the note is unchanged", async () => {
    await open(ROUTINE, SESSION, SQUAT);
    await fireEvent.press(screen.getByTestId("exercise-note-add"));

    await tap(BENCH_TAB);

    expect(alerts()).toEqual([]);
    expect(pathname).toBe(BENCH);
  });
});

describe("a finished Workout Session", () => {
  it("has read-only tabs over every Exercise, the skipped one included", async () => {
    seedSession(true);
    await open(SQUAT);

    expect(tabNames()).toEqual([SQUAT_TAB, BENCH_TAB, DEADLIFT_TAB]);
    expect(screen.queryByTestId("log-set-button-2")).toBeNull();

    await tap(BENCH_TAB);

    expect(pathname).toBe(BENCH);
    expect(screen.queryByTestId("log-set-button-1")).toBeNull();
  });
});

describe("a Workout Session with one Exercise", () => {
  const seedOne = (finished: boolean) =>
    backend.seed({
      exercises: [{ name: "Squat", sets: [8, null] }],
      finished,
      id: "s1",
      routineId: "routine-1",
    });

  it('shows its tab and "+" while open', async () => {
    seedOne(false);
    await open(SQUAT);

    expect(tabNames()).toEqual(["Squat, sets logged: 1 of 2"]);
    expect(screen.getByRole("button", { name: "Add Exercise" })).toBeTruthy();
  });

  it("has no row once finished", async () => {
    seedOne(true);
    await open(SQUAT);

    expect(screen.getByRole("header", { name: "Squat" })).toBeTruthy();
    expect(screen.queryAllByRole("tab")).toEqual([]);
    expect(screen.queryByRole("button", { name: "Add Exercise" })).toBeNull();
  });
});

/** The Workout Session Exercise the session's Lunge is, once added. */
const addedLunge = () =>
  backend.exercises.find(({ exercise_slug }) => exercise_slug === "lunge");

const pickerOpen = () => pathname === PICKER;

/** Presses "+" on the tabs. */
const pressAdd = async (name = "Add Exercise") => {
  await fireEvent.press(screen.getByRole("button", { name }));
  await settle(queryClient);
};

/** Picks `row` in the open picker, which adds it and closes. */
const pick = async (row = "Add Lunge") => {
  const button = await screen.findByRole("button", { name: row });
  await act(async () => {
    await fireEvent.press(button);
  });
  await settle(queryClient);
};

const addedEvents = () =>
  sentAnalytics.events().filter(({ name }) => name === "Exercise Added");

describe('"+" on the tabs', () => {
  beforeEach(() => {
    seedSession();
  });

  it("ends the row while open, read as a button", async () => {
    await open(ROUTINE, SESSION, SQUAT);

    expect(tabNames()).toEqual([SQUAT_TAB, BENCH_TAB, DEADLIFT_TAB]);
    expect(screen.getByRole("button", { name: "Add Exercise" })).toBeTruthy();
  });

  it("is gone from a finished Workout Session", async () => {
    backend.reset();
    backend.seedProfile(FAKE_USER_ID);
    seedSession(true);
    await open(SQUAT);

    expect(tabNames()).toEqual([SQUAT_TAB, BENCH_TAB, DEADLIFT_TAB]);
    expect(screen.queryByRole("button", { name: "Add Exercise" })).toBeNull();
  });

  it("lands on the Exercise picked, with one blank set and its tab last; one back goes to the Workout Session", async () => {
    await open(ROUTINE, SESSION, SQUAT);

    await pressAdd();

    expect(pickerOpen()).toBe(true);
    expect(screen.getByRole("header", { name: "Add Exercise" })).toBeTruthy();

    await pick();

    const lunge = addedLunge();

    expect(lunge).toBeTruthy();
    expect(pathname).toBe(`${SESSION}/exercises/${lunge?.id}`);
    expect(screen.getByRole("header", { name: "Lunge" })).toBeTruthy();
    expect(tabNames()).toEqual([
      SQUAT_TAB,
      BENCH_TAB,
      DEADLIFT_TAB,
      "Lunge, sets logged: 0 of 1",
    ]);
    expect(
      screen.getByRole("tab", {
        name: "Lunge, sets logged: 0 of 1",
        selected: true,
      })
    ).toBeTruthy();
    expect(screen.getByTestId("log-set-button-1")).toBeTruthy();
    expect(addedEvents()).toHaveLength(1);

    await navigate(() => router.back());

    expect(pathname).toBe(SESSION);
  });

  it("logs the blank set on the Exercise added", async () => {
    await open(ROUTINE, SESSION, SQUAT);
    await pressAdd();
    await pick();

    await fireEvent.changeText(screen.getByTestId("set-reps-input-1"), "10");
    await fireEvent.press(screen.getByTestId("log-set-button-1"));
    await settle(queryClient);

    expect(
      backend.sets.filter(
        ({ workout_session_exercise_id }) =>
          workout_session_exercise_id === addedLunge()?.id
      )
    ).toEqual([expect.objectContaining({ reps_completed: 10 })]);
    expect(tabNames()).toContain("Lunge, sets logged: 1 of 1");
  });

  it("shows loading, never the load error, while the read after the add is held", async () => {
    await open(ROUTINE, SESSION, SQUAT);
    await pressAdd();
    const resume = fakePublicApi.pause(READ);
    const added = fakePublicApi.count(ADD);
    const lunge = await screen.findByRole("button", { name: "Add Lunge" });
    await act(async () => {
      await fireEvent.press(lunge);
    });
    await until(() => fakePublicApi.count(ADD) > added);
    await until(() => pathname.endsWith(addedLunge()?.id ?? "none"));

    expect(screen.queryByText("Couldn't Load Exercise")).toBeNull();
    expect(screen.queryByRole("header", { name: "Lunge" })).toBeNull();
    expect(screen.getByTestId("workout-session-exercise-loading")).toBeTruthy();

    resume();
    await settle(queryClient);

    expect(screen.queryByText("Couldn't Load Exercise")).toBeNull();
    expect(screen.getByRole("header", { name: "Lunge" })).toBeTruthy();
  });

  it("shows the load error with Try Again when the read after the add fails", async () => {
    await open(ROUTINE, SESSION, SQUAT);
    await pressAdd();
    fakePublicApi.failNext(READ, { status: 500 });
    await pick();

    expect(screen.getByText("Couldn't Load Exercise")).toBeTruthy();

    await fireEvent.press(screen.getByRole("button", { name: "Try Again" }));
    await settle(queryClient);

    expect(screen.getByRole("header", { name: "Lunge" })).toBeTruthy();
  });

  it("leaves the same Exercise on screen when the picker closes without a pick", async () => {
    await open(ROUTINE, SESSION, SQUAT);
    await pressAdd();

    await fireEvent.press(screen.getByRole("button", { name: "Close" }));
    await settle(queryClient);

    expect(pathname).toBe(SQUAT);
    expect(screen.getByRole("header", { name: "Squat" })).toBeTruthy();
    expect(addedLunge()).toBeUndefined();
  });

  it("stays on the same Exercise when the picker is closed while the add is on its way", async () => {
    await open(ROUTINE, SESSION, SQUAT);
    await pressAdd();
    const resume = fakePublicApi.pause(ADD);
    const added = fakePublicApi.count(ADD);
    const lunge = await screen.findByRole("button", { name: "Add Lunge" });
    await act(async () => {
      await fireEvent.press(lunge);
    });
    await until(() => fakePublicApi.count(ADD) > added);

    // The add is still held, so nothing settles: wait for the pop alone.
    await fireEvent.press(screen.getByRole("button", { name: "Close" }));
    await until(() => pathname === SQUAT);

    resume();
    await settle(queryClient);

    // Added all the same, its tab last, but the User stays where they are.
    expect(pathname).toBe(SQUAT);
    expect(screen.getByRole("header", { name: "Squat" })).toBeTruthy();
    expect(tabNames().at(-1)).toBe("Lunge, sets logged: 0 of 1");
  });

  it("keeps the picker open after a failed add, then leaves the same Exercise on screen", async () => {
    await open(ROUTINE, SESSION, SQUAT);
    await pressAdd();
    fakePublicApi.failNext(ADD, { status: 500 });

    await pick();

    expect(alerts()).toEqual(["Couldn't add exercise"]);
    expect(pickerOpen()).toBe(true);
    expect(addedEvents()).toEqual([]);

    await fireEvent.press(screen.getByRole("button", { name: "Close" }));
    await settle(queryClient);

    expect(pathname).toBe(SQUAT);
    expect(tabNames()).toEqual([SQUAT_TAB, BENCH_TAB, DEADLIFT_TAB]);
  });

  it("asks about an unsaved note first: keeping it opens nothing, discarding it opens the picker", async () => {
    await open(ROUTINE, SESSION, SQUAT);
    await fireEvent.press(screen.getByTestId("exercise-note-add"));
    await fireEvent.changeText(
      screen.getByTestId("exercise-note-field"),
      "Seat on hole 4."
    );

    await pressAdd();

    expect(alerts()).toEqual(["Discard your note?"]);
    expect(pickerOpen()).toBe(false);

    await answerAlert("Keep Editing");

    expect(pickerOpen()).toBe(false);
    expect(screen.getByTestId("exercise-note-field").props.value).toBe(
      "Seat on hole 4."
    );

    await pressAdd();
    await answerAlert("Discard");

    expect(pickerOpen()).toBe(true);

    // The note went: closing the picker finds it gone, never saved.
    await fireEvent.press(screen.getByRole("button", { name: "Close" }));
    await settle(queryClient);

    expect(pathname).toBe(SQUAT);
    expect(screen.queryByTestId("exercise-note-field")).toBeNull();
    expect(backend.exerciseNotes).toEqual([]);
  });

  it("asks about a set's unsaved note first, and drops it on Discard", async () => {
    await open(ROUTINE, SESSION, SQUAT);
    await fireEvent.press(screen.getByTestId("set-menu-1"));
    await fireEvent.press(screen.getByRole("menuitem", { name: "Add Note" }));
    await fireEvent.changeText(
      screen.getByTestId("set-note-1-field"),
      "Felt easy."
    );

    await pressAdd();

    expect(alerts()).toEqual(["Discard your note?"]);

    await answerAlert("Discard");
    await fireEvent.press(screen.getByRole("button", { name: "Close" }));
    await settle(queryClient);

    expect(screen.queryByTestId("set-note-1-field")).toBeNull();
    expect(setOf("s1-e1-s1")?.note).toBeNull();
  });

  it("keeps a running rest counting after adding", async () => {
    Object.assign(setOf("s1-e2-s1") ?? {}, { rest_recommended: 60 });
    await open(ROUTINE, SESSION, BENCH);
    await fireEvent.press(screen.getByTestId("log-set-button-1"));
    await settle(queryClient);

    expect(screen.getByText("Resting, then set 2")).toBeTruthy();

    await pressAdd();
    await pick();

    expect(screen.getByRole("header", { name: "Lunge" })).toBeTruthy();
    // It names the next set of the Exercise on screen: Lunge's first.
    expect(screen.getByText("Resting, then set 1")).toBeTruthy();
  });

  it("closes the picker and the screen when the session finishes elsewhere", async () => {
    await open(ROUTINE, SESSION, SQUAT);
    await pressAdd();

    Object.assign(backend.sessions[0], {
      finished_at: "2026-10-08T11:00:00.000Z",
    });
    await readSessionAgain();
    await until(() => pathname === SUMMARY);

    expect(pathname).toBe(SUMMARY);
    expect(alerts()).toEqual([]);
  });
});

describe("a tap on the row (FIT-1393)", () => {
  /** The row on a 402 pt wide iPhone: its tabs, padding and height. */
  const ROW_WIDTH = 402;
  const ROW_HEIGHT = 84;
  const TAB_WIDTH = 68;
  const ROW_PADDING = 10;
  const TAB_TOP = 8;

  /** Where a touch on the row starts, and how far a drag goes. */
  const TOUCH = { pageX: 120, pageY: 150 };
  const DRAG_DISTANCE = 40;

  /** Longer than the row takes no drag for after it starts sliding. */
  const SLIDE_OVER_MS = 700;

  const row = () => screen.getByTestId("exercise-tabs");

  /**
   * Lays the row out as on a 402 pt wide iPhone: Jest lays nothing out, and
   * the row only slides once it knows its width and its tabs' frames.
   */
  const layOutRow = async () => {
    await act(async () => {
      await fireEvent(row(), "layout", {
        nativeEvent: {
          layout: { height: ROW_HEIGHT, width: ROW_WIDTH, x: 0, y: 0 },
        },
      });

      for (const [index, tab] of screen.queryAllByRole("tab").entries()) {
        // oxlint-disable-next-line no-await-in-loop -- One tab at a time.
        await fireEvent(tab, "layout", {
          nativeEvent: {
            layout: {
              height: TAB_WIDTH,
              width: TAB_WIDTH,
              x: ROW_PADDING + index * TAB_WIDTH,
              y: TAB_TOP,
            },
          },
        });
      }

      await Promise.resolve();
    });
  };

  const waitOutSlide = async () => {
    await act(async () => {
      await new Promise((resolve) => {
        setTimeout(resolve, SLIDE_OVER_MS);
      });
    });
  };

  beforeEach(() => {
    seedSession();
  });

  it("reaches a tab with the keyboard up, closing the keyboard as it switches", async () => {
    const dismiss = jest.spyOn(Keyboard, "dismiss");
    await open(ROUTINE, SESSION, SQUAT);

    // The first tap goes to the tab, not only to closing the keyboard.
    expect(row().props.keyboardShouldPersistTaps).toBe("handled");

    await tap(BENCH_TAB);

    expect(pathname).toBe(BENCH);
    expect(dismiss).toHaveBeenCalledTimes(1);
  });

  it('reaches "+" with the keyboard up, closing the keyboard as the picker opens', async () => {
    const dismiss = jest.spyOn(Keyboard, "dismiss");
    await open(ROUTINE, SESSION, SQUAT);

    await pressAdd();

    expect(pickerOpen()).toBe(true);
    expect(dismiss).toHaveBeenCalledTimes(1);
  });

  it("asks about an unsaved note with the keyboard left up for Keep Editing, closing it on Discard", async () => {
    await open(ROUTINE, SESSION, SQUAT);
    await fireEvent.press(screen.getByTestId("exercise-note-add"));
    await fireEvent.changeText(
      screen.getByTestId("exercise-note-field"),
      "Seat on hole 4."
    );
    const dismiss = jest.spyOn(Keyboard, "dismiss");

    await tap(BENCH_TAB);

    expect(alerts()).toEqual(["Discard your note?"]);

    await answerAlert("Keep Editing");

    expect(dismiss).not.toHaveBeenCalled();
    expect(screen.getByTestId("exercise-note-field").props.value).toBe(
      "Seat on hole 4."
    );

    await tap(BENCH_TAB);
    await answerAlert("Discard");

    expect(pathname).toBe(BENCH);
    expect(dismiss).toHaveBeenCalledTimes(1);
  });

  it("takes no drag while it slides to the tab on screen, so a quick second tap isn't taken for one", async () => {
    await open(ROUTINE, SESSION, SQUAT);
    await layOutRow();
    await waitOutSlide();

    expect(row().props.scrollEnabled).toBe(true);

    await tap(BENCH_TAB);

    expect(row().props.scrollEnabled).toBe(false);

    await tap(DEADLIFT_TAB);

    expect(pathname).toBe(DEADLIFT);
    expect(row().props.scrollEnabled).toBe(false);

    await waitOutSlide();

    // Dragged by hand again once it has settled.
    expect(row().props.scrollEnabled).toBe(true);

    // Sliding back to a tab it settled on before is a slide too.
    await tap(BENCH_TAB);
    await tap(DEADLIFT_TAB);

    expect(row().props.scrollEnabled).toBe(false);
  });

  it("stays draggable when Keep Editing turns a switch down", async () => {
    await open(ROUTINE, SESSION, SQUAT);
    await layOutRow();
    await waitOutSlide();
    await fireEvent.press(screen.getByTestId("exercise-note-add"));
    await fireEvent.changeText(
      screen.getByTestId("exercise-note-field"),
      "Seat on hole 4."
    );

    await tap(BENCH_TAB);
    await answerAlert("Keep Editing");

    expect(pathname).toBe(SQUAT);
    expect(row().props.scrollEnabled).toBe(true);
  });

  /**
   * A touch React Native's ScrollView takes for itself (one landing just as
   * a slide ends): it starts on `target`, the row becomes the responder, and
   * the touch ends `moved` points away.
   */
  const touchTakenByRow = async (
    target: ReturnType<typeof screen.getByRole>,
    { drag = false, moved = 0 } = {}
  ) => {
    await act(async () => {
      await fireEvent(row(), "touchStartCapture", { nativeEvent: TOUCH });
      await fireEvent(target, "touchStart", { nativeEvent: TOUCH });
      await fireEvent(row(), "responderGrant", {
        nativeEvent: { ...TOUCH, touches: [] },
      });

      if (drag) {
        await fireEvent(row(), "scrollBeginDrag", {
          nativeEvent: { contentOffset: { x: 0, y: 0 } },
        });
      }

      await fireEvent(row(), "responderRelease", {
        nativeEvent: { ...TOUCH, pageX: TOUCH.pageX + moved, touches: [] },
      });
      await Promise.resolve();
    });
    await settle(queryClient);
  };

  it("gives a tap the row took for itself to the tab it landed on", async () => {
    await open(ROUTINE, SESSION, SQUAT);

    await touchTakenByRow(screen.getByRole("tab", { name: BENCH_TAB }));

    expect(pathname).toBe(BENCH);
    expect(
      screen.getByRole("tab", { name: BENCH_TAB, selected: true })
    ).toBeTruthy();
  });

  it('gives a tap the row took for itself to "+"', async () => {
    await open(ROUTINE, SESSION, SQUAT);

    await touchTakenByRow(screen.getByRole("button", { name: "Add Exercise" }));

    expect(pickerOpen()).toBe(true);
  });

  it("never switches for a drag of the row, or a touch that moved", async () => {
    await open(ROUTINE, SESSION, SQUAT);
    const bench = screen.getByRole("tab", { name: BENCH_TAB });

    await touchTakenByRow(bench, { drag: true });
    await touchTakenByRow(bench, { moved: DRAG_DISTANCE });

    expect(pathname).toBe(SQUAT);
  });

  it("only stops the row for a tap the row took after the User scrolled it by hand", async () => {
    await open(ROUTINE, SESSION, SQUAT);
    // A fling by hand, still moving when the tap lands.
    await act(async () => {
      await fireEvent(row(), "scrollBeginDrag", {
        nativeEvent: { contentOffset: { x: 0, y: 0 } },
      });
    });

    await touchTakenByRow(screen.getByRole("tab", { name: BENCH_TAB }));

    expect(pathname).toBe(SQUAT);
  });

  it("never switches for a short drag the tab itself saw, as while the row slides and takes no drag", async () => {
    await open(ROUTINE, SESSION, SQUAT);
    const bench = screen.getByRole("tab", { name: BENCH_TAB });

    await act(async () => {
      await fireEvent(bench, "touchStart", { nativeEvent: TOUCH });
      await fireEvent.press(bench, {
        nativeEvent: { ...TOUCH, pageX: TOUCH.pageX + DRAG_DISTANCE },
      });
    });
    await settle(queryClient);

    expect(pathname).toBe(SQUAT);

    // A still one switches.
    await act(async () => {
      await fireEvent(bench, "touchStart", { nativeEvent: TOUCH });
      await fireEvent.press(bench, { nativeEvent: TOUCH });
    });
    await settle(queryClient);

    expect(pathname).toBe(BENCH);
  });

  it("stays put for a tap the row took on the tab already on screen", async () => {
    await open(ROUTINE, SESSION, SQUAT);

    await touchTakenByRow(screen.getByRole("tab", { name: SQUAT_TAB }));

    expect(pathname).toBe(SQUAT);
    expect(alerts()).toEqual([]);
  });
});

describe("in Ukrainian", () => {
  it("reads each tab in the App language", async () => {
    setDeviceLanguages(["uk-UA"]);
    seedSession();
    await open(ROUTINE, SESSION, SQUAT);

    expect(tabNames()).toEqual([
      "Присідання, записано підходів: 1 з 2",
      "Жим лежачи, записано підходів: 0 з 2",
      "Станова тяга, записано підходів: 2 з 2",
    ]);
  });

  it("asks about an unsaved note in the App language before switching", async () => {
    setDeviceLanguages(["uk-UA"]);
    seedSession();
    await open(ROUTINE, SESSION, SQUAT);
    await fireEvent.press(screen.getByTestId("exercise-note-add"));
    await fireEvent.changeText(
      screen.getByTestId("exercise-note-field"),
      "Сидіння на 4."
    );

    await tap("Жим лежачи, записано підходів: 0 з 2");

    expect(alerts()).toEqual(["Скасувати нотатку?"]);

    await answerAlert("Скасувати зміни");

    expect(pathname).toBe(BENCH);
    expect(
      screen.getByRole("tab", {
        name: "Жим лежачи, записано підходів: 0 з 2",
        selected: true,
      })
    ).toBeTruthy();
  });

  it('adds from "+" in the App language', async () => {
    setDeviceLanguages(["uk-UA"]);
    seedSession();
    await open(ROUTINE, SESSION, SQUAT);

    await pressAdd("Додати вправу");
    await pick("Додати вправу «Випад»");

    expect(screen.getByRole("header", { name: "Випад" })).toBeTruthy();
    expect(tabNames()).toContain("Випад, записано підходів: 0 з 1");
  });
});
