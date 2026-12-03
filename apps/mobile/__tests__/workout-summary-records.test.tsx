/**
 * The Workout Summary's records (FIT-971): "New Records" in the celebration
 * and "Records" in the History entry, a row per Personal record the session
 * earned in its Exercise order, each with its Exercise's name and its result
 * in the session's own unit, read by VoiceOver with the unit spelled out. The
 * records and the Exercise rows' PR badges come from the session's own read,
 * never History's. Mounts the real screens on the real expo-router over the
 * fake Public API, in English and Ukrainian; the SwiftUI-backed primitives
 * are swapped for plain stand-ins.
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

import RoutineScreen from "~/app/plans/[planId]/routines/[routineId]/index";
import WorkoutSessionExerciseScreen from "~/app/plans/[planId]/routines/[routineId]/sessions/[sessionId]/exercises/[exerciseId]/index";
import PlanWorkoutSessionRoute from "~/app/plans/[planId]/routines/[routineId]/sessions/[sessionId]/index";
import WorkoutSessionRoute from "~/app/workout-sessions/[workoutSessionId]";
import WorkoutSessionSummaryScreen from "~/app/workout-sessions/[workoutSessionId]/summary";
import WorkoutSessionHistoryRow from "~/components/views/workout-session-history-row";
import { PlanUpdateSheetHost } from "~/components/workout-sessions/plan-update-sheet";
import {
  SUMMARY_RECORD_ROW,
  SUMMARY_RECORDS,
} from "~/components/workout-sessions/summary-records";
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

// A symbol shows as a view naming it: a row's trophy.
jest.mock("~/components/symbol-image", () => {
  const { View: SymbolView } =
    jest.requireActual<typeof import("react-native")>("react-native");

  return {
    SymbolImage: ({ name }: { name: string }) => (
      <SymbolView testID={`symbol:${name}`} />
    ),
  };
});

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
const CELEBRATION = `${SUMMARY}?celebrate=true`;
const HISTORY = "/history";

const FINISH_BUTTON = "finish-workout-button";
const TROPHY = "symbol:trophy.fill";

/** History's read: the list route with `status=finished`. */
const HISTORY_READ = { status: "finished" };

// Each test mounts whole screens and steps through many requests.
jest.setTimeout(60_000);

let queryClient: QueryClient;
let pathname: string;

const HomeStub = () => <Text>Workout tab</Text>;

const TabsStub = () => <Slot />;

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

/** Sets a seeded set's weight, in the Profile's unit. */
const weigh = (id: string, weight: number | null) => {
  const set = backend.sets.find((candidate) => candidate.id === id);

  if (!set) {
    throw new Error(`No seeded set ${id}`);
  }

  set.weight_completed = weight;
};

/** The records' rows, top to bottom. */
const recordRows = () => screen.queryAllByTestId(SUMMARY_RECORD_ROW);

/** What a language shows and reads, for the same seeded session. */
interface Expected {
  bench: { name: string; result: string; spoken: string };
  benchExerciseRow: string;
  newRecords: string;
  pullUp: { name: string; result: string; spoken: string };
  records: string;
  squat: { name: string; result: string; spoken: string };
  squatFinished: { result: string; spoken: string };
  squatPounds: { result: string; spoken: string };
}

