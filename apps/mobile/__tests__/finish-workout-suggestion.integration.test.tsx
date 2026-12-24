/**
 * End-to-end regression coverage for the finish workout suggestion (FIT-55).
 *
 * Mounts the real workout session screens, exercise screen, set rows, finish
 * suggestion controller and finish flow, for both workout session routes
 * (opened from a plan and from `/workout-sessions/:id`), the Routine card
 * that starts and finishes a session, and the "Update your plan?" sheet. Only
 * the edges are swapped out: the Public API for a fake over in-memory rows
 * (every read, starting, logging a set, finishing and the Plan Update go
 * through it), expo-router for a small
 * stack navigator that keeps lower screens mounted like the native stack, and
 * the SwiftUI-backed primitives (Button, Dialog, menus) for plain
 * React Native stand-ins. See `e2e/manual/finish-workout-suggestion.md` for
 * what still needs checking on a device.
 */
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";
import { captureException } from "@sentry/react-native";
import { QueryClientProvider } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react-native";
import { createContext, useCallback, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import {
  AccessibilityInfo,
  Alert,
  Pressable as RowPressable,
  View,
} from "react-native";

import RoutineScreen from "~/app/plans/[planId]/routines/[routineId]/index";
import PlanSessionExerciseScreen from "~/app/plans/[planId]/routines/[routineId]/sessions/[sessionId]/exercises/[exerciseId]/index";
import PlanSessionScreen from "~/app/plans/[planId]/routines/[routineId]/sessions/[sessionId]/index";
import HistorySessionScreen from "~/app/workout-sessions/[workoutSessionId]";
import ExercisePickerScreen from "~/app/workout-sessions/[workoutSessionId]/exercise-picker";
import HomeView from "~/components/views/home-view";
import { PlanUpdateSheetHost } from "~/components/workout-sessions/plan-update-sheet";
import { closePlanUpdatePrompt } from "~/hooks/plan-update-prompt";
import { useActivePlanQuery } from "~/hooks/queries/plans";
import { useOpenWorkoutSessionQuery } from "~/hooks/queries/workout-sessions";
import { storage } from "~/lib/mmkv";
import { setDeviceLanguages } from "~/test-utils/device-locales";
import { sentAnalytics } from "~/test-utils/fake-analytics";
import { fakeExercise, serveExercises } from "~/test-utils/fake-exercises";
import {
  backend,
  FAKE_USER_ID,
  fakePublicApi,
  fakeExerciseNamed,
} from "~/test-utils/fake-public-api";
import type { SeedSession } from "~/test-utils/fake-public-api";
import { InAppLanguage } from "~/test-utils/in-app-language";
import {
  createTestQueryClient,
  settle as settleQueries,
  until,
} from "~/test-utils/query-client";

// ---------------------------------------------------------------------------
// Navigation: a stack of mounted screens; only the top one is focused.
// ---------------------------------------------------------------------------

type RouteName =
  | "exercise"
  | "exercise-picker"
  | "history-session"
  | "home"
  | "plan-session"
  | "summary"
  | "routine";

interface Route {
  key: string;
  name: RouteName;
  params: Record<string, string>;
}

/** The app's paths, with their params as named groups. */
const PATHS: [RouteName, RegExp][] = [
  [
    "exercise",
    /^\/plans\/(?<planId>[^/]+)\/routines\/(?<routineId>[^/]+)\/sessions\/(?<sessionId>[^/]+)\/exercises\/(?<exerciseId>[^/]+)$/u,
  ],
  [
    "plan-session",
    /^\/plans\/(?<planId>[^/]+)\/routines\/(?<routineId>[^/]+)\/sessions\/(?<sessionId>[^/]+)$/u,
  ],
  ["routine", /^\/plans\/(?<planId>[^/]+)\/routines\/(?<routineId>[^/]+)$/u],
  [
    "exercise-picker",
    /^\/workout-sessions\/(?<workoutSessionId>[^/]+)\/exercise-picker$/u,
  ],
  ["summary", /^\/workout-sessions\/(?<workoutSessionId>[^/]+)\/summary$/u],
  ["history-session", /^\/workout-sessions\/(?<workoutSessionId>[^/]+)$/u],
  ["home", /^\/$/u],
];

let routeKey = 0;

type Href = string | { params?: Record<string, string>; pathname: string };

const toRoute = (href: Href): Route => {
  // `{ pathname: "/a/[id]", params: { id, … } }`: the path with its params
  // filled in, the rest kept as search params.
  const { params = {}, pathname } =
    typeof href === "string" ? { pathname: href } : href;

  const search = { ...params };

  const path = pathname.replaceAll(/\[(\w+)\]/gu, (_, name: string) => {
    const value = search[name] ?? "";
    Reflect.deleteProperty(search, name);

    return value;
  });

  for (const [name, pattern] of PATHS) {
    const matched = path.match(pattern);

    if (matched) {
      routeKey += 1;

      return {
        key: `route-${routeKey}`,
        name,
        params: { ...search, ...matched.groups },
      };
    }
  }

  throw new Error(`Unknown route ${path}`);
};

const mockNavigator = {
  back() {
    mockNavigator.dismiss();
  },
  dismiss(count = 1) {
    mockNavigator.set(mockNavigator.routes.slice(0, -count));
  },
  getState: () => ({
    index: mockNavigator.routes.length - 1,
    routes: mockNavigator.routes,
  }),
  listeners: new Set<() => void>(),
  push(href: Href) {
    mockNavigator.set([...mockNavigator.routes, toRoute(href)]);
  },
  replace(href: Href) {
    mockNavigator.set([...mockNavigator.routes.slice(0, -1), toRoute(href)]);
  },
  routes: [] as Route[],
  set(routes: Route[]) {
    mockNavigator.routes = routes;

    for (const listener of mockNavigator.listeners) {
      listener();
    }
  },
  subscribe(listener: () => void) {
    mockNavigator.listeners.add(listener);

    return () => {
      mockNavigator.listeners.delete(listener);
    };
  },
};

const mockRouteContext = createContext<{
  focused: boolean;
  params: Record<string, string>;
}>({ focused: false, params: {} });

// The User a write is made for (the real Clerk SDK keeps Jest alive).
jest.mock("~/lib/clerk", () => ({
  getCurrentUserId: jest.requireActual<
    typeof import("~/test-utils/signed-in-user")
  >("~/test-utils/signed-in-user").getCurrentUserId,
}));

jest.mock("expo-router", () => {
  const { useContext } = jest.requireActual<typeof import("react")>("react");

  return {
    Link: ({ children }: { children: ReactNode }) => children,
    Stack: { Screen: () => null },
    useIsFocused: () => useContext(mockRouteContext).focused,
    useLocalSearchParams: () => useContext(mockRouteContext).params,
    useNavigation: () => ({ getState: mockNavigator.getState }),
    usePreventRemove: () => undefined,
    useRouter: () => ({
      back: mockNavigator.back,
      dismiss: mockNavigator.dismiss,
      push: mockNavigator.push,
      replace: mockNavigator.replace,
    }),
  };
});

// ---------------------------------------------------------------------------
// Backend and native edges.
// ---------------------------------------------------------------------------

jest.mock("~/hooks/queries/profiles", () => ({
  useProfileQuery: () => ({ data: { measurement_system: "metric" } }),
}));

jest.mock("@sentry/react-native", () => ({ captureException: jest.fn() }));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }),
}));

jest.mock("react-native-keyboard-controller", () => {
  const { ScrollView } =
    jest.requireActual<typeof import("react-native")>("react-native");

  return { KeyboardAwareScrollView: ScrollView };
});

jest.mock("~/components/exercises/exercise-image", () => () => null);

jest.mock("~/components/exercises/exercise-video", () => () => null);

jest.mock("~/components/views/exercise-history-view", () => () => null);

// Reanimated can't load under Jest; seeded sets have no rest, so it never shows.
jest.mock("~/components/workout-sessions/rest-timer", () => () => null);

// The exercise picker offers a single exercise to add, as a row to tap.
const mockLunge = {
  muscle_groups: ["quadriceps"],
  name: "Lunge",
  slug: "lunge",
};

function MockExercisesView({
  onExercisePress,
  rowAccessibilityLabel,
}: {
  onExercisePress: (exercise: typeof mockLunge) => void;
  rowAccessibilityLabel: (exercise: typeof mockLunge) => string;
}) {
  const pick = useCallback(() => {
    onExercisePress(mockLunge);
  }, [onExercisePress]);

  return (
    <RowPressable
      accessibilityLabel={rowAccessibilityLabel(mockLunge)}
      accessibilityRole="button"
      onPress={pick}
    />
  );
}

jest.mock("~/components/views/exercises-view", () => ({
  __esModule: true,
  // Read lazily: the mock is hoisted above the stub's definition.
  get default() {
    return MockExercisesView;
  },
}));

