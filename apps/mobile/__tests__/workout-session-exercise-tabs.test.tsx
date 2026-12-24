/**
 * The Exercise tabs on the Workout Session Exercise screen (FIT-1293): one
 * tab per Workout Session Exercise in its order, each read with how many of
 * its sets are logged (added sets counted), the one on screen selected.
 * Tapping one switches to it in place, so back goes to the Workout Session
 * however often the User switched; an unsaved note asks first, a rest keeps
 * counting, a save failing after the switch says so in a toast, and a
 * Workout Session finished elsewhere still moves on without asking. A
 * Workout Session with one Exercise has no tabs, open or finished.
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
import { Alert, Text } from "react-native";

import RoutineScreen from "~/app/plans/[planId]/routines/[routineId]/index";
import WorkoutSessionExerciseScreen from "~/app/plans/[planId]/routines/[routineId]/sessions/[sessionId]/exercises/[exerciseId]/index";
import PlanWorkoutSessionRoute from "~/app/plans/[planId]/routines/[routineId]/sessions/[sessionId]/index";
import WorkoutSessionRoute from "~/app/workout-sessions/[workoutSessionId]";
import WorkoutSessionSummaryScreen from "~/app/workout-sessions/[workoutSessionId]/summary";
import { Toaster } from "~/components/ui/toast";
import {
  EXERCISE_TAB_DONE,
  EXERCISE_TAB_PROGRESS,
} from "~/components/workout-sessions/exercise-tabs";
import { PlanUpdateSheetHost } from "~/components/workout-sessions/plan-update-sheet";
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

const ROUTINE = "/plans/plan-1/routines/routine-1";
const SESSION = `${ROUTINE}/sessions/s1` as const;
const SQUAT = `${SESSION}/exercises/s1-e1` as const;
const BENCH = `${SESSION}/exercises/s1-e2` as const;
const DEADLIFT = `${SESSION}/exercises/s1-e3` as const;
const SUMMARY = "/workout-sessions/s1/summary";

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
  it.each([
    ["open", false],
    ["finished", true],
  ])("has no tabs while %s", async (_, finished) => {
    backend.seed({
      exercises: [{ name: "Squat", sets: [8, null] }],
      finished,
      id: "s1",
      routineId: "routine-1",
    });
    await open(SQUAT);

    expect(screen.getByRole("header", { name: "Squat" })).toBeTruthy();
    expect(screen.queryAllByRole("tab")).toEqual([]);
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
});
