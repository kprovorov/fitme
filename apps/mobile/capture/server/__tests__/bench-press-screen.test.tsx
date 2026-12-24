/**
 * The bench press Scene on the real Workout Session Exercise screen, over the
 * Scene's own rows in the fake Public API: every element its expectation
 * names shows (the Exercise tabs, the bench press's selected), first as the
 * app opens and then once the Scene's flow has logged its set through the
 * row's Log button with the clock held as the Scene's hold holds it, and
 * none of what it must not show does. In English and Ukrainian.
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
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react-native";

import WorkoutSessionExerciseScreen from "~/app/plans/[planId]/routines/[routineId]/sessions/[sessionId]/exercises/[exerciseId]/index";
import { advanceHeldClock, holdClock, startClockAt } from "~/capture/app/clock";
import type { ExpectedElement, SceneExpectation } from "~/capture/server/scene";
import { LOGGED_BY_FLOW, scene } from "~/capture/server/scenes/bench-press";
import { storage } from "~/lib/mmkv";
import {
  benchPressContent,
  benchPressExercises,
  benchPressSnapshot,
} from "~/test-utils/bench-press-content";
import { setDeviceLanguages } from "~/test-utils/device-locales";
import { serveExercises } from "~/test-utils/fake-exercises";
import {
  backend,
  FAKE_PUBLIC_API_URL,
  fakePublicApi,
} from "~/test-utils/fake-public-api";
import { InAppLanguage } from "~/test-utils/in-app-language";
import { createTestQueryClient, settle } from "~/test-utils/query-client";
import { resetStubRouter } from "~/test-utils/router-stub";

const mockParams: { current: Record<string, string> } = { current: {} };

jest.mock("expo-router", () => {
  const stub = jest.requireActual<typeof import("~/test-utils/router-stub")>(
    "~/test-utils/router-stub"
  );

  return {
    Stack: { Screen: stub.StackScreenStub },
    useIsFocused: () => true,
    useLocalSearchParams: () => stub.useStubParams(mockParams.current),
    useNavigation: () => ({ getState: () => ({ index: 0, routes: [{}] }) }),
    usePreventRemove: stub.usePreventRemoveStub,
    useRouter: () => ({ ...stub.stubRouter, canGoBack: () => true }),
  };
});

// The real Clerk SDK opens a MessagePort at import that keeps Jest alive.
jest.mock("~/lib/clerk", () => ({
  getCurrentUserId: jest.requireActual<
    typeof import("~/test-utils/signed-in-user")
  >("~/test-utils/signed-in-user").getCurrentUserId,
}));

jest.mock("@sentry/react-native", () => ({ captureException: jest.fn() }));

jest.mock("react-native-reanimated", () => {
  const { View } =
    jest.requireActual<typeof import("react-native")>("react-native");

  const transition = { duration: () => {} };

  return {
    __esModule: true,
    default: { View },
    FadeIn: transition,
    FadeInDown: transition,
    FadeOut: transition,
    FadeOutDown: transition,
    useReducedMotion: () => false,
  };
});

// The toasts' root view: the real module's bindings fail against Reanimated's
// stand-in above.
jest.mock("react-native-gesture-handler", () =>
  jest.requireActual("~/test-utils/gesture-handler-stub")
);

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }),
}));

jest.mock("react-native-keyboard-controller", () => {
  const { ScrollView } =
    jest.requireActual<typeof import("react-native")>("react-native");

  return { KeyboardAwareScrollView: ScrollView };
});

jest.mock("~/components/exercises/exercise-image", () => () => null);

jest.mock("~/components/symbol-image", () => ({ SymbolImage: () => null }));

jest.mock("~/components/ui/button", () =>
  jest.requireActual("~/test-utils/button-stub")
);

jest.mock("~/components/ui/dialog", () =>
  jest.requireActual("~/test-utils/dialog-stub")
);

jest.mock("~/components/ui/dropdown-menu", () =>
  jest.requireActual("~/test-utils/dropdown-menu-stub")
);

// Each test mounts the whole screen and logs a set.
jest.setTimeout(30_000);

const LOG_ROUTE = "PATCH /v1/workout-session-sets/{id}";

/** The Workout Session Exercise screen's route, read for its params. */
const ROUTE =
  /^\/plans\/(?<planId>[^/]+)\/routines\/(?<routineId>[^/]+)\/sessions\/(?<sessionId>[^/]+)\/exercises\/(?<exerciseId>[^/]+)$/u;

let queryClient: QueryClient;

/** Prepares the Scene over the fake Public API's rows, as the server does. */
const prepare = (appLanguage: "en" | "uk") => {
  const snapshot = benchPressSnapshot();

  return scene.prepare({
    backend,
    capture: { appLanguage, folder: "en-US" },
    content: benchPressContent,
    library: () => snapshot,
    origin: FAKE_PUBLIC_API_URL,
    serveConversation: () => {
      throw new Error("The bench press Scene replays no Conversation");
    },
    serveExercises,
    serveLibrary: () => {
      serveExercises(benchPressExercises());
    },
  });
};