jest.mock("~/components/ui/button", () => {
  const { Pressable, Text } =
    jest.requireActual<typeof import("react-native")>("react-native");

  return {
    Button: ({
      accessibilityLabel,
      disabled,
      isLoading,
      label,
      onPress,
      systemImage,
      testID,
    }: {
      accessibilityLabel?: string;
      disabled?: boolean;
      isLoading?: boolean;
      label?: string;
      onPress?: () => void;
      systemImage?: string;
      testID?: string;
    }) => (
      <Pressable
        accessibilityLabel={accessibilityLabel ?? label ?? systemImage}
        accessibilityRole="button"
        accessibilityState={{ busy: !!isLoading, disabled: !!disabled }}
        disabled={disabled}
        onPress={onPress}
        testID={testID}
      >
        {label ? <Text>{label}</Text> : null}
      </Pressable>
    ),
  };
});

jest.mock("~/components/ui/dropdown-menu", () => {
  const { Pressable, View: MockView } =
    jest.requireActual<typeof import("react-native")>("react-native");

  return {
    DropdownMenu: ({
      items,
      testID,
    }: {
      items: { label: string; onPress?: () => void }[];
      testID?: string;
    }) => (
      <MockView testID={testID}>
        {items.map((item) => (
          <Pressable
            accessibilityLabel={item.label}
            accessibilityRole="menuitem"
            key={item.label}
            onPress={item.onPress}
          />
        ))}
      </MockView>
    ),
  };
});

/** Times the suggestion sheet has been presented. */
const mockPresentations = { count: 0 };

jest.mock("~/components/ui/dialog", () => {
  const { useEffect } = jest.requireActual<typeof import("react")>("react");

  const { View: MockView } =
    jest.requireActual<typeof import("react-native")>("react-native");

  return {
    Dialog: ({
      children,
      isPresented,
      onIsPresentedChange,
    }: {
      children?: ReactNode;
      isPresented: boolean;
      onIsPresentedChange: (isPresented: boolean) => void;
    }) => {
      useEffect(() => {
        if (isPresented) {
          mockPresentations.count += 1;
        }
      }, [isPresented]);

      // Tests fire `isPresentedChange` on this view the way the native sheet
      // does when swiped down or tapped outside.
      return isPresented ? (
        <MockView {...{ onIsPresentedChange }} testID="finish-suggestion">
          {children}
        </MockView>
      ) : null;
    },
  };
});

// ---------------------------------------------------------------------------
// Harness.
// ---------------------------------------------------------------------------

/**
 * Home's Plan, its Next Routine's card first, as the Home tab shows it, with
 * the open Workout Session read alongside.
 */
function HomeScreen() {
  const { data: plan } = useActivePlanQuery();
  useOpenWorkoutSessionQuery();

  // This Week isn't what this suite checks: its values stay unread.
  return plan ? (
    <HomeView history={undefined} plan={plan} weeklyGoals={undefined} />
  ) : null;
}

const SCREENS: Record<RouteName, () => ReactNode> = {
  exercise: PlanSessionExerciseScreen,
  "exercise-picker": ExercisePickerScreen,
  "history-session": HistorySessionScreen,
  home: HomeScreen,
  "plan-session": PlanSessionScreen,
  summary: () => <View testID="summary-screen" />,
  routine: RoutineScreen,
};

function Navigator() {
  const routes = useSyncExternalStore(
    mockNavigator.subscribe,
    () => mockNavigator.routes
  );

  return routes.map((route, index) => {
    const focused = index === routes.length - 1;
    const Screen = SCREENS[route.name];

    return (
      <mockRouteContext.Provider
        key={route.key}
        value={{ focused, params: route.params }}
      >
        <View testID={focused ? "focused-screen" : `screen-${index}`}>
          <Screen />
        </View>
      </mockRouteContext.Provider>
    );
  });
}

let queryClient: QueryClient;

const renderApp = async () => {
  queryClient = createTestQueryClient();
  await render(
    <QueryClientProvider client={queryClient}>
      <InAppLanguage>
        <Navigator />
        {/* In the root layout, next to every screen. */}
        <PlanUpdateSheetHost />
      </InAppLanguage>
    </QueryClientProvider>
  );
};

/**
 * Waits until every request, query, mutation and suggestion check is done (the
 * check resolves a tick after the last response, within `settle`'s idle ticks).
 */
const settle = () =>
  settleQueries(queryClient, () => fakePublicApi.inFlight === 0);

const focused = () => within(screen.getByTestId("focused-screen"));

interface EntryRoute {
  name: string;
  /** Path of a session's screen, as the app navigates to it. */
  sessionPath: (sessionId: string) => string;
  /** The session screen's route. */
  sessionRoute: RouteName;
}

const ENTRY_ROUTES: EntryRoute[] = [
  {
    name: "plan session route",
    sessionPath: (sessionId) =>
      `/plans/plan-1/routines/routine-of-${sessionId}/sessions/${sessionId}`,
    sessionRoute: "plan-session",
  },
  {
    name: "/workout-sessions route",
    sessionPath: (sessionId) => `/workout-sessions/${sessionId}`,
    sessionRoute: "history-session",
  },
];

const START = "POST /v1/workout-sessions";
const LOG_SET = "PATCH /v1/workout-session-sets/{id}";
const ADD_SET = "POST /v1/workout-session-exercises/{id}/sets";
const FINISH = "POST /v1/workout-sessions/{id}/finish";
const READ_SESSION = "GET /v1/workout-sessions/{id}";

/** What a set row shows when its save fails. */
const SET_SAVE_ERROR = "Couldn't save this set. Try again.";

const isSuggestionShown = () =>
  screen.queryByTestId("finish-suggestion") !== null;

/** Every Exercise the tests seed, as the Library has them. */
const LIBRARY = ["Squat", "Bench Press", "Deadlift", "Lunge", "Plank"].map(
  fakeExerciseNamed
);

// Each test mounts whole screens and steps through many requests, so a test
// takes seconds of CPU; Jest's 5 s default fails them on a busy 2-core runner.
// Waits are counted in ticks (`settle`, `until`), so this only bounds a hang.
jest.setTimeout(30_000);

beforeEach(() => {
  jest.clearAllMocks();
  backend.reset();
  storage.clearAll();
  serveExercises(LIBRARY);
  mockNavigator.routes = [];
  mockPresentations.count = 0;
  jest.spyOn(Alert, "alert").mockReturnValue(undefined);
  jest
    .spyOn(AccessibilityInfo, "announceForAccessibility")
    .mockReturnValue(undefined);
});