const LANGUAGES: [string, string[], Expected][] = [
  [
    "English",
    ["en-US"],
    {
      bench: {
        name: "Bench Press",
        result: "52.5 kg × 5",
        spoken: "Bench Press, 52.5 kilograms × 5 reps",
      },
      benchExerciseRow:
        "Bench Press, 2 sets. Personal record: Bench Press, 52.5 kilograms × 5 reps",
      newRecords: "New Records",
      pullUp: {
        name: "Pull-up",
        result: "Bodyweight × 12",
        spoken: "Pull-up, bodyweight × 12 reps",
      },
      records: "Records",
      squat: {
        name: "Squat",
        result: "100 kg × 5",
        spoken: "Squat, 100 kilograms × 5 reps",
      },
      squatFinished: {
        result: "100 kg × 8",
        spoken: "Squat, 100 kilograms × 8 reps",
      },
      squatPounds: {
        result: "100 lbs × 5",
        spoken: "Squat, 100 pounds × 5 reps",
      },
    },
  ],
  [
    "Ukrainian",
    ["uk-UA"],
    {
      bench: {
        name: "Жим лежачи",
        result: "52,5 кг × 5",
        spoken: "Жим лежачи, 52,5 кілограма × 5 повторень",
      },
      benchExerciseRow:
        "Жим лежачи, 2 підходи. Особистий рекорд: Жим лежачи, 52,5 кілограма × 5 повторень",
      newRecords: "Нові рекорди",
      pullUp: {
        name: "Підтягування",
        result: "Власна вага × 12",
        spoken: "Підтягування, власна вага × 12 повторень",
      },
      records: "Рекорди",
      squat: {
        name: "Присідання",
        result: "100 кг × 5",
        spoken: "Присідання, 100 кілограмів × 5 повторень",
      },
      squatFinished: {
        result: "100 кг × 8",
        spoken: "Присідання, 100 кілограмів × 8 повторень",
      },
      squatPounds: {
        result: "100 фунт × 5",
        spoken: "Присідання, 100 фунтів × 5 повторень",
      },
    },
  ],
];

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Alert, "alert").mockReturnValue(undefined);
  backend.reset();
  storage.clearAll();
  serveExercises([
    fakeExercise("squat", {
      muscle_groups: ["quadriceps"],
      name: "Squat",
      translations: { uk: { name: "Присідання" } },
    }),
    fakeExercise("pull-up", {
      muscle_groups: ["back"],
      name: "Pull-up",
      translations: { uk: { name: "Підтягування" } },
    }),
    fakeExercise("bench-press", {
      muscle_groups: ["chest"],
      name: "Bench Press",
      translations: { uk: { name: "Жим лежачи" } },
    }),
    fakeExercise("row", { muscle_groups: ["back"], name: "Row" }),
  ]);
});

afterEach(() => {
  setDeviceLanguages(["en-US"]);
});

