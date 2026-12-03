/**
 * The Workout Summary's Stats card and Exercises card (FIT-970): the four
 * stats and their spoken labels, the Muscle Map read as the Muscle groups the
 * logged Exercises trained, and a row per logged Exercise with its name, set
 * count, PR badge and spoken label, opening its Workout Session Exercise
 * screen when it can. Mounts the real screens on the real expo-router over
 * the fake Public API, in English and Ukrainian, in both of the Summary's
 * modes; the SwiftUI-backed primitives are swapped for plain stand-ins.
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
import { Slot, usePathname } from "expo-router";
import { useEffect } from "react";
import { Text } from "react-native";

import WorkoutSessionExerciseScreen from "~/app/plans/[planId]/routines/[routineId]/sessions/[sessionId]/exercises/[exerciseId]/index";
import WorkoutSessionSummaryScreen from "~/app/workout-sessions/[workoutSessionId]/summary";
import { SUMMARY_MUSCLE_MAP } from "~/components/views/workout-session-summary-view";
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

// The body diagram reads theme colors uniwind has no stylesheet for in Jest:
// each side shows the Muscle groups it lights instead.
jest.mock("~/components/muscle-map", () => {
  const { Text: MapText } =
    jest.requireActual<typeof import("react-native")>("react-native");

  const side =
    (name: string) =>
    ({ groups }: { groups: ReadonlySet<string> }) => (
      <MapText testID={`muscle-map-${name}`}>
        {[...groups].toSorted().join(",")}
      </MapText>
    );

  return { MuscleMapBack: side("back"), MuscleMapFront: side("front") };
});

// A symbol shows as a view naming it: a row's trophy and chevron.
jest.mock("~/components/symbol-image", () => {
  const { View } =
    jest.requireActual<typeof import("react-native")>("react-native");

  return {
    SymbolImage: ({ name }: { name: string }) => (
      <View testID={`symbol:${name}`} />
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

const SUMMARY = "/workout-sessions/s1/summary";
const CELEBRATION = `${SUMMARY}?celebrate=true`;

const SQUAT_SCREEN =
  "/plans/plan-1/routines/workout-1/sessions/s1/exercises/s1-e1";

const TROPHY = "symbol:trophy.fill";
const CHEVRON = "symbol:chevron.right";

// Each test mounts whole screens and steps through many requests.
jest.setTimeout(60_000);

let queryClient: QueryClient;
let pathname: string;

const HomeStub = () => <Text>Workout tab</Text>;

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
      </InAppLanguage>
    </QueryClientProvider>
  );
};

const open = async (path: string) => {
  queryClient = createTestQueryClient();
  await renderRouter(
    {
      "(tabs)/_layout": TabsStub,
      "(tabs)/index": HomeStub,
      _layout: Layout,
      "plans/[planId]/routines/[routineId]/sessions/[sessionId]/exercises/[exerciseId]/index":
        WorkoutSessionExerciseScreen,
      "workout-sessions/[workoutSessionId]/summary":
        WorkoutSessionSummaryScreen,
    },
    path
  );
  await settle(queryClient);
};

/** Sets a seeded set's result, its weight in the Profile's unit. */
const logSet = (id: string, weight: number | null) => {
  const set = backend.sets.find((candidate) => candidate.id === id);

  if (!set) {
    throw new Error(`No seeded set ${id}`);
  }

  set.weight_completed = weight;
};

/** What a language shows and reads, for the same seeded session. */
interface Expected {
  benchRow: string;
  duration: string;
  exercises: string;
  exercisesHeading: string;
  map: string;
  mysteryRow: string;
  personalRecord: string;
  sets: string;
  squatRow: string;
  twoSets: string;
  volume: string;
}

const LANGUAGES: [string, string[], Expected][] = [
  [
    "English",
    ["en-US"],
    {
      benchRow:
        "Bench Press, 2 sets. Personal record: Bench Press, 50 kilograms × 5 reps",
      duration: "Duration: 1h 0min",
      exercises: "Exercises: 3 exercises",
      exercisesHeading: "Exercises",
      map: "Muscle map. Trained in this workout: Chest, Quadriceps",
      mysteryRow: "Mystery move, 1 set",
      personalRecord: "PR",
      sets: "Sets: 4 sets",
      squatRow: "Squat, 1 set",
      twoSets: "2 sets",
      volume: "Volume: 750 kilograms",
    },
  ],
  [
    "Ukrainian",
    ["uk-UA"],
    {
      benchRow:
        "Жим лежачи, 2 підходи. Особистий рекорд: Жим лежачи, 50 кілограмів × 5 повторень",
      duration: "Тривалість: 1 год 0 хв",
      exercises: "Вправи: 3 вправи",
      exercisesHeading: "Вправи",
      map: "Карта м’язів. Треновано в цьому тренуванні: Груди, Квадрицепс",
      mysteryRow: "Mystery move, 1 підхід",
      personalRecord: "Рекорд",
      sets: "Підходи: 4 підходи",
      squatRow: "Присідання, 1 підхід",
      twoSets: "2 підходи",
      volume: "Обсяг: 750 кілограмів",
    },
  ],
];