describe.each(ENTRY_ROUTES)(
  "finish workout suggestion via the $name",
  ({ sessionPath, sessionRoute }) => {
    /** Opens the session's screen, as a fresh start of the app would. */
    const openSession = async (sessionId: string) => {
      await act(() => mockNavigator.set([toRoute(sessionPath(sessionId))]));
      await settle();
    };

    const startApp = async (...sessions: SeedSession[]) => {
      for (const session of sessions) {
        backend.seed(session);
      }

      await renderApp();
      await openSession(sessions[0]?.id ?? "");
    };

    /** Taps an exercise of the focused session screen, once it's named. */
    const openExercise = async (name: string) => {
      await fireEvent.press(await focused().findByText(name));
      await settle();
      expect(mockNavigator.routes.at(-1)?.name).toBe("exercise");
    };

    const back = async () => {
      await act(() => mockNavigator.dismiss());
      await settle();
    };

    /** Logs set `order` of the open exercise, optionally typing its reps. */
    const trackSet = async (order: number, reps?: string) => {
      if (reps !== undefined) {
        await fireEvent.changeText(
          focused().getByTestId(`set-reps-input-${order}`),
          reps
        );
      }

      const sent = () =>
        fakePublicApi.count(LOG_SET) + fakePublicApi.count(ADD_SET);

      const before = sent();
      await fireEvent.press(focused().getByTestId(`log-set-button-${order}`));
      await settle();
      expect(sent()).toBeGreaterThan(before);
    };

    /** Edits a set that was tracked already. */
    const editSet = async (order: number, reps: string) => {
      await fireEvent.press(
        within(focused().getByTestId(`set-menu-${order}`)).getByRole(
          "menuitem",
          { name: "Edit Set" }
        )
      );
      await trackSet(order, reps);
    };

    /** Adds the picker's exercise from the focused session screen. */
    const addExercise = async () => {
      await fireEvent.press(focused().getByText("Add Exercise"));
      // The picker opens over the session; picking an exercise awaits its
      // save and then closes it. Keep that whole update inside `act`.
      const add = focused().getByRole("button", { name: "Add Lunge" });
      await act(async () => {
        await fireEvent.press(add);
      });
      await settle();
      expect(screen.queryByRole("button", { name: "Add Lunge" })).toBeNull();
    };

    const keepTraining = async () => {
      await fireEvent.press(
        screen.getByTestId("finish-workout-suggestion-keep-training")
      );
      await settle();
    };

    it("edits a logged set that comes after one still to log", async () => {
      await startApp({
        exercises: [{ name: "Squat", sets: [null, 10] }],
        id: "s1",
      });
      await openExercise("Squat");

      await editSet(2, "8");

      expect(focused().queryByTestId("log-set-button-2")).toBeNull();
      expect(focused().getByTestId("set-menu-2")).toBeTruthy();
      expect(focused().queryByText(SET_SAVE_ERROR)).toBeNull();
    });

    it("suggests exactly once when the last untracked set is saved", async () => {
      await startApp({
        exercises: [{ name: "Squat", sets: [10, null] }],
        id: "s1",
      });
      await openExercise("Squat");

      expect(isSuggestionShown()).toBe(false);
      await trackSet(2);

      expect(isSuggestionShown()).toBe(true);
      expect(focused().getByTestId("finish-suggestion")).toBeTruthy();
      expect(screen.getByText("Workout completed!")).toBeTruthy();
      expect(mockPresentations.count).toBe(1);
    });

    it("suggests once when the last set is logged on the session screen", async () => {
      await startApp({
        exercises: [{ name: "Squat", sets: [10, null] }],
        id: "s1",
      });

      await trackSet(2);

      expect(mockNavigator.routes.at(-1)?.name).toBe(sessionRoute);
      expect(isSuggestionShown()).toBe(true);
      expect(mockPresentations.count).toBe(1);
    });

    it("never suggests while the session is only partly tracked", async () => {
      await startApp({
        exercises: [
          { name: "Squat", sets: [null, null] },
          { name: "Bench Press", sets: [null] },
        ],
        id: "s1",
      });
      await openExercise("Squat");

      await trackSet(1);
      await trackSet(2);

      expect(isSuggestionShown()).toBe(false);
      expect(mockPresentations.count).toBe(0);
    });

    it("never suggests when saving the last set fails, and does once it succeeds", async () => {
      await startApp({
        exercises: [{ name: "Squat", sets: [10, null] }],
        id: "s1",
      });
      await openExercise("Squat");

      fakePublicApi.failNext(LOG_SET, { status: 500 });
      await trackSet(2);

      expect(isSuggestionShown()).toBe(false);
      expect(
        backend.sets.find(({ id }) => id === "s1-e1-s2")?.reps_completed
      ).toBeNull();

      await trackSet(2);

      expect(isSuggestionShown()).toBe(true);
      expect(mockPresentations.count).toBe(1);
    });

    it("shows an error on the set when saving it fails, and clears it once a retry succeeds", async () => {
      await startApp({
        exercises: [{ name: "Squat", sets: [null, null] }],
        id: "s1",
      });
      await openExercise("Squat");

      fakePublicApi.failNext(LOG_SET, "network");
      await trackSet(1, "8");

      expect(focused().getByText(SET_SAVE_ERROR)).toBeTruthy();
      expect(focused().queryByText("Network request failed")).toBeNull();
      expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith(
        SET_SAVE_ERROR
      );
      // The row stays editable: its ✓ is still there to retry.
      expect(focused().getByTestId("log-set-button-1")).toBeTruthy();

      await trackSet(1);

      expect(focused().queryByText(SET_SAVE_ERROR)).toBeNull();
      expect(
        backend.sets.find(({ id }) => id === "s1-e1-s1")?.reps_completed
      ).toBe(8);
    });

    it("shows an error on a tracked set when saving an edit fails, and clears it once a retry succeeds", async () => {
      await startApp({
        exercises: [{ name: "Squat", sets: [10, null] }],
        id: "s1",
      });
      await openExercise("Squat");

      fakePublicApi.failNext(LOG_SET, { status: 503 });
      await editSet(1, "12");

      expect(focused().getByText(SET_SAVE_ERROR)).toBeTruthy();
      expect(focused().getByTestId("log-set-button-1")).toBeTruthy();
      expect(
        backend.sets.find(({ id }) => id === "s1-e1-s1")?.reps_completed
      ).toBe(10);

      await trackSet(1);

      expect(focused().queryByText(SET_SAVE_ERROR)).toBeNull();
      expect(
        backend.sets.find(({ id }) => id === "s1-e1-s1")?.reps_completed
      ).toBe(12);
    });

    it("shows an error on an added set when creating it fails, and clears it once a retry succeeds", async () => {
      await startApp({
        exercises: [{ name: "Squat", sets: [10] }],
        id: "s1",
      });
      await openExercise("Squat");
      await fireEvent.press(focused().getByText("Add Set"));

      fakePublicApi.failNext(ADD_SET, { status: 500 });
      await trackSet(2, "6");

      expect(focused().getByText(SET_SAVE_ERROR)).toBeTruthy();
      expect(focused().getByTestId("log-set-button-2")).toBeTruthy();

      const squatSets = () =>
        backend.sets.filter(
          (set) => set.workout_session_exercise_id === "s1-e1"
        );

      expect(squatSets()).toHaveLength(1);

      await trackSet(2);

      expect(focused().queryByText(SET_SAVE_ERROR)).toBeNull();
      expect(squatSets().map(({ reps_completed }) => reps_completed)).toEqual([
        10, 6,
      ]);
    });

    it("adds a set through the Public API, logged by the server after the last one", async () => {
      await startApp({
        exercises: [{ name: "Squat", sets: [10] }],
        id: "s1",
      });
      await openExercise("Squat");
      await fireEvent.press(focused().getByText("Add Set"));

      await fireEvent.changeText(
        focused().getByTestId("set-weight-input-2"),
        "42.5"
      );
      await trackSet(2, "6");

      expect(
        fakePublicApi.requests.find(({ route }) => route === ADD_SET)
      ).toMatchObject({
        body: { reps_completed: 6, weight_completed: 42.5 },
        path: "/v1/workout-session-exercises/s1-e1/sets",
      });
      expect(
        backend.sets.filter(
          (set) => set.workout_session_exercise_id === "s1-e1"
        )[1]
      ).toMatchObject({
        logged_at: expect.any(String),
        order: 2,
        reps_completed: 6,
        reps_recommended: null,
        weight_completed: 42.5,
        weight_recommended: null,
      });
      expect(focused().getByTestId("set-menu-2")).toBeTruthy();
      expect(focused().queryByText(SET_SAVE_ERROR)).toBeNull();
    });

    // A set added after the Workout Session finished elsewhere moves on to
    // its Summary: `refused-workout-session-write.test.tsx` (FIT-818), on
    // the real router this file's stand-in can't follow.

    it("says how long to wait when adding a set is rate limited", async () => {
      await startApp({
        exercises: [{ name: "Squat", sets: [10] }],
        id: "s1",
      });
      await openExercise("Squat");
      await fireEvent.press(focused().getByText("Add Set"));

      fakePublicApi.failNext(ADD_SET, { retryAfterSeconds: 7, status: 429 });
      await trackSet(2, "6");

      expect(
        focused().getByText("Too many requests. Try again in 7 s.")
      ).toBeTruthy();
      expect(focused().getByTestId("log-set-button-2")).toBeTruthy();
    });

    it("never suggests when the completion check cannot read the session", async () => {
      await startApp({
        exercises: [{ name: "Squat", sets: [null] }],
        id: "s1",
      });
      await openExercise("Squat");

      // The check reads the session before the screens re-read it.
      fakePublicApi.failNext(READ_SESSION, { status: 500 });
      await trackSet(1);

      expect(isSuggestionShown()).toBe(false);
      // The check's own read failed, not the screens' refetch.
      expect(captureException).toHaveBeenCalledTimes(1);
    });

    it("suggests whichever order the sets are tracked in", async () => {
      await startApp({
        exercises: [
          { name: "Squat", sets: [null, null] },
          { name: "Bench Press", sets: [null] },
        ],
        id: "s1",
      });

      await openExercise("Bench Press");
      await trackSet(1);
      await back();
      expect(isSuggestionShown()).toBe(false);

      await openExercise("Squat");
      await trackSet(1);
      expect(isSuggestionShown()).toBe(false);
      await trackSet(2);

      expect(isSuggestionShown()).toBe(true);
    });

    it("counts zero reps as tracked", async () => {
      await startApp({
        exercises: [{ name: "Plank", sets: [null] }],
        id: "s1",
      });
      await openExercise("Plank");

      await trackSet(1, "0");

      expect(backend.sets[0]?.reps_completed).toBe(0);
      expect(isSuggestionShown()).toBe(true);
    });

    it.each([
      [
        "Keep Training",
        () =>
          fireEvent.press(
            screen.getByTestId("finish-workout-suggestion-keep-training")
          ),
      ],
      [
        "the close button",
        () =>
          fireEvent.press(
            screen.getByTestId("finish-workout-suggestion-close")
          ),
      ],
      [
        "swiping the sheet away",
        () =>
          fireEvent(
            screen.getByTestId("finish-suggestion"),
            "isPresentedChange",
            false
          ),
      ],
    ])(
      "keeps the session going and never suggests again after %s",
      async (_, closeSuggestion) => {
        await startApp({
          exercises: [{ name: "Squat", sets: [null] }],
          id: "s1",
        });
        await openExercise("Squat");
        await trackSet(1);

        await closeSuggestion();
        await settle();

        expect(isSuggestionShown()).toBe(false);
        expect(backend.session("s1")?.finished_at).toBeNull();
        expect(fakePublicApi.count(FINISH)).toBe(0);
        expect(mockNavigator.routes.map(({ name }) => name).at(-1)).toBe(
          "exercise"
        );

        // Neither on the session screen, nor after more tracking.
        await back();
        expect(isSuggestionShown()).toBe(false);
        await openExercise("Squat");
        await fireEvent.press(focused().getByText("Add Set"));
        await trackSet(2);

        expect(isSuggestionShown()).toBe(false);
        expect(mockPresentations.count).toBe(1);
      }
    );

    it("does not suggest again for a set added and tracked after the suggestion", async () => {
      await startApp({
        exercises: [{ name: "Squat", sets: [null] }],
        id: "s1",
      });
      await openExercise("Squat");
      await trackSet(1);
      await keepTraining();

      await fireEvent.press(focused().getByText("Add Set"));
      await trackSet(2);
      await fireEvent.press(focused().getByText("Add Set"));
      await trackSet(3, "0");

      expect(fakePublicApi.count(ADD_SET)).toBe(2);
      expect(isSuggestionShown()).toBe(false);
      expect(mockPresentations.count).toBe(1);
    });

    it("does not suggest again for an exercise added and tracked after the suggestion", async () => {
      await startApp({
        exercises: [{ name: "Squat", sets: [null] }],
        id: "s1",
      });
      await openExercise("Squat");
      await trackSet(1);
      await keepTraining();
      await back();

      await addExercise();
      await openExercise("Lunge");
      await fireEvent.press(focused().getByText("Add Set"));
      await trackSet(1);

      expect(isSuggestionShown()).toBe(false);
      expect(mockPresentations.count).toBe(1);
    });

    it("never suggests on edits of tracked sets", async () => {
      await startApp({
        exercises: [{ name: "Squat", sets: [10, 10] }],
        id: "s1",
      });
      await openExercise("Squat");

      await editSet(2, "12");
      await editSet(1, "0");
      // A set tracked with zero reps is an edit too.
      await editSet(1, "5");

      expect(fakePublicApi.count(LOG_SET)).toBe(3);
      expect(backend.sets.map(({ reps_completed }) => reps_completed)).toEqual([
        5, 12,
      ]);
      expect(isSuggestionShown()).toBe(false);
    });

    it("never suggests when removing the last untracked exercise completes the session", async () => {
      await startApp({
        exercises: [
          { name: "Squat", sets: [10] },
          { name: "Bench Press", sets: [null] },
        ],
        id: "s1",
      });

      const removeButtons = focused().getAllByLabelText("Remove");
      // Removing awaits the save and then updates the screen; keep that whole
      // update inside `act`.
      await act(async () => {
        await fireEvent.press(removeButtons[1]);
      });
      await settle();

      expect(backend.exercises).toHaveLength(1);
      expect(isSuggestionShown()).toBe(false);

      // Nor on a later edit of the remaining, already tracked set.
      await openExercise("Squat");
      await editSet(1, "8");
      expect(isSuggestionShown()).toBe(false);
    });

    it("finishes the workout and opens its Summary from the suggestion", async () => {
      await startApp({
        exercises: [{ name: "Squat", sets: [null] }],
        id: "s1",
      });
      await openExercise("Squat");
      await trackSet(1);

      await fireEvent.press(
        screen.getByTestId("finish-workout-suggestion-finish")
      );
      await settle();
      expect(mockNavigator.routes.map(({ name }) => name)).toEqual(["summary"]);

      // The celebration: the app's own Finish opened it.
      expect(mockNavigator.routes[0]?.params).toEqual({
        celebrate: "true",
        workoutSessionId: "s1",
      });
      expect(fakePublicApi.count(FINISH)).toBe(1);
      expect(
        fakePublicApi.requests.find(({ route }) => route === FINISH)?.path
      ).toBe("/v1/workout-sessions/s1/finish");
      expect(backend.session("s1")?.finished_at).not.toBeNull();
      expect(isSuggestionShown()).toBe(false);
    });

    it("suggests on the session screen when the last save lands after going back", async () => {
      await startApp({
        exercises: [{ name: "Squat", sets: [null] }],
        id: "s1",
      });
      await openExercise("Squat");

      // A slow save: the user goes back to the session before it lands.
      const resume = fakePublicApi.pause(LOG_SET);
      await fireEvent.press(focused().getByTestId("log-set-button-1"));
      await until(() => fakePublicApi.count(LOG_SET) === 1);
      await act(() => mockNavigator.dismiss());
      await act(() => resume());
      await settle();

      expect(mockNavigator.routes.map(({ name }) => name)).toEqual([
        sessionRoute,
      ]);
      expect(
        focused().getByTestId("finish-workout-suggestion-finish")
      ).toBeTruthy();
      expect(mockPresentations.count).toBe(1);

      await fireEvent.press(
        screen.getByTestId("finish-workout-suggestion-finish")
      );
      await settle();
      expect(mockNavigator.routes.map(({ name }) => name)).toEqual(["summary"]);
      expect(backend.session("s1")?.finished_at).not.toBeNull();
    });

    it("finishes only once on repeated taps of Finish", async () => {
      await startApp({
        exercises: [{ name: "Squat", sets: [null] }],
        id: "s1",
      });
      await openExercise("Squat");
      await trackSet(1);

      const finish = screen.getByTestId("finish-workout-suggestion-finish");
      await fireEvent.press(finish);
      await fireEvent.press(finish);
      await settle();
      expect(mockNavigator.routes.map(({ name }) => name)).toEqual(["summary"]);

      expect(fakePublicApi.count(FINISH)).toBe(1);
    });

    it("opens the Summary when a retried finish lands on a finished session", async () => {
      await startApp({
        exercises: [{ name: "Squat", sets: [null] }],
        id: "s1",
      });
      await openExercise("Squat");
      await trackSet(1);

      // The finish is applied, but its answer is lost on the way back.
      fakePublicApi.failNext(FINISH, "lost");
      await fireEvent.press(
        screen.getByTestId("finish-workout-suggestion-finish")
      );
      await settle();
      expect(Alert.alert).toHaveBeenCalledTimes(1);
      expect(backend.session("s1")?.finished_at).not.toBeNull();

      // The retry answers `already_finished`, a success.
      await fireEvent.press(
        screen.getByTestId("finish-workout-suggestion-finish")
      );
      await settle();

      expect(mockNavigator.routes.map(({ name }) => name)).toEqual(["summary"]);
      expect(fakePublicApi.count(FINISH)).toBe(2);
      expect(Alert.alert).toHaveBeenCalledTimes(1);
    });

    it("keeps the session active and lets the user retry when finishing fails", async () => {
      await startApp({
        exercises: [{ name: "Squat", sets: [null] }],
        id: "s1",
      });
      await openExercise("Squat");
      await trackSet(1);

      fakePublicApi.failNext(FINISH, { status: 500 });
      await fireEvent.press(
        screen.getByTestId("finish-workout-suggestion-finish")
      );
      await settle();

      expect(Alert.alert).toHaveBeenCalledTimes(1);
      expect(backend.session("s1")?.finished_at).toBeNull();
      expect(mockNavigator.routes.map(({ name }) => name).at(-1)).toBe(
        "exercise"
      );
      expect(isSuggestionShown()).toBe(true);

      await fireEvent.press(
        screen.getByTestId("finish-workout-suggestion-finish")
      );
      await settle();
      expect(mockNavigator.routes.map(({ name }) => name)).toEqual(["summary"]);
    });

    it("never suggests for a session without exercises", async () => {
      await startApp({ exercises: [], id: "s1" });

      await addExercise();

      expect(backend.exercises).toHaveLength(1);
      expect(isSuggestionShown()).toBe(false);

      // Tracking a set of the added exercise completes the session.
      await openExercise("Lunge");
      await fireEvent.press(focused().getByText("Add Set"));
      await trackSet(1);

      expect(isSuggestionShown()).toBe(true);
      expect(mockPresentations.count).toBe(1);
    });

    it("never suggests while an exercise has no sets", async () => {
      await startApp({
        exercises: [
          { name: "Squat", sets: [null] },
          { name: "Bench Press", sets: [] },
        ],
        id: "s1",
      });
      await openExercise("Squat");

      await trackSet(1);

      expect(isSuggestionShown()).toBe(false);

      // Tracking a set of the empty exercise completes the session.
      await back();
      await openExercise("Bench Press");
      await fireEvent.press(focused().getByText("Add Set"));
      await trackSet(1);

      expect(isSuggestionShown()).toBe(true);
      expect(mockPresentations.count).toBe(1);
    });

    it("suggests once for fast duplicate saves of the last set", async () => {
      await startApp({
        exercises: [{ name: "Squat", sets: [10, null] }],
        id: "s1",
      });
      await openExercise("Squat");

      // A double tap on a slow connection: the second save is sent before the
      // first one is answered.
      const resume = fakePublicApi.pause(LOG_SET);
      const logSet = focused().getByTestId("log-set-button-2");
      await fireEvent.press(logSet);
      await fireEvent.press(logSet);
      await until(() => fakePublicApi.count(LOG_SET) === 2);
      await act(() => resume());
      await settle();

      expect(isSuggestionShown()).toBe(true);
      expect(mockPresentations.count).toBe(1);
      expect(screen.getAllByTestId("finish-suggestion")).toHaveLength(1);
    });

    it("never suggests when reopening an incomplete or fully tracked session", async () => {
      await startApp(
        { exercises: [{ name: "Squat", sets: [10, null] }], id: "s1" },
        { exercises: [{ name: "Squat", sets: [10, 10] }], id: "s2" }
      );
      await openExercise("Squat");
      await back();
      await openSession("s1");
      expect(isSuggestionShown()).toBe(false);

      await openSession("s2");
      await openExercise("Squat");

      expect(isSuggestionShown()).toBe(false);
      expect(mockPresentations.count).toBe(0);
    });

    it("does not suggest again after reopening the suggested session", async () => {
      await startApp({
        exercises: [{ name: "Squat", sets: [null] }],
        id: "s1",
      });
      await openExercise("Squat");
      await trackSet(1);
      expect(isSuggestionShown()).toBe(true);

      // Leaves the session without answering, then comes back to it.
      await act(() => mockNavigator.set([]));
      await openSession("s1");
      expect(isSuggestionShown()).toBe(false);

      await openExercise("Squat");
      await fireEvent.press(focused().getByText("Add Set"));
      await trackSet(2);

      expect(isSuggestionShown()).toBe(false);
      expect(mockPresentations.count).toBe(1);
    });

    it("never suggests for a session that is already finished", async () => {
      await startApp({
        exercises: [{ name: "Squat", sets: [10, null] }],
        finished: true,
        id: "s1",
      });
      expect(focused().queryByTestId("finish-workout-button")).toBeNull();
      await openExercise("Squat");

      expect(focused().queryByText("Add Set")).toBeNull();
      // Its sets can't change (the API refuses, 409 `session_finished`), so
      // a set not logged offers no ✓ (FIT-938).
      expect(focused().queryByTestId("log-set-button-2")).toBeNull();
      expect(focused().getByTestId("set-reps-input-2").props.editable).toBe(
        false
      );
      expect(isSuggestionShown()).toBe(false);
      expect(mockPresentations.count).toBe(0);
    });

    it("suggests separately for another workout session", async () => {
      await startApp(
        { exercises: [{ name: "Squat", sets: [null] }], id: "s1" },
        { exercises: [{ name: "Deadlift", sets: [null] }], id: "s2" }
      );
      await openExercise("Squat");
      await trackSet(1);
      await keepTraining();

      await openSession("s2");
      await openExercise("Deadlift");
      await trackSet(1);

      expect(isSuggestionShown()).toBe(true);
      expect(mockPresentations.count).toBe(2);
    });

    // A set added with Add Set lives on the phone until it's logged, yet the
    // Workout Session's progress, Finish and the suggestion count it (FIT-1290).
    describe.each([
      {
        addSet: "Add Set",
        allLogged: "1/1",
        allLoggedDone: "1 of 1 exercises done",
        blankOpen: "1/2",
        blankOpenDone: "0 of 1 exercises done",
        finish: "Finish workout?",
        language: "English",
        locales: ["en-US"],
        oneUnlogged: "1 planned set isn't logged.",
        twoLogged: "2/2",
      },
      {
        addSet: "Додати підхід",
        allLogged: "1/1",
        allLoggedDone: "Виконано 1 з 1 вправи",
        blankOpen: "1/2",
        blankOpenDone: "Виконано 0 з 1 вправи",
        finish: "Завершити тренування?",
        language: "Ukrainian",
        locales: ["uk-UA"],
        oneUnlogged: "1 запланований підхід не записано.",
        twoLogged: "2/2",
      },
    ])(
      "with an added set still to log, in $language",
      ({
        addSet,
        allLogged,
        allLoggedDone,
        blankOpen,
        blankOpenDone,
        finish,
        locales,
        oneUnlogged,
        twoLogged,
      }) => {
        const addBlankSet = async () => {
          await fireEvent.press(focused().getByText(addSet));
          await settle();
        };

        const pressFinish = async () => {
          await fireEvent.press(focused().getByTestId("finish-workout-button"));
          await settle();
        };

        const finishQuestions = () =>
          jest
            .mocked(Alert.alert)
            .mock.calls.filter(([title]) => title === finish)
            .map(([, message]) => message);

        beforeEach(() => {
          setDeviceLanguages(locales);
        });

        it("counts it in the session's sets and Exercises done", async () => {
          await startApp({
            exercises: [{ name: "Squat", sets: [10] }],
            id: "s1",
          });
          expect(focused().getByText(allLogged)).toBeTruthy();
          expect(focused().getByText(allLoggedDone)).toBeTruthy();

          await addBlankSet();

          expect(focused().getByText(blankOpen)).toBeTruthy();
          expect(focused().getByText(blankOpenDone)).toBeTruthy();
          // Nothing is sent for it.
          expect(fakePublicApi.count(ADD_SET)).toBe(0);
        });

        it("asks before finishing, naming it among the unlogged sets", async () => {
          await startApp({
            exercises: [{ name: "Squat", sets: [10] }],
            id: "s1",
          });
          await openExercise("Squat");
          await addBlankSet();
          await back();

          await pressFinish();

          expect(finishQuestions()).toEqual([oneUnlogged]);
          expect(fakePublicApi.count(FINISH)).toBe(0);
        });

        it("finishes without asking once it's removed", async () => {
          await startApp({
            exercises: [{ name: "Squat", sets: [10] }],
            id: "s1",
          });
          await addBlankSet();
          await fireEvent.press(focused().getByTestId("set-row-2-full-swipe"));
          await settle();
          expect(focused().getByText(allLogged)).toBeTruthy();
          // Removing it suggests nothing.
          expect(isSuggestionShown()).toBe(false);

          await pressFinish();

          expect(finishQuestions()).toEqual([]);
          expect(fakePublicApi.count(FINISH)).toBe(1);
        });

        it("waits to suggest finishing until every added set is logged", async () => {
          await startApp({
            exercises: [
              { name: "Squat", sets: [10] },
              { name: "Bench Press", sets: [] },
            ],
            id: "s1",
          });
          await openExercise("Bench Press");
          await addBlankSet();
          await addBlankSet();
          await addBlankSet();

          // Every set the server has is logged, but two added ones aren't.
          await trackSet(1);
          expect(isSuggestionShown()).toBe(false);
          await trackSet(2);
          expect(isSuggestionShown()).toBe(false);

          await trackSet(3);

          expect(fakePublicApi.count(ADD_SET)).toBe(3);
          expect(isSuggestionShown()).toBe(true);
          expect(mockPresentations.count).toBe(1);
        });

        it("counts it once when logged, also while the session's read is held", async () => {
          await startApp({
            exercises: [{ name: "Squat", sets: [10] }],
            id: "s1",
          });
          await addBlankSet();
          expect(focused().getByText(blankOpen)).toBeTruthy();

          const resume = fakePublicApi.pause(READ_SESSION);
          await fireEvent.press(focused().getByTestId("log-set-button-2"));
          await until(() => fakePublicApi.count(ADD_SET) === 1);
          await until(() => focused().queryByText(twoLogged) !== null);

          // The logged set, not it and its blank stand-in both.
          expect(focused().getByText(allLoggedDone)).toBeTruthy();
          expect(focused().queryByText("2/3")).toBeNull();

          await act(() => resume());
          await settle();

          expect(focused().getByText(twoLogged)).toBeTruthy();
          expect(focused().getByText(allLoggedDone)).toBeTruthy();
          expect(isSuggestionShown()).toBe(true);
          expect(mockPresentations.count).toBe(1);
        });

        it("asks about the planned sets only once it's logged, also while the read is held", async () => {
          await startApp({
            exercises: [
              { name: "Squat", sets: [10] },
              { name: "Bench Press", sets: [null] },
            ],
            id: "s1",
          });
          // The Squat's Add Set comes first.
          await fireEvent.press(focused().getAllByText(addSet)[0]);
          await settle();

          const resume = fakePublicApi.pause(READ_SESSION);
          await fireEvent.press(focused().getByTestId("log-set-button-2"));
          await until(() => fakePublicApi.count(ADD_SET) === 1);
          await until(() => focused().queryByText("2/3") !== null);

          await fireEvent.press(focused().getByTestId("finish-workout-button"));
          await until(() => finishQuestions().length > 0);

          // The Bench Press's set, not the logged one as well.
          expect(finishQuestions()).toEqual([oneUnlogged]);

          await act(() => resume());
          await settle();
          expect(fakePublicApi.count(FINISH)).toBe(0);
        });
      }
    );
  }
);

