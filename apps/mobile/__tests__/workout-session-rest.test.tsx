/**
 * When the Workout Session Exercise screen starts a rest (FIT-1295): after a
 * logged set with a planned rest, as long as any Exercise of the Workout
 * Session still has a set to log, a blank added one included. A rest between
 * two sets of one Exercise reads "Rest · then set N", N the next set of the
 * Exercise on screen, also after a switch; one started by an Exercise's last
 * set reads just "Rest", also after a switch. After the workout's very last
 * set there's none, and the finish prompt shows.
 *
 * Mounts the real screens, the rest timer included, on the real expo-router
 * over the fake Public API, in English and Ukrainian.
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { QueryClientProvider } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import { act, fireEvent, screen, waitFor } from "@testing-library/react-native";
import { router, Slot } from "expo-router";
import type { Href } from "expo-router";
import { Text } from "react-native";

import WorkoutSessionExerciseScreen from "~/app/plans/[planId]/routines/[routineId]/sessions/[sessionId]/exercises/[exerciseId]/index";
import PlanWorkoutSessionRoute from "~/app/plans/[planId]/routines/[routineId]/sessions/[sessionId]/index";
import WorkoutSessionSummaryScreen from "~/app/workout-sessions/[workoutSessionId]/summary";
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

// The rest timer is real; only its enter and exit animations are left out.
jest.mock("react-native-reanimated", () =>
  jest.requireActual("~/test-utils/reanimated-stub")
);

jest.mock("~/components/ui/button", () =>
  jest.requireActual("~/test-utils/button-stub")
);

jest.mock("~/components/ui/dialog", () =>
  jest.requireActual("~/test-utils/dialog-stub")
);

jest.mock("~/components/ui/dropdown-menu", () =>
  jest.requireActual("~/test-utils/dropdown-menu-stub")
);

const ROUTINE = "/plans/plan-1/routines/routine-1";
const SESSION = `${ROUTINE}/sessions/s1` as const;
const SQUAT = `${SESSION}/exercises/s1-e1` as const;
const BENCH = `${SESSION}/exercises/s1-e2` as const;

const REST_SECONDS = 90;

const READ = "GET /v1/workout-sessions/{id}";

// The rest timer's title, in either App language.
const REST_LABEL = /^(Rest|Відпочинок)( · .*)?$/u;

const SQUAT_TAB = /^Squat,/u;
const BENCH_TAB = /^Bench Press,/u;
const BENCH_TAB_UK = /^Жим лежачи,/u;

// Each test mounts whole screens and steps through many requests.
jest.setTimeout(60_000);

let queryClient: QueryClient;

const HomeStub = () => <Text>Home</Text>;

const TabsStub = () => <Slot />;

const Layout = () => {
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

/** Opens the app on Home, then pushes each of `pushed` over it. */
const open = async (...pushed: Href[]) => {
  queryClient = createTestQueryClient();
  await renderRouter(
    {
      "(tabs)/_layout": TabsStub,
      "(tabs)/index": HomeStub,
      _layout: Layout,
      "plans/[planId]/routines/[routineId]/sessions/[sessionId]/exercises/[exerciseId]/index":
        WorkoutSessionExerciseScreen,
      "plans/[planId]/routines/[routineId]/sessions/[sessionId]/index":
        PlanWorkoutSessionRoute,
      "workout-sessions/[workoutSessionId]/summary":
        WorkoutSessionSummaryScreen,
    },
    "/"
  );
  await settle(queryClient);

  for (const next of pushed) {
    // oxlint-disable-next-line no-await-in-loop -- Each is pushed over the last.
    await act(async () => {
      router.push(next);
      await Promise.resolve();
    });
    // oxlint-disable-next-line no-await-in-loop -- Each is pushed over the last.
    await settle(queryClient);
  }
};

const tap = async (name: RegExp) => {
  await fireEvent.press(screen.getByRole("tab", { name }));
  await settle(queryClient);
};

const press = async (testID: string) => {
  await fireEvent.press(screen.getByTestId(testID));
  await settle(queryClient);
};

const setOf = (setId: string) => backend.sets.find(({ id }) => id === setId);

/** Gives `setIds` a planned rest. */
const plannedRest = (...setIds: string[]) => {
  for (const id of setIds) {
    const set = setOf(id);

    if (!set) {
      throw new Error(`No set ${id} to give a rest`);
    }

    set.rest_recommended = REST_SECONDS;
  }
};