describe.each(LANGUAGES)("in %s", (_language, deviceLanguages, expected) => {
  beforeEach(() => {
    setDeviceLanguages(deviceLanguages);
  });

  describe("a finished session with its records", () => {
    beforeEach(() => {
      backend.seedProfile(FAKE_USER_ID);
      // Squat, Pull Up and Bench Press earned records; Row didn't. The API
      // answers the records by slug (bench-press, pull-up, squat), the
      // session's order is Squat, Pull Up, Bench Press.
      backend.seed({
        exercises: [
          { name: "Squat", sets: [5] },
          { name: "Pull Up", sets: [12] },
          { name: "Bench Press", sets: [5, 5] },
          { name: "Row", sets: [8] },
        ],
        finished: true,
        id: "s1",
        routineId: "routine-1",
      });
      weigh("s1-e1-s1", 100);
      weigh("s1-e3-s1", 50);
      weigh("s1-e3-s2", 52.5);
      weigh("s1-e4-s1", 40);
      backend.personalRecords.push(
        {
          exercise_slug: "bench-press",
          kind: "weight",
          reps: 5,
          weight: 52.5,
          workout_session_id: "s1",
        },
        {
          exercise_slug: "pull-up",
          kind: "reps",
          reps: 12,
          weight: 0,
          workout_session_id: "s1",
        },
        {
          exercise_slug: "squat",
          kind: "weight",
          reps: 5,
          weight: 100,
          workout_session_id: "s1",
        }
      );
    });

    it("lists a weighted and a bodyweight record in the session's Exercise order, under Records", async () => {
      await open(SUMMARY);

      expect(
        screen.getByRole("header", { name: expected.records })
      ).toBeTruthy();
      expect(screen.queryByText(expected.newRecords)).toBeNull();

      const rows = recordRows();
      expect(rows).toHaveLength(3);

      for (const [index, record] of [
        expected.squat,
        expected.pullUp,
        expected.bench,
      ].entries()) {
        const row = rows[index];
        expect(within(row).getByText(record.name)).toBeTruthy();
        expect(within(row).getByText(record.result)).toBeTruthy();
        expect(within(row).getByTestId(TROPHY)).toBeTruthy();
        // One element, read as its Exercise and result, and not a button.
        expect(row.props.accessibilityLabel).toBe(record.spoken);
        expect(row.props.accessible).toBe(true);
        expect(row.props.accessibilityRole).toBeUndefined();
      }

      // Row earned none.
      expect(
        within(screen.getByTestId(SUMMARY_RECORDS)).queryByText("Row")
      ).toBeNull();
    });

    it("heads them New Records in the celebration", async () => {
      await open(CELEBRATION);

      expect(
        screen.getByRole("header", { name: expected.newRecords })
      ).toBeTruthy();
      expect(screen.queryByText(expected.records)).toBeNull();
      expect(recordRows()).toHaveLength(3);
    });

    it("draws the records and the PR badges from the session's own read, History unread", async () => {
      await open(SUMMARY);

      expect(
        fakePublicApi.count("GET /v1/workout-sessions", HISTORY_READ)
      ).toBe(0);
      expect(recordRows()).toHaveLength(3);
      // The Exercise rows' badges come from the same field.
      const bench = screen.getByLabelText(expected.benchExerciseRow);
      expect(within(bench).getByTestId(TROPHY)).toBeTruthy();
    });

    it("opens under Records from a History row", async () => {
      await open("/", HISTORY);
      await go(() => fireEvent.press(screen.getByTestId("history-row-s1")));

      expect(pathname).toBe(SUMMARY);
      expect(
        screen.getByRole("header", { name: expected.records })
      ).toBeTruthy();
      expect(recordRows()).toHaveLength(3);
    });

    it("names a record whose slug the Library doesn't know from its slug", async () => {
      serveExercises([]);
      await open(SUMMARY);

      expect(within(recordRows()[0]).getByText("Squat")).toBeTruthy();
      expect(within(recordRows()[1]).getByText("Pull up")).toBeTruthy();
    });
  });

  it("writes the records' weights in the session's own unit", async () => {
    backend.seedProfile(FAKE_USER_ID, { measurement_system: "us" });
    backend.seed({
      exercises: [{ name: "Squat", sets: [5] }],
      finished: true,
      id: "s1",
      routineId: "routine-1",
    });
    weigh("s1-e1-s1", 100);
    backend.personalRecords.push({
      exercise_slug: "squat",
      kind: "weight",
      reps: 5,
      weight: 100,
      workout_session_id: "s1",
    });
    await open(SUMMARY);

    const [row] = recordRows();
    expect(within(row).getByText(expected.squatPounds.result)).toBeTruthy();
    expect(row.props.accessibilityLabel).toBe(expected.squatPounds.spoken);
  });

  it("shows no records with none earned", async () => {
    backend.seedProfile(FAKE_USER_ID);
    backend.seed({
      exercises: [{ name: "Squat", sets: [5] }],
      finished: true,
      id: "s1",
      routineId: "routine-1",
    });
    weigh("s1-e1-s1", 100);
    await open(CELEBRATION);

    expect(screen.queryByTestId(SUMMARY_RECORDS)).toBeNull();
    expect(screen.queryByText(expected.newRecords)).toBeNull();
    expect(screen.queryByTestId(TROPHY)).toBeNull();
  });

  describe("after the app's own Finish", () => {
    beforeEach(() => {
      backend.seedProfile(FAKE_USER_ID);
      backend.seedPlan({
        id: "plan-1",
        name: "Full body",
        routines: [
          {
            exercises: [{ sets: 1, slug: "squat" }],
            id: "routine-1",
            name: "Day A",
          },
        ],
      });
      backend.seed({
        exercises: [{ name: "Squat", sets: [8] }],
        id: "s1",
        startedAt: "2026-10-07T10:00:00.000Z",
        routineId: "routine-1",
      });
      weigh("s1-e1-s1", 100);
    });

    const finishInApp = async () => {
      await open("/", ROUTINE, SESSION);
      await fireEvent.press(screen.getByTestId(FINISH_BUTTON));
      await settle(queryClient);
      expect(pathname).toBe(SUMMARY);
    };

    it("lists the records the finish awarded under New Records", async () => {
      // An earlier Squat at 80 kg: today's 100 kg beats it.
      backend.seed({
        exercises: [{ name: "Squat", sets: [8] }],
        finished: true,
        id: "s0",
        startedAt: "2026-10-01T10:00:00.000Z",
        routineId: "routine-1",
      });
      weigh("s0-e1-s1", 80);
      // The celebration's This Week reads History; the records never wait
      // on it, so they show though it fails.
      fakePublicApi.failNext(
        "GET /v1/workout-sessions",
        { status: 500 },
        HISTORY_READ
      );
      await finishInApp();

      expect(
        screen.getByRole("header", { name: expected.newRecords })
      ).toBeTruthy();
      const [row] = recordRows();
      expect(within(row).getByText(expected.squatFinished.result)).toBeTruthy();
      expect(row.props.accessibilityLabel).toBe(expected.squatFinished.spoken);
    });

    it("shows none for a first Workout Session ever, its result the baseline", async () => {
      await finishInApp();

      expect(screen.queryByTestId(SUMMARY_RECORDS)).toBeNull();
      expect(screen.queryByText(expected.newRecords)).toBeNull();
      expect(screen.queryByTestId(TROPHY)).toBeNull();
    });
  });
});