describe("starting a workout from Home", () => {
  const PLAN = {
    id: "plan-1",
    is_active: true,
    name: "Strength",
    routines: [
      {
        exercises: [{ sets: 2, slug: "squat" }],
        id: "w1",
        name: "Leg Day",
      },
      {
        exercises: [{ sets: 1, slug: "bench-press" }],
        id: "w2",
        name: "Push Day",
      },
    ],
  };

  const startApp = async () => {
    backend.seedPlan(structuredClone(PLAN));
    await renderApp();
    await act(() => mockNavigator.set([toRoute("/")]));
    await settle();
  };

  /** Start on Leg Day's card, the carousel's first. */
  const startWorkout = async () => {
    await fireEvent.press(
      await focused().findByRole("button", { name: "Start Leg Day" })
    );
    await settle();
  };

  const sessionsOf = (routineId: string) =>
    backend.sessions.filter((session) => session.routine_id === routineId);

  it("starts the Next Routine and opens its session with the Plan's sets", async () => {
    await startApp();

    await startWorkout();

    expect(
      fakePublicApi.requests.findLast(({ route }) => route === START)
    ).toMatchObject({
      body: { routine_id: "w1" },
      route: START,
    });
    const [started] = sessionsOf("w1");
    expect(mockNavigator.routes.at(-1)).toMatchObject({
      name: "plan-session",
      params: { sessionId: started?.id, routineId: "w1" },
    });
    await expect(focused().findByText("Squat")).resolves.toBeTruthy();
  });

  it("resumes the Routine's open session instead of starting another", async () => {
    await startApp();
    // Started elsewhere (Arnold, another device) after Home was read.
    backend.sessions.push({
      finished_at: null,
      id: "open-1",
      plan_id: "plan-1",
      started_at: "2026-10-08T09:00:00.000Z",
      routine_id: "w1",
      routineName: "Leg Day",
    });

    await startWorkout();

    expect(sessionsOf("w1").map(({ id }) => id)).toEqual(["open-1"]);
    expect(mockNavigator.routes.at(-1)).toMatchObject({
      name: "plan-session",
      params: { sessionId: "open-1" },
    });
  });

  /** Push Day's open Workout Session, one Bench Press set to log. */
  const seedPushDayOpen = () => {
    backend.seed({
      exercises: [{ name: "Bench Press", sets: [null] }],
      id: "open-2",
    });
    Object.assign(backend.session("open-2") ?? {}, {
      routine_id: "w2",
      routineName: "Push Day",
    });
  };

  /** The Routine screen's Start, disabled under "Finish or discard Push Day first". */
  const isStartBlocked = () =>
    focused().getByRole("button", { name: "Start Workout" }).props
      .accessibilityState.disabled === true &&
    focused().queryByText("Finish or discard Push Day first") !== null;

  it("asks the API on another card's Start, alerts its 409, and continues from the open card", async () => {
    seedPushDayOpen();
    await startApp();

    await startWorkout();
    expect(fakePublicApi.count(START)).toBe(1);
    expect(Alert.alert).toHaveBeenCalledWith(
      "Couldn't start workout",
      "Finish or discard Push Day first",
      expect.anything()
    );
    expect(sessionsOf("w1")).toEqual([]);

    await fireEvent.press(
      focused().getByRole("button", { name: "Continue Push Day" })
    );
    await settle();

    expect(mockNavigator.routes.at(-1)).toMatchObject({
      name: "plan-session",
      params: { sessionId: "open-2", routineId: "w2" },
    });
  });

  it("says to finish or discard the other Routine first on a 409 from Start", async () => {
    await startApp();
    // Another Workout started elsewhere (MCP, another device) after Home was read.
    seedPushDayOpen();

    await startWorkout();

    expect(fakePublicApi.count(START)).toBe(1);
    expect(Alert.alert).toHaveBeenCalledWith(
      "Couldn't start workout",
      "Finish or discard Push Day first",
      expect.anything()
    );
    expect(sessionsOf("w1")).toEqual([]);
    expect(mockNavigator.routes.map(({ name }) => name)).toEqual(["home"]);
  });

  it("blocks Start on the Routine screen too, and finishing the other Routine unblocks both", async () => {
    seedPushDayOpen();
    await startApp();

    await fireEvent.press(
      focused().getByRole("button", {
        name: /^Leg Day, 1 exercise, 60 minutes/u,
      })
    );
    await settle();
    expect(mockNavigator.routes.at(-1)?.name).toBe("routine");
    expect(isStartBlocked()).toBe(true);

    // Continue Push Day replaces the Routine screen with its session.
    await fireEvent.press(
      focused().getByRole("button", { name: "Continue Push Day" })
    );
    await settle();
    expect(mockNavigator.routes.map(({ name }) => name)).toEqual([
      "home",
      "plan-session",
    ]);
    await fireEvent.press(await focused().findByText("Bench Press"));
    await settle();
    await fireEvent.press(focused().getByTestId("log-set-button-1"));
    await settle();
    await fireEvent.press(
      screen.getByTestId("finish-workout-suggestion-finish")
    );
    await settle();
    expect(backend.session("open-2")?.finished_at).not.toBeNull();
    expect(mockNavigator.routes.map(({ name }) => name)).toEqual([
      "home",
      "summary",
    ]);

    // Back on Home, Leg Day's Routine screen starts again.
    await act(() => mockNavigator.dismiss());
    await settle();
    await fireEvent.press(
      focused().getByRole("button", {
        name: /^Leg Day, 1 exercise, 60 minutes/u,
      })
    );
    await settle();
    expect(
      focused().queryByText("Finish or discard Push Day first")
    ).toBeNull();
    await fireEvent.press(
      focused().getByRole("button", { name: "Start Workout" })
    );
    await settle();
    expect(sessionsOf("w1")).toHaveLength(1);
    expect(mockNavigator.routes.at(-1)).toMatchObject({
      name: "plan-session",
      params: { routineId: "w1" },
    });
  });

  it("logs the started session's sets and finishes it, rotating the Routine to the end of the Plan", async () => {
    await startApp();
    await startWorkout();

    await fireEvent.press(await focused().findByText("Squat"));
    await settle();

    const logFive = async (order: number) => {
      await fireEvent.changeText(
        focused().getByTestId(`set-reps-input-${order}`),
        "5"
      );
      await fireEvent.press(focused().getByTestId(`log-set-button-${order}`));
      await settle();
    };

    await logFive(1);
    await logFive(2);
    const [started] = sessionsOf("w1");
    expect(
      backend.sets
        .filter(({ logged_at }) => logged_at !== null)
        .map(({ reps_completed }) => reps_completed)
    ).toEqual([5, 5]);

    await fireEvent.press(
      screen.getByTestId("finish-workout-suggestion-finish")
    );
    await settle();

    expect(mockNavigator.routes.map(({ name }) => name)).toEqual([
      "home",
      "summary",
    ]);
    expect(started?.finished_at).not.toBeNull();
    expect(backend.plans[0]?.routines.map(({ id }) => id)).toEqual([
      "w2",
      "w1",
    ]);
  });

  it("says how long to wait when logging a set or finishing is rate limited", async () => {
    await startApp();
    await startWorkout();
    await fireEvent.press(await focused().findByText("Squat"));
    await settle();

    fakePublicApi.failNext(LOG_SET, { retryAfterSeconds: 7, status: 429 });
    await fireEvent.press(focused().getByTestId("log-set-button-1"));
    await settle();
    expect(
      focused().getByText("Too many requests. Try again in 7 s.")
    ).toBeTruthy();

    await fireEvent.press(focused().getByTestId("log-set-button-1"));
    await settle();
    await fireEvent.press(focused().getByTestId("log-set-button-2"));
    await settle();
    fakePublicApi.failNext(FINISH, { retryAfterSeconds: 9, status: 429 });
    await fireEvent.press(
      screen.getByTestId("finish-workout-suggestion-finish")
    );
    await settle();

    expect(Alert.alert).toHaveBeenCalledWith(
      "Couldn't finish workout",
      "Too many requests: please try again in 9 s."
    );
    expect(captureException).not.toHaveBeenCalled();
    expect(sessionsOf("w1")[0]?.finished_at).toBeNull();
  });

  it("shows an error and stays on Home when starting fails", async () => {
    await startApp();

    fakePublicApi.failNext(START, "network");
    await startWorkout();

    expect(Alert.alert).toHaveBeenCalledWith(
      "Couldn't start workout",
      "Check your connection and try again."
    );
    expect(backend.sessions).toEqual([]);
    expect(mockNavigator.routes.map(({ name }) => name)).toEqual(["home"]);
  });

  it("says how long to wait when starting is rate limited", async () => {
    await startApp();

    fakePublicApi.failNext(START, { retryAfterSeconds: 12, status: 429 });
    await startWorkout();

    expect(Alert.alert).toHaveBeenCalledWith(
      "Couldn't start workout",
      "Too many requests: please try again in 12 s."
    );
    expect(backend.sessions).toEqual([]);
  });
});