const restText = () => screen.queryByText(REST_LABEL)?.props.children ?? null;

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
  ]);
  backend.seedPlan({
    id: "plan-1",
    name: "Full body",
    routines: [
      {
        exercises: [
          { sets: 2, slug: "squat" },
          { sets: 2, slug: "bench-press" },
        ],
        id: "routine-1",
        name: "Day A",
      },
    ],
  });
});

/** Squat has one set left (its last), Bench Press has `benchSets`. */
const seedSession = (benchSets: (number | null)[] = [null, null]) => {
  backend.seed({
    exercises: [
      { name: "Squat", sets: [8, null] },
      { name: "Bench Press", sets: benchSets },
    ],
    id: "s1",
    routineId: "routine-1",
  });
};

describe("a rest after a logged set", () => {
  it("starts after an Exercise's last set while another has sets left, reading just Rest, also after a switch", async () => {
    seedSession();
    plannedRest("s1-e1-s2");
    await open(ROUTINE, SESSION, SQUAT);

    await press("log-set-button-2");

    expect(restText()).toBe("Rest");

    await tap(BENCH_TAB);

    expect(restText()).toBe("Rest");
  });

  it("names the next set between sets, following the Exercise on screen after a switch", async () => {
    seedSession();
    plannedRest("s1-e2-s1");
    await open(ROUTINE, SESSION, BENCH);

    await press("log-set-button-1");

    expect(restText()).toBe("Rest · then set 2");

    await tap(SQUAT_TAB);

    expect(restText()).toBe("Rest · then set 2");
  });

  it("starts none after the workout's very last set, and the finish prompt shows", async () => {
    seedSession([10, 10]);
    plannedRest("s1-e1-s2");
    await open(ROUTINE, SESSION, SQUAT);

    await press("log-set-button-2");

    expect(restText()).toBeNull();
    expect(screen.getByText("Workout completed!")).toBeTruthy();
  });

  it("starts one when the only set left is a blank added one on another Exercise", async () => {
    seedSession([10, 10]);
    plannedRest("s1-e1-s2");
    await open(ROUTINE, SESSION, BENCH);

    await fireEvent.press(screen.getByRole("button", { name: "Add Set" }));
    await settle(queryClient);
    await tap(SQUAT_TAB);
    await press("log-set-button-2");

    expect(restText()).toBe("Rest");
    expect(screen.queryByText("Workout completed!")).toBeNull();
  });

  it("drops one started on a stale read once the read shows the workout's last set logged", async () => {
    seedSession([10, null]);
    plannedRest("s1-e2-s2");
    await open(ROUTINE, SESSION, SQUAT);

    // The read after each log is held, so Bench Press logs on a read that
    // still has Squat's last set to log.
    const release = fakePublicApi.pause(READ);
    await fireEvent.press(screen.getByTestId("log-set-button-2"));
    await waitFor(() =>
      expect(setOf("s1-e1-s2")?.reps_completed).not.toBeNull()
    );
    await fireEvent.press(screen.getByRole("tab", { name: BENCH_TAB }));
    await waitFor(() =>
      expect(screen.getByRole("header", { name: "Bench Press" })).toBeTruthy()
    );
    await fireEvent.press(screen.getByTestId("log-set-button-2"));
    await waitFor(() =>
      expect(setOf("s1-e2-s2")?.reps_completed).not.toBeNull()
    );

    expect(restText()).toBe("Rest");

    release();
    await settle(queryClient);

    expect(restText()).toBeNull();
    expect(screen.getByText("Workout completed!")).toBeTruthy();
  });

  it("starts none after a last set with no planned rest", async () => {
    seedSession();
    await open(ROUTINE, SESSION, SQUAT);

    await press("log-set-button-2");

    expect(restText()).toBeNull();
  });
});

describe("in Ukrainian", () => {
  it("reads just Rest after an Exercise's last set, and names the next set between sets", async () => {
    setDeviceLanguages(["uk-UA"]);
    seedSession();
    plannedRest("s1-e1-s2", "s1-e2-s1");
    await open(ROUTINE, SESSION, SQUAT);

    await press("log-set-button-2");

    expect(restText()).toBe("Відпочинок");

    await tap(BENCH_TAB_UK);

    expect(restText()).toBe("Відпочинок");

    await press("log-set-button-1");

    expect(restText()).toBe("Відпочинок · далі підхід 2");
  });
});