/** What an element reads as: its accessibility label, or its text. */
const labelOf = (element: { readonly props: object }) => {
  const { accessibilityLabel, children } = element.props as {
    accessibilityLabel?: string;
    children?: unknown;
  };

  return (
    accessibilityLabel ??
    [children]
      .flat()
      .filter((child) => typeof child === "string")
      .join("")
  );
};

/** The elements showing `item`, inside its `within` element when it has one. */
const shown = (item: ExpectedElement, expectation: SceneExpectation) => {
  const container = expectation.visible.find(({ id }) => id === item.within);

  const scope =
    container?.testId === undefined
      ? screen
      : within(screen.getByTestId(container.testId));

  if (item.testId !== undefined) {
    return scope
      .queryAllByTestId(item.testId)
      .filter(
        (element) => item.label === undefined || labelOf(element) === item.label
      );
  }

  const label = item.label ?? "";

  return [...scope.queryAllByLabelText(label), ...scope.queryAllByText(label)];
};

const expectShown = (
  items: readonly ExpectedElement[],
  expectation: SceneExpectation
) => {
  for (const item of items) {
    expect({ id: item.id, shown: shown(item, expectation).length > 0 }).toEqual(
      { id: item.id, shown: true }
    );
  }
};

beforeEach(() => {
  // As the fixture server does before a Scene: nothing of the last one.
  backend.reset();
  storage.clearAll();
  resetStubRouter();
});

afterEach(() => {
  // The Scene's clock was the test's: the next test's starts afresh.
  startClockAt(Date.now());
});

describe.each(["en", "uk"] as const)(
  "the bench press Scene in %s",
  (appLanguage) => {
    it("shows every row's state, the rest's time left and none of the other states", async () => {
      setDeviceLanguages([appLanguage === "en" ? "en-US" : "uk-UA"]);
      const { expect: expectation, startup } = prepare(appLanguage);

      if (expectation === undefined || startup.clockHold === null) {
        throw new Error("The Scene expects a screen and holds its clock");
      }

      const route = ROUTE.exec(startup.route)?.groups ?? {};
      mockParams.current = {
        exerciseId: route.exerciseId ?? "",
        planId: route.planId ?? "",
        routineId: route.routineId ?? "",
        sessionId: route.sessionId ?? "",
      };

      startClockAt(Date.parse(startup.now));
      queryClient = createTestQueryClient();
      await render(
        <QueryClientProvider client={queryClient}>
          <InAppLanguage>
            <WorkoutSessionExerciseScreen />
          </InAppLanguage>
        </QueryClientProvider>
      );
      await settle(queryClient);

      // As the app opens: everything but what the flow brings on screen,
      // the bench press's tab at one more set logged, the logged set's ✓,
      // the next set's Log button and the rest.
      const byFlow = new Set([
        "tab-1",
        `logged-${LOGGED_BY_FLOW}`,
        `current-${LOGGED_BY_FLOW + 1}`,
        "rest",
      ]);

      expectShown(
        expectation.visible.filter(({ id }) => !byFlow.has(id)),
        expectation
      );

      // The flow logs its set with the row's own Log button; the clock holds
      // as its write is answered, then moves on by the Scene's seconds.
      const resume = fakePublicApi.pause(LOG_ROUTE);

      const logButton = expectation.absent?.find(
        ({ testId }) => testId === "log-set-button-2"
      );

      await fireEvent.press(screen.getByTestId(logButton?.testId ?? ""));
      holdClock();
      resume();
      await settle(queryClient);
      advanceHeldClock(startup.clockHold.advanceSeconds * 1000);

      const rest = expectation.visible.find(({ id }) => id === "rest");
      await waitFor(() => {
        expect(screen.getByLabelText(rest?.label ?? "")).toBeTruthy();
      });

      // The write the hold waited for is the one the row sent.
      expect(
        fakePublicApi.requests.some(
          ({ path, route: sent }) =>
            sent === LOG_ROUTE && path === startup.clockHold?.after.path
        )
      ).toBe(true);

      expectShown(expectation.visible, expectation);

      // The bench press's tab is the selected one, and only it.
      const tabs = expectation.visible.filter(({ id }) =>
        id.startsWith("tab-")
      );

      expect(
        tabs.map((tab) => ({
          id: tab.id,
          selected: screen.getByLabelText(tab.label ?? "").props
            .accessibilityState?.selected,
        }))
      ).toEqual(
        tabs.map((tab) => ({ id: tab.id, selected: tab.id === "tab-1" }))
      );

      for (const item of expectation.absent ?? []) {
        expect({ id: item.id, shown: shown(item, expectation).length }).toEqual(
          { id: item.id, shown: 0 }
        );
      }
    });
  }
);