describe("the Plan Update after finishing a Workout Session opened from Home", () => {
  const PLAN = {
    id: "plan-1",
    is_active: true,
    name: "Strength",
    routines: [
      {
        exercises: [{ sets: 2, slug: "squat" }],
        id: "w1",
        name: "Leg Day",
      },
      {
        exercises: [{ sets: 1, slug: "bench-press" }],
        id: "w2",
        name: "Push Day",
      },
    ],
  };

  const PREVIEW = "GET /v1/workout-sessions/{id}/plan-update";
  const APPLY = "POST /v1/workout-sessions/{id}/plan-update";
  const SESSION = "played-1";

  const UPDATE = { name: "Update plan" } as const;
  const RETRY = { name: "Retry" } as const;
  const KEEP = { name: "Keep plan as is" } as const;

  const APPLY_ERROR =
    "Couldn't update your plan. Check your connection and try again.";

  /** What the sheet would say about the added Squat set, were it offered. */
  const ADDED_SET_LINE = /Add 1 set to Squat/u;
  const ADDED_EXERCISE_LINE = "Add Walking Lunge · 12×20\u00A0kg";
  // Unknown to the Library: the slug's name.
  const UNRESOLVED_LINE = "Add Farmer carry · 1×40\u00A0kg";

  const eventProperties = {
    plan_id: "plan-1",
    routine_id: "w1",
    workout_session_id: SESSION,
  };

  let nextSet = 0;

  /** A logged set; `planned` when copied from the Plan (it has targets). */
  const loggedSet = (
    exerciseId: string,
    order: number,
    reps: number,
    weight: number,
    planned: boolean
  ) => {
    nextSet += 1;
    backend.sets.push({
      id: `${exerciseId}-s${nextSet}`,
      logged_at: "2026-10-08T10:30:00.000Z",
      order,
      reps_completed: reps,
      reps_recommended: planned ? 10 : null,
      rest_recommended: planned ? 90 : null,
      weight_completed: weight,
      weight_recommended: planned ? 0 : null,
      workout_session_exercise_id: exerciseId,
    });
  };

  /**
   * An open Workout Session of Leg Day with both planned Squat sets logged
   * and, with `changed`, a third Squat set, a Walking Lunge and a Farmer
   * carry added (as the session screen adds them), each logged.
   */
  const seedPlayedSession = ({ changed }: { changed: boolean }) => {
    backend.sessions.push({
      finished_at: null,
      id: SESSION,
      plan_id: "plan-1",
      started_at: "2026-10-08T10:00:00.000Z",
      routine_id: "w1",
      routineName: "Leg Day",
    });

    const exercise = (id: string, slug: string, order: number) =>
      backend.exercises.push({
        exercise_slug: slug,
        id,
        order,
        workout_session_id: SESSION,
      });

    exercise("played-squat", "squat", 1);
    loggedSet("played-squat", 1, 5, 100, true);
    loggedSet("played-squat", 2, 5, 100, true);

    if (changed) {
      loggedSet("played-squat", 3, 5, 100, false);
      exercise("played-lunge", "lunge", 2);
      loggedSet("played-lunge", 1, 12, 20, false);
      exercise("played-carry", "farmer-carry", 3);
      loggedSet("played-carry", 1, 1, 40, false);
    }
  };

  const startApp = async ({ changed = true } = {}) => {
    nextSet = 0;
    serveExercises([
      ...LIBRARY.filter(({ slug }) => slug !== "lunge"),
      fakeExercise("lunge", { name: "Walking Lunge" }),
    ]);
    backend.seedPlan(structuredClone(PLAN));
    seedPlayedSession({ changed });
    await renderApp();
    await act(() => mockNavigator.set([toRoute("/")]));
    await settle();
  };

  /** Opens the Workout Session over Home (the tab has no Finish) and finishes it. */
  const finishFromSession = async () => {
    await act(() =>
      mockNavigator.push(`/plans/plan-1/routines/w1/sessions/${SESSION}`)
    );
    await settle();
    await fireEvent.press(
      await focused().findByRole("button", { name: "Finish" })
    );
    await settle();
  };

  const legDay = () =>
    backend.plans[0]?.routines.find(({ id }) => id === "w1")?.exercises;

  /** Leg Day's Squat sets in the Plan, with their ids and targets. */
  const squatPlanSets = () =>
    backend.nestedPlan(backend.plans[0]).routines.find(({ id }) => id === "w1")
      ?.exercises[0]?.sets;

  const isSheetShown = () => screen.queryByText("Update your plan?") !== null;

  afterEach(async () => {
    await act(() => closePlanUpdatePrompt(SESSION));
  });

  it("goes straight to the Summary when the Workout Session changed nothing", async () => {
    await startApp({ changed: false });

    await finishFromSession();

    expect(fakePublicApi.count(PREVIEW)).toBe(1);
    expect(isSheetShown()).toBe(false);
    expect(mockNavigator.routes.map(({ name }) => name)).toEqual([
      "home",
      "summary",
    ]);
    // The finish itself, and no Plan Update event.
    expect(sentAnalytics.events()).toEqual([
      {
        name: "Workout Completed",
        properties: { plan_id: "plan-1", routine_id: "w1" },
      },
    ]);
  });

  it("asks with the Exercise changes only, by their Library names, after the finish", async () => {
    await startApp();

    await finishFromSession();

    expect(backend.session(SESSION)?.finished_at).not.toBeNull();
    expect(
      screen.getByText("Save today's changes to Leg Day in Strength.")
    ).toBeTruthy();

    for (const line of [ADDED_EXERCISE_LINE, UNRESOLVED_LINE]) {
      expect(screen.getByText(line)).toBeTruthy();
    }

    // The Squat's added set isn't offered next to them.
    expect(screen.queryByText(ADDED_SET_LINE)).toBeNull();

    // Asked, not answered: still on the session under the sheet.
    expect(mockNavigator.routes.map(({ name }) => name)).toEqual([
      "home",
      "plan-session",
    ]);
    expect(sentAnalytics.events()).toContainEqual({
      name: "Plan Update Suggested",
      properties: {
        add_exercise: 2,
        remove_exercise: 0,
        replace_exercise: 0,
        ...eventProperties,
      },
    });
  });

  it("goes straight to the Summary after a set added on the exercise screen, logged", async () => {
    await startApp({ changed: false });
    const squatBefore = structuredClone(squatPlanSets());
    await act(() =>
      mockNavigator.push(
        `/plans/plan-1/routines/w1/sessions/${SESSION}/exercises/played-squat`
      )
    );
    await settle();
    await fireEvent.press(focused().getByText("Add Set"));
    await fireEvent.changeText(
      focused().getByTestId("set-weight-input-3"),
      "100"
    );
    await fireEvent.changeText(focused().getByTestId("set-reps-input-3"), "5");
    await fireEvent.press(focused().getByTestId("log-set-button-3"));
    await settle();
    expect(
      fakePublicApi.count("POST /v1/workout-session-exercises/{id}/sets")
    ).toBe(1);
    await act(() => mockNavigator.dismiss());
    await settle();

    await finishFromSession();

    expect(fakePublicApi.count(PREVIEW)).toBe(1);
    expect(isSheetShown()).toBe(false);
    expect(mockNavigator.routes.map(({ name }) => name)).toEqual([
      "home",
      "summary",
    ]);
    expect(sentAnalytics.events().map(({ name }) => name)).not.toContain(
      "Plan Update Suggested"
    );
    expect(fakePublicApi.count(APPLY)).toBe(0);
    expect(squatPlanSets()).toEqual(squatBefore);
  });

  it("goes straight to the Summary after an added set, in Ukrainian", async () => {
    setDeviceLanguages(["uk-UA"]);
    await startApp({ changed: false });
    const squatBefore = structuredClone(squatPlanSets());
    // A third Squat set, unplanned and logged
    loggedSet("played-squat", 3, 5, 100, false);

    await act(() =>
      mockNavigator.push(`/plans/plan-1/routines/w1/sessions/${SESSION}`)
    );
    await settle();
    await fireEvent.press(
      await focused().findByRole("button", { name: "Завершити" })
    );
    await settle();

    expect(fakePublicApi.count(PREVIEW)).toBe(1);
    expect(screen.queryByText("Оновити план?")).toBeNull();
    expect(mockNavigator.routes.at(-1)?.name).toBe("summary");
    expect(fakePublicApi.count(APPLY)).toBe(0);
    expect(squatPlanSets()).toEqual(squatBefore);
  });

  it("shows the weights in the User's unit", async () => {
    backend.seedProfile(FAKE_USER_ID, { measurement_system: "us" });
    await startApp();

    await finishFromSession();

    expect(screen.getByText("Add Walking Lunge · 12×20\u00A0lbs")).toBeTruthy();
  });

  it("applies the Exercise changes, leaving the Squat's Plan sets alone, and opens the Summary on Update plan", async () => {
    await startApp();
    await finishFromSession();
    const squatBefore = structuredClone(squatPlanSets());

    await fireEvent.press(screen.getByRole("button", UPDATE));
    await settle();

    expect(fakePublicApi.count(APPLY)).toBe(1);
    // The app asks for Exercise changes alone: neither request opts in to
    // set removals.
    expect(
      fakePublicApi.requests
        .filter(({ route }) => route === PREVIEW || route === APPLY)
        .map(({ query }) => query)
    ).toEqual([{}, {}]);
    expect(squatPlanSets()).toEqual(squatBefore);
    expect(legDay()).toMatchObject([
      {
        sets: [
          { reps_recommended: 10, rest_recommended: 90, weight_recommended: 0 },
          { reps_recommended: 10, rest_recommended: 90, weight_recommended: 0 },
        ],
        slug: "squat",
      },
      {
        sets: [
          {
            reps_recommended: 12,
            rest_recommended: 90,
            weight_recommended: 20,
          },
        ],
        slug: "lunge",
      },
      {
        sets: [
          { reps_recommended: 1, rest_recommended: 90, weight_recommended: 40 },
        ],
        slug: "farmer-carry",
      },
    ]);
    expect(isSheetShown()).toBe(false);
    expect(mockNavigator.routes.map(({ name }) => name)).toEqual([
      "home",
      "summary",
    ]);
    expect(sentAnalytics.events()).toContainEqual({
      name: "Plan Update Accepted",
      properties: eventProperties,
    });
  });

  it("leaves the Plan as it was on Keep plan as is", async () => {
    await startApp();
    await finishFromSession();
    const before = structuredClone(legDay());

    await fireEvent.press(screen.getByRole("button", KEEP));
    await settle();

    expect(fakePublicApi.count(APPLY)).toBe(0);
    expect(legDay()).toEqual(before);
    expect(mockNavigator.routes.map(({ name }) => name)).toEqual([
      "home",
      "summary",
    ]);
    expect(sentAnalytics.events()).toContainEqual({
      name: "Plan Update Declined",
      properties: eventProperties,
    });
    expect(sentAnalytics.events()).not.toContainEqual(
      expect.objectContaining({ name: "Plan Update Accepted" })
    );
  });

  it("keeps the sheet with Retry when the apply fails, and applies once on Retry", async () => {
    await startApp();
    await finishFromSession();
    const before = structuredClone(legDay());

    fakePublicApi.failNext(APPLY, { status: 500 });
    await fireEvent.press(screen.getByRole("button", UPDATE));
    await settle();

    expect(screen.getByText(APPLY_ERROR)).toBeTruthy();
    expect(legDay()).toEqual(before);
    expect(mockNavigator.routes.map(({ name }) => name)).toEqual([
      "home",
      "plan-session",
    ]);
    expect(sentAnalytics.events()).not.toContainEqual(
      expect.objectContaining({ name: "Plan Update Accepted" })
    );

    await fireEvent.press(screen.getByRole("button", RETRY));
    await settle();

    expect(fakePublicApi.count(APPLY)).toBe(2);
    expect(legDay()?.map(({ slug }) => slug)).toEqual([
      "squat",
      "lunge",
      "farmer-carry",
    ]);
    expect(mockNavigator.routes.map(({ name }) => name)).toEqual([
      "home",
      "summary",
    ]);
    expect(sentAnalytics.events()).toContainEqual({
      name: "Plan Update Accepted",
      properties: eventProperties,
    });
  });

  it("says how long to wait when the apply is rate limited, unreported", async () => {
    await startApp();
    await finishFromSession();

    fakePublicApi.failNext(APPLY, { retryAfterSeconds: 8, status: 429 });
    await fireEvent.press(screen.getByRole("button", UPDATE));
    await settle();

    expect(
      screen.getByText("Too many requests. Try again in 8 s.")
    ).toBeTruthy();
    expect(screen.queryByText(APPLY_ERROR)).toBeNull();
    expect(captureException).not.toHaveBeenCalled();
    expect(screen.getByRole("button", RETRY)).toBeTruthy();
    expect(mockNavigator.routes.map(({ name }) => name)).toEqual([
      "home",
      "plan-session",
    ]);
  });

  it("applies once when the first apply's answer was lost", async () => {
    await startApp();
    await finishFromSession();

    fakePublicApi.failNext(APPLY, "lost");
    await fireEvent.press(screen.getByRole("button", UPDATE));
    await settle();
    await fireEvent.press(screen.getByRole("button", RETRY));
    await settle();

    expect(legDay()?.map(({ slug }) => slug)).toEqual([
      "squat",
      "lunge",
      "farmer-carry",
    ]);
    expect(legDay()?.[0]?.sets).toHaveLength(2);
    expect(mockNavigator.routes.at(-1)?.name).toBe("summary");
  });

  it("reports a failed preview and opens the Summary without asking", async () => {
    await startApp();

    fakePublicApi.failNext(PREVIEW, "network");
    await finishFromSession();

    expect(isSheetShown()).toBe(false);
    expect(captureException).toHaveBeenCalled();
    expect(mockNavigator.routes.map(({ name }) => name)).toEqual([
      "home",
      "summary",
    ]);
    // The finish itself, and no Plan Update event.
    expect(sentAnalytics.events()).toEqual([
      {
        name: "Workout Completed",
        properties: { plan_id: "plan-1", routine_id: "w1" },
      },
    ]);
  });

  describe("with a removed set", () => {
    const LUNGE_LINE = "Add Walking Lunge · 12×20\u00A0kg";

    /** What the sheet would say about the removed Squat set, were it offered. */
    const REMOVED_SET_LINE = /Remove 1 set from Back Squat/u;

    /**
     * Leg Day's Squat with three planned sets, the second one removed, and,
     * with `lunge`, a Walking Lunge added.
     */
    const startWithRemovedSet = async ({ lunge = false } = {}) => {
      nextSet = 0;
      serveExercises([
        fakeExercise("squat", {
          name: "Back Squat",
          translations: { uk: { name: "Присідання зі штангою" } },
        }),
        fakeExercise("lunge", {
          name: "Walking Lunge",
          translations: { uk: { name: "Випади" } },
        }),
      ]);
      backend.seedPlan({
        id: "plan-1",
        is_active: true,
        name: "Strength",
        routines: [
          {
            exercises: [
              {
                sets: [
                  {
                    reps_recommended: 8,
                    rest_recommended: 90,
                    weight_recommended: 60,
                  },
                  {
                    reps_recommended: 10,
                    rest_recommended: 90,
                    weight_recommended: 40,
                  },
                  {
                    reps_recommended: 12,
                    rest_recommended: 90,
                    weight_recommended: 62.5,
                  },
                ],
                slug: "squat",
              },
            ],
            id: "w1",
            name: "Leg Day",
          },
        ],
      });
      seedPlayedSession({ changed: false });
      // The second logged set is the Plan's third: the one between is gone.
      backend.sets[1].order = 3;

      if (lunge) {
        backend.exercises.push({
          exercise_slug: "lunge",
          id: "played-lunge",
          order: 2,
          workout_session_id: SESSION,
        });
        loggedSet("played-lunge", 1, 12, 20, false);
      }

      await renderApp();
      await act(() => mockNavigator.set([toRoute("/")]));
      await settle();
    };

    const squatTargets = () =>
      backend
        .nestedPlan(backend.plans[0])
        .routines[0].exercises[0].sets.map((set) => [
          set.reps_recommended,
          set.weight_recommended,
        ]);

    const ALL_TARGETS = [
      [8, 60],
      [10, 40],
      [12, 62.5],
    ];

    it("goes straight to the Summary, the Plan's sets left alone", async () => {
      await startWithRemovedSet();

      await finishFromSession();

      expect(fakePublicApi.count(PREVIEW)).toBe(1);
      expect(isSheetShown()).toBe(false);
      expect(mockNavigator.routes.map(({ name }) => name)).toEqual([
        "home",
        "summary",
      ]);
      // The finish itself, and no Plan Update event.
      expect(sentAnalytics.events()).toEqual([
        {
          name: "Workout Completed",
          properties: { plan_id: "plan-1", routine_id: "w1" },
        },
      ]);
      expect(squatTargets()).toEqual(ALL_TARGETS);
    });

    it("asks with the added Exercise only, and leaves the Squat's Plan sets alone on Update plan", async () => {
      await startWithRemovedSet({ lunge: true });

      await finishFromSession();

      expect(screen.getByText(LUNGE_LINE)).toBeTruthy();
      expect(screen.queryByText(REMOVED_SET_LINE)).toBeNull();
      expect(sentAnalytics.events()).toContainEqual({
        name: "Plan Update Suggested",
        properties: {
          add_exercise: 1,
          remove_exercise: 0,
          replace_exercise: 0,
          ...eventProperties,
        },
      });

      await fireEvent.press(screen.getByRole("button", UPDATE));
      await settle();

      expect(squatTargets()).toEqual(ALL_TARGETS);
      expect(legDay()?.map(({ slug }) => slug)).toEqual(["squat", "lunge"]);
      expect(isSheetShown()).toBe(false);
      expect(mockNavigator.routes.at(-1)?.name).toBe("summary");
    });

    describe("in Ukrainian", () => {
      beforeEach(() => {
        setDeviceLanguages(["uk-UA"]);
      });

      const finishInUkrainian = async () => {
        await act(() =>
          mockNavigator.push(`/plans/plan-1/routines/w1/sessions/${SESSION}`)
        );
        await settle();
        await fireEvent.press(
          await focused().findByRole("button", { name: "Завершити" })
        );
        await settle();
      };

      it("goes straight to the Summary", async () => {
        await startWithRemovedSet();

        await finishInUkrainian();

        expect(screen.queryByText("Оновити план?")).toBeNull();
        expect(mockNavigator.routes.at(-1)?.name).toBe("summary");
        expect(squatTargets()).toEqual(ALL_TARGETS);
      });

      it("asks with the added Exercise only, and leaves the Squat's Plan sets alone", async () => {
        await startWithRemovedSet({ lunge: true });

        await finishInUkrainian();

        expect(
          screen.getByText("Додати «Випади» · 12×20\u00A0кг")
        ).toBeTruthy();
        expect(
          screen.queryByText(/Видалити 1 підхід із «Присідання зі штангою»/u)
        ).toBeNull();

        await fireEvent.press(
          screen.getByRole("button", { name: "Оновити план" })
        );
        await settle();

        expect(squatTargets()).toEqual(ALL_TARGETS);
        expect(legDay()?.map(({ slug }) => slug)).toEqual(["squat", "lunge"]);
      });
    });
  });
});
