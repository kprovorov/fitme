/**
 * A set whose save fails once its row is gone (the User went back while it
 * was on its way) says so in a toast naming the Exercise, since nothing on
 * screen would (FIT-1291): logging a set, editing a logged one and logging an
 * added one, from the Workout Session Exercise screen and from the Workout
 * Session's cards. While the row is there its own error shows instead; a
 * Workout Session that has ended, or another User signed in, shows nothing.
 *
 * Mounts the real screens on the real expo-router over the fake Public API,
 * with the app's Toaster beside them; each save is held, the User leaves,
 * then it fails.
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
import { PlanUpdateSheetHost } from "~/components/workout-sessions/plan-update-sheet";
import { storage } from "~/lib/mmkv";
import { setDeviceLanguages } from "~/test-utils/device-locales";
import { fakeExercise, serveExercises } from "~/test-utils/fake-exercises";
import {
  backend,
  FAKE_USER_ID,
  fakePublicApi,
} from "~/test-utils/fake-public-api";
import type { Failure } from "~/test-utils/fake-public-api";
import { InAppLanguage } from "~/test-utils/in-app-language";
import {
  createTestQueryClient,
  settle,
  until,
} from "~/test-utils/query-client";
import { renderRouter } from "~/test-utils/render-router";
import { signInAs } from "~/test-utils/signed-in-user";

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

// The countdown animates through Reanimated: only whether it shows matters.
jest.mock("~/components/workout-sessions/rest-timer", () => {
  const { Text: MockText } =
    jest.requireActual<typeof import("react-native")>("react-native");

  return () => <MockText>Resting</MockText>;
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
const ADD_SET = "POST /v1/workout-session-exercises/{id}/sets";

const ROUTINE = "/plans/plan-1/routines/routine-1";
const SESSION = `${ROUTINE}/sessions/s1` as const;
const EXERCISE = `${SESSION}/exercises/s1-e1` as const;
const SUMMARY = "/workout-sessions/s1/summary";

const TOAST = "Couldn't save your Squat set. Try again.";
const ROW_ERROR = "Couldn't save this set. Try again.";

const RATE_LIMITED: Failure = {
  code: "rate_limited",
  retryAfterSeconds: 30,
  status: 429,
};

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

const navigate = (to: () => void) =>
  act(async () => {
    to();
    await Promise.resolve();
  });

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
    // oxlint-disable-next-line no-await-in-loop -- Each lands before the next.
    await settle(queryClient);
  }
};

/**
 * Presses the row's ✓ with its save to `route` held, and answers the function
 * letting it through, which `failure` (when given) then fails.
 */
const holdSave = async (
  route: typeof ADD_SET | typeof LOG_SET,
  set: number
) => {
  const sent = fakePublicApi.count(route);
  const resume = fakePublicApi.pause(route);
  await fireEvent.press(screen.getByTestId(`log-set-button-${set}`));
  await until(() => fakePublicApi.count(route) > sent);

  return async (failure?: Failure) => {
    if (failure) {
      fakePublicApi.failNext(route, failure);
    }

    resume();
    await settle(queryClient);
  };
};

/** Goes back a screen while a save is held, so nothing settles. */
const goBack = async () => {
  const from = pathname;
  await navigate(() => router.back());
  await until(() => pathname !== from);
};

const toasts = (text: string) => screen.queryAllByText(text);

