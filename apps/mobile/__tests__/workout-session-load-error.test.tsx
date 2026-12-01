/**
 * The load error of a Workout Session's three screens (FIT-966): the Workout
 * Session screen, the Workout Session Exercise screen and the Workout Summary
 * show a failed read with nothing to show as Figma's error look (a warning
 * symbol, a title, a line and Try Again), the line replaced by the wait when
 * rate limited, in English and Ukrainian.
 *
 * Mounts the real screens on the fake Public API under the root layout's
 * language sync; the SwiftUI-backed primitives are swapped for stand-ins.
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { QueryClientProvider } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react-native";
import type { ReactNode } from "react";

import WorkoutSessionExerciseScreen from "~/app/plans/[planId]/workouts/[workoutId]/sessions/[sessionId]/exercises/[exerciseId]/index";
import WorkoutSessionSummaryScreen from "~/app/workout-sessions/[workoutSessionId]/summary";
import WorkoutSessionScreen from "~/components/workout-sessions/workout-session-screen";
import { i18n } from "~/lib/i18n";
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

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }),
}));

jest.mock("react-native-keyboard-controller", () => {
  const { ScrollView } =
    jest.requireActual<typeof import("react-native")>("react-native");

  return { KeyboardAwareScrollView: ScrollView };
});

jest.mock("~/components/exercises/exercise-image", () => () => null);

// A symbol shows as a view naming it: the error's warning symbol.
jest.mock("~/components/symbol-image", () => {
  const { View } =
    jest.requireActual<typeof import("react-native")>("react-native");

  return {
    SymbolImage: ({ name }: { name: string }) => (
      <View testID={`symbol:${name}`} />
    ),
  };
});

// The body diagram reads theme colors uniwind has no stylesheet for in Jest.
jest.mock("~/components/muscle-map", () => ({
  MuscleMapBack: () => null,
  MuscleMapFront: () => null,
}));

jest.mock("~/components/workout-sessions/rest-timer", () => () => null);

jest.mock("~/components/ui/button", () =>
  jest.requireActual("~/test-utils/button-stub")
);

jest.mock("~/components/ui/dialog", () =>
  jest.requireActual("~/test-utils/dialog-stub")
);

jest.mock("~/components/ui/dropdown-menu", () =>
  jest.requireActual("~/test-utils/dropdown-menu-stub")
);

const READ = "GET /v1/workout-sessions/{id}";
const WARNING = "symbol:exclamationmark.triangle";

// The session's one Exercise, which each screen names once read.
const BENCH_PRESS = /Bench Press/u;

// Each test mounts a whole screen and steps through several requests.
jest.setTimeout(30_000);

let queryClient: QueryClient;

const mount = async (children: ReactNode) => {
  queryClient = createTestQueryClient();
  await render(
    <QueryClientProvider client={queryClient}>
      <InAppLanguage>{children}</InAppLanguage>
    </QueryClientProvider>
  );
  await settle(queryClient);
};

interface ScreenCase {
  mountScreen: () => Promise<void>;
  name: string;
  /** The error's title, per language. */
  title: Record<"en" | "uk", string>;
}

const WORKOUT_TITLE = {
  en: "Couldn't Load Workout",
  uk: "Не вдалося завантажити тренування",
};

const SCREENS: ScreenCase[] = [
  {
    mountScreen: () => mount(<WorkoutSessionScreen sessionId="s1" />),
    name: "the Workout Session screen",
    title: WORKOUT_TITLE,
  },
  {
    mountScreen: () => {
      mockParams.current = {
        exerciseId: "s1-e1",
        planId: "plan-1",
        sessionId: "s1",
        workoutId: "workout-1",
      };

      return mount(<WorkoutSessionExerciseScreen />);
    },
    name: "the Workout Session Exercise screen",
    title: {
      en: "Couldn't Load Exercise",
      uk: "Не вдалося завантажити вправу",
    },
  },
  {
    mountScreen: () => {
      mockParams.current = { workoutSessionId: "s1" };

      return mount(<WorkoutSessionSummaryScreen />);
    },
    name: "the Workout Summary",
    title: WORKOUT_TITLE,
  },
];

const LANGUAGES = [
  {
    device: "en-US",
    language: "en" as const,
    line: "Check your connection and try again.",
    tryAgain: "Try Again",
    wait: "Too many requests: please try again in 12 s.",
  },
  {
    device: "uk-UA",
    language: "uk" as const,
    line: "Перевірте з’єднання і спробуйте ще раз.",
    tryAgain: "Спробувати ще раз",
    wait: "Забагато запитів: спробуйте ще раз через 12 с.",
  },
];

beforeEach(async () => {
  backend.reset();
  storage.clearAll();
  resetStubRouter();
  backend.seedProfile(FAKE_USER_ID);
  serveExercises([fakeExercise("bench-press", { name: "Bench Press" })]);
  backend.seed({
    exercises: [{ name: "Bench Press", sets: [10] }],
    finished: true,
    id: "s1",
    workoutId: "workout-1",
  });
  const set = backend.sets.find((candidate) => candidate.id === "s1-e1-s1");

  if (set) {
    set.weight_completed = 60;
    set.weight_recommended = 60;
  }

  await i18n.changeLanguage("en");
});

describe.each(LANGUAGES)(
  "in $language",
  ({ device, language, line, tryAgain, wait }) => {
    beforeEach(() => {
      setDeviceLanguages([device]);
    });

    describe.each(SCREENS)("$name", ({ mountScreen, title }) => {
      it("shows the warning, its title and the line, and Try Again reads it again", async () => {
        fakePublicApi.failNext(READ, { status: 500 });
        await mountScreen();

        expect(screen.getByTestId(WARNING)).toBeTruthy();
        expect(screen.getByText(title[language])).toBeTruthy();
        expect(screen.getByText(line)).toBeTruthy();
        expect(fakePublicApi.count(READ)).toBe(1);

        await fireEvent.press(screen.getByRole("button", { name: tryAgain }));
        await settle(queryClient);

        expect(fakePublicApi.count(READ)).toBe(2);
        expect(screen.queryByText(title[language])).toBeNull();
        expect(screen.getAllByText(BENCH_PRESS).length).toBeGreaterThan(0);
      });

      it("shows the wait instead of the line when rate limited", async () => {
        fakePublicApi.failNext(READ, { retryAfterSeconds: 12, status: 429 });
        await mountScreen();

        expect(screen.getByText(title[language])).toBeTruthy();
        expect(screen.getByText(wait)).toBeTruthy();
        expect(screen.queryByText(line)).toBeNull();
      });
    });
  }
);