beforeEach(() => {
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
    fakeExercise("dip", { muscle_groups: ["triceps"], name: "Dip" }),
  ]);
  // Squat first and Bench Press second, so the map's Muscle groups come in
  // core's order (Chest before Quadriceps), not the session's. Dip is
  // skipped; Mystery Move is a slug the Library doesn't know.
  backend.seed({
    exercises: [
      { name: "Squat", sets: [5] },
      { name: "Bench Press", sets: [5, 5] },
      { name: "Dip", sets: [null] },
      { name: "Mystery Move", sets: [8] },
    ],
    finished: true,
    id: "s1",
    routineId: "workout-1",
  });
  logSet("s1-e1-s1", 60);
  logSet("s1-e2-s1", 40);
  logSet("s1-e2-s2", 50);
  backend.personalRecords.push({
    exercise_slug: "bench-press",
    kind: "weight",
    reps: 5,
    weight: 50,
    workout_session_id: "s1",
  });
});

afterEach(() => {
  setDeviceLanguages(["en-US"]);
});

describe.each(LANGUAGES)("in %s", (_language, deviceLanguages, expected) => {
  beforeEach(() => {
    setDeviceLanguages(deviceLanguages);
  });

  describe.each([
    ["the History entry", SUMMARY],
    ["the celebration", CELEBRATION],
  ])("%s", (_mode, path) => {
    it("shows the four stats with their spoken labels", async () => {
      await open(path);

      // 60×5 + 40×5 + 50×5; the skipped Dip counts toward none of them.
      expect(screen.getByLabelText(expected.duration)).toBeTruthy();
      expect(screen.getByLabelText(expected.volume)).toBeTruthy();
      expect(screen.getByLabelText(expected.exercises)).toBeTruthy();
      expect(screen.getByLabelText(expected.sets)).toBeTruthy();
    });

    it("reads the Muscle Map as the logged Exercises' Muscle groups, in core's order", async () => {
      await open(path);

      const map = screen.getByLabelText(expected.map);
      expect(map.props.accessibilityRole).toBe("image");
      // The skipped Dip's triceps isn't lit.
      expect(within(map).getByTestId("muscle-map-front").props.children).toBe(
        "chest,quadriceps"
      );
    });

    it("lists each logged Exercise with its set count, PR badge and spoken label", async () => {
      await open(path);

      expect(
        screen.getByRole("header", { name: expected.exercisesHeading })
      ).toBeTruthy();

      const squat = screen.getByLabelText(expected.squatRow);
      const bench = screen.getByLabelText(expected.benchRow);
      const mystery = screen.getByLabelText(expected.mysteryRow);

      // The rows come in the session's order.
      const rows = screen.getAllByTestId(/^summary-exercise-row-/u);
      expect(rows.map((row) => row.props.testID)).toEqual([
        "summary-exercise-row-s1-e1",
        "summary-exercise-row-s1-e2",
        "summary-exercise-row-s1-e4",
      ]);

      expect(within(bench).getByText(expected.twoSets)).toBeTruthy();
      expect(within(bench).getByText(expected.personalRecord)).toBeTruthy();
      expect(within(bench).getByTestId(TROPHY)).toBeTruthy();
      expect(within(squat).queryByTestId(TROPHY)).toBeNull();
      expect(within(squat).queryByText(expected.personalRecord)).toBeNull();

      // The Library doesn't know Mystery Move: its slug's name.
      expect(within(mystery).getByText("Mystery move")).toBeTruthy();
      // The skipped Dip isn't listed.
      expect(screen.queryByText("Dip")).toBeNull();
    });

    it("opens a row's Workout Session Exercise screen", async () => {
      await open(path);

      const squat = screen.getByLabelText(expected.squatRow);
      expect(squat.props.accessibilityRole).toBe("button");
      expect(within(squat).getByTestId(CHEVRON)).toBeTruthy();

      await act(async () => {
        await fireEvent.press(squat);
      });
      await settle(queryClient);

      expect(pathname).toBe(SQUAT_SCREEN);
    });

    it("opens no row once the session's Plan and Workout are gone", async () => {
      Object.assign(backend.sessions[0], { plan_id: null, routine_id: null });
      await open(path);

      const squat = screen.getByLabelText(expected.squatRow);
      expect(squat.props.accessibilityRole).toBeUndefined();
      expect(within(squat).queryByTestId(CHEVRON)).toBeNull();

      await act(async () => {
        await fireEvent.press(squat);
      });
      await settle(queryClient);

      expect(pathname).toBe(SUMMARY);
    });
  });

  it("skips the Muscle Map when no Exercise names a Muscle group", async () => {
    serveExercises([]);
    await open(SUMMARY);

    // VoiceOver skips it, so only a query reaching hidden elements finds it.
    expect(screen.queryByTestId(SUMMARY_MUSCLE_MAP)).toBeNull();

    const map = screen.getByTestId(SUMMARY_MUSCLE_MAP, {
      includeHiddenElements: true,
    });

    expect(map.props.accessible).toBe(false);
    expect(map.props.accessibilityElementsHidden).toBe(true);
    expect(map.props.accessibilityLabel).toBeUndefined();
    expect(
      within(map).getByTestId("muscle-map-front", {
        includeHiddenElements: true,
      }).props.children
    ).toBe("");
    // Every row still shows, named from its slug.
    expect(screen.getByText("Squat")).toBeTruthy();
    expect(fakePublicApi.count("GET /v1/workout-sessions/{id}")).toBe(1);
  });
});