/** Opens logged set `number` for editing, through its ••• menu. */
const editSet = async (number: number) => {
  await fireEvent.press(
    screen.getByRole("button", { name: `More actions for set ${number}` })
  );
  await fireEvent.press(screen.getByRole("menuitem", { name: "Edit Set" }));
};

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
    routineId: "routine-1",
  });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe("a set's save failing after the Workout Session Exercise screen is left", () => {
  it("shows one toast naming the Exercise", async () => {
    await open(ROUTINE, SESSION, EXERCISE);
    const fail = await holdSave(LOG_SET, 2);
    await goBack();
    await fail("network");

    expect(pathname).toBe(SESSION);
    expect(toasts(TOAST)).toHaveLength(1);
    expect(toasts(ROW_ERROR)).toEqual([]);
  });

  it("gives a 429's wait", async () => {
    await open(ROUTINE, SESSION, EXERCISE);
    const fail = await holdSave(LOG_SET, 2);
    await goBack();
    await fail(RATE_LIMITED);

    expect(
      toasts("Couldn't save your Squat set. Try again in 30 s.")
    ).toHaveLength(1);
  });

  it("names the Exercise when editing a logged set fails", async () => {
    await open(ROUTINE, SESSION, EXERCISE);
    await editSet(1);
    const fail = await holdSave(LOG_SET, 1);
    await goBack();
    await fail("network");

    expect(toasts(TOAST)).toHaveLength(1);
  });

  it("names the Exercise when logging an added set fails", async () => {
    await open(ROUTINE, SESSION, EXERCISE);
    // Set 2 logged first: an added set waits behind an unlogged one.
    await fireEvent.press(screen.getByTestId("log-set-button-2"));
    await settle(queryClient);
    await fireEvent.press(screen.getByRole("button", { name: "Add Set" }));
    const fail = await holdSave(ADD_SET, 3);
    await goBack();
    await fail("network");

    expect(toasts(TOAST)).toHaveLength(1);
    expect(backend.sets.map(({ id }) => id)).toEqual(["s1-e1-s1", "s1-e1-s2"]);
  });

  it("says so for a set gone elsewhere while the session is still open", async () => {
    await open(ROUTINE, SESSION, EXERCISE);
    const fail = await holdSave(LOG_SET, 2);
    await goBack();
    backend.sets = backend.sets.filter(({ id }) => id !== "s1-e1-s2");
    await fail();

    expect(toasts(TOAST)).toHaveLength(1);
    expect(screen.queryByTestId("log-set-button-2")).toBeNull();
  });

  it("says nothing for a set whose Exercise was removed meanwhile", async () => {
    await open(ROUTINE, SESSION, EXERCISE);
    const fail = await holdSave(LOG_SET, 2);
    await goBack();
    backend.exercises = [];
    backend.sets = [];
    await fail();

    expect(pathname).toBe(SESSION);
    expect(toasts(TOAST)).toEqual([]);
  });

  it("shows nothing when the save lands", async () => {
    await open(ROUTINE, SESSION, EXERCISE);
    const land = await holdSave(LOG_SET, 2);
    await goBack();
    await land();

    expect(toasts(TOAST)).toEqual([]);
    expect(
      backend.sets.find(({ id }) => id === "s1-e1-s2")?.reps_completed
    ).not.toBeNull();
  });

  it("shows the row's own error, and no toast, while the row is there", async () => {
    await open(ROUTINE, SESSION, EXERCISE);
    const fail = await holdSave(LOG_SET, 2);
    await fail("network");

    expect(screen.getAllByText(ROW_ERROR)).toHaveLength(1);
    expect(toasts(TOAST)).toEqual([]);
  });

  it("shows the row's own error when editing an added set it just logged fails", async () => {
    await open(ROUTINE, SESSION, EXERCISE);
    await fireEvent.press(screen.getByTestId("log-set-button-2"));
    await settle(queryClient);
    await fireEvent.press(screen.getByRole("button", { name: "Add Set" }));
    await fireEvent.press(screen.getByTestId("log-set-button-3"));
    await settle(queryClient);
    await editSet(3);
    const fail = await holdSave(LOG_SET, 3);
    await fail("network");

    expect(screen.getAllByText(ROW_ERROR)).toHaveLength(1);
    expect(toasts(TOAST)).toEqual([]);
  });

  it("says nothing for a Workout Session finished elsewhere, and moves on", async () => {
    await open(ROUTINE, SESSION, EXERCISE);
    const fail = await holdSave(LOG_SET, 2);
    await goBack();
    Object.assign(backend.sessions[0], {
      finished_at: "2026-10-08T11:00:00.000Z",
    });
    await fail({ code: "session_finished", status: 409 });

    expect(pathname).toBe(SUMMARY);
    expect(toasts(TOAST)).toEqual([]);
    expect(toasts(ROW_ERROR)).toEqual([]);
  });

  it.each([
    ["a network failure", "network" as const],
    ["a 429", RATE_LIMITED],
  ])(
    "says nothing for %s once the screens moved on from a session finished elsewhere",
    async (_, failure) => {
      await open(ROUTINE, SESSION, EXERCISE);
      const fail = await holdSave(LOG_SET, 2);
      await goBack();
      Object.assign(backend.sessions[0], {
        finished_at: "2026-10-08T11:00:00.000Z",
      });
      // A read noticing the finish, as a poll or a return to the app would.
      await act(async () => {
        await queryClient.refetchQueries({
          queryKey: ["workout-session", { sessionId: "s1" }],
        });
      });
      await until(() => pathname === SUMMARY);
      await fail(failure);

      expect(pathname).toBe(SUMMARY);
      expect(toasts(TOAST)).toEqual([]);
      expect(
        toasts("Couldn't save your Squat set. Try again in 30 s.")
      ).toEqual([]);
    }
  );

  it.each([
    ["signed out", null],
    ["another User signed in", "user_other"],
  ])("shows nothing once %s", async (_, userId) => {
    await open(ROUTINE, SESSION, EXERCISE);
    const fail = await holdSave(LOG_SET, 2);
    await goBack();
    await act(async () => {
      signInAs(userId);
      await Promise.resolve();
    });
    await fail("network");

    expect(toasts(TOAST)).toEqual([]);
    expect(toasts(ROW_ERROR)).toEqual([]);
  });
});

describe("a set's save failing after the Workout Session screen is left", () => {
  it("shows one toast naming the Exercise", async () => {
    await open(ROUTINE, SESSION);
    const fail = await holdSave(LOG_SET, 2);
    await goBack();
    await fail("network");

    expect(pathname).toBe(ROUTINE);
    expect(toasts(TOAST)).toHaveLength(1);
  });

  it("shows the row's own error, and no toast, while the row is there", async () => {
    await open(ROUTINE, SESSION);
    const fail = await holdSave(LOG_SET, 2);
    await fail(RATE_LIMITED);

    expect(
      screen.getByText("Too many requests. Try again in 30 s.")
    ).toBeTruthy();
    expect(toasts("Couldn't save your Squat set. Try again in 30 s.")).toEqual(
      []
    );
  });
});

describe("in Ukrainian", () => {
  it.each([
    [
      "network" as const,
      "Не вдалося зберегти підхід у вправі «Присідання». Спробуйте ще раз.",
    ],
    [
      RATE_LIMITED,
      "Не вдалося зберегти підхід у вправі «Присідання». Спробуйте ще раз через 30 с.",
    ],
  ])("names the Exercise in the App language", async (failure, toast) => {
    setDeviceLanguages(["uk-UA"]);
    await open(ROUTINE, SESSION, EXERCISE);
    const fail = await holdSave(LOG_SET, 2);
    await goBack();
    await fail(failure);

    expect(toasts(toast)).toHaveLength(1);
  });
});
