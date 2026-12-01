/**
 * The Workout Summary on a Ukrainian device: the real screen under the root
 * layout's language sync, with the Workout Session read answering a seeded
 * session and the fake Library naming the Exercises. The History tab's
 * Ukrainian coverage is in `history-screen.test.tsx`.
 */
import { setDeviceConventions } from "@fitme/i18n";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";
import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react-native";
import type { ReactNode } from "react";

import WorkoutSessionSummaryScreen from "~/app/workout-sessions/[workoutSessionId]/summary";
import type { WorkoutSession } from "~/hooks/queries/workout-sessions";
import { i18n } from "~/lib/i18n";
import {
  setDevice24HourClock,
  setDeviceLanguages,
} from "~/test-utils/device-locales";
import { fakeExercise, serveExercises } from "~/test-utils/fake-exercises";
import { InAppLanguage } from "~/test-utils/in-app-language";
import { createTestQueryClient, settle } from "~/test-utils/query-client";

const mockSessions: { current: WorkoutSession[] } = { current: [] };

// The Summary's route params: the celebration unless a test says otherwise.
const mockParams: { current: Record<string, string> } = { current: {} };

// History's read, which the Summary takes its Personal records from: only the
// fields it reads.
const mockHistory: {
  current:
    | {
        sessions: {
          id: string;
          personal_records: {
            exercise_slug: string;
            kind: "reps" | "weight";
            reps: number;
            weight: number;
          }[];
        }[];
        weightUnit: "kg" | "lbs";
      }
    | undefined;
} = { current: undefined };

jest.mock("expo-router", () => ({
  Link: ({ children }: { children: ReactNode }) => children,
  Stack: {
    Screen: ({ options }: { options: { title?: string } }) => {
      const { Text } =
        jest.requireActual<typeof import("react-native")>("react-native");

      return options.title ? <Text>{options.title}</Text> : null;
    },
  },
  useLocalSearchParams: () => mockParams.current,
  useRouter: () => ({
    back: jest.fn(),
    canGoBack: () => true,
    navigate: jest.fn(),
    push: jest.fn(),
    replace: jest.fn(),
  }),
}));

jest.mock("~/hooks/queries/workout-sessions", () => ({
  useWorkoutSessionHistoryQuery: () => ({ data: mockHistory.current }),
  useWorkoutSessionQuery: () => ({ data: mockSessions.current[0] }),
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }),
}));

jest.mock("~/components/exercises/exercise-image", () => () => null);

// The body diagram reads theme colors uniwind has no stylesheet for in Jest.
jest.mock("~/components/muscle-map", () => ({
  MuscleMapBack: () => null,
  MuscleMapFront: () => null,
}));

jest.mock("~/components/symbol-image", () => ({ SymbolImage: () => null }));

jest.mock("~/components/ui/button", () =>
  jest.requireActual("~/test-utils/button-stub")
);

// Wednesday 21 October 2026, 18:05 local time.
const startedAt = new Date(2026, 9, 21, 18, 5);

/** An Exercise with one logged set per `[reps, weight]`. */
const exercise = (
  slug: string,
  order: number,
  sets: [number, number][]
): WorkoutSession["exercises"][number] => ({
  exercise_slug: slug,
  id: `wse-${slug}`,
  order,
  previous_sets: [],
  sets: sets.map(([reps, weight], index) => ({
    id: `set-${slug}-${index}`,
    logged_at: startedAt.toISOString(),
    note: null,
    order: index + 1,
    reps_completed: reps,
    reps_recommended: reps,
    rest_recommended: 60,
    weight_completed: weight,
    weight_recommended: weight,
  })),
});

const session = (
  id: string,
  start: Date,
  minutes: number,
  exercises: WorkoutSession["exercises"]
): WorkoutSession => {
  const finishedAt = new Date(start.getTime() + minutes * 60_000);

  return {
    exercises,
    finished_at: finishedAt.toISOString(),
    id,
    personal_records: [],
    plan: null,
    started_at: start.toISOString(),
    status: "finished",
    weight_unit: "kg",
    workout: null,
  };
};

// 3 Exercises, 5 sets and 1,370 kg, for 1 h 5 min.
const longSession = session("session-1", startedAt, 65, [
  exercise("bench-press", 1, [
    [10, 50],
    [10, 50],
  ]),
  exercise("push-up", 2, [
    [8, 20],
    [8, 20],
  ]),
  exercise("dip", 3, [[5, 10]]),
]);

// `1 370 кілограмів`, with Ukrainian's no-break space between thousands.
const LONG_SESSION_VOLUME = /^Обсяг: 1\s370 кілограмів$/u;

// The Summary's first render loads its whole module graph, which can take
// more than Jest's default 5 s on a busy machine.
jest.setTimeout(30_000);

let queryClient = createTestQueryClient();

const mount = async (children: ReactNode) => {
  queryClient = createTestQueryClient();
  await render(
    <QueryClientProvider client={queryClient}>
      <InAppLanguage>{children}</InAppLanguage>
    </QueryClientProvider>
  );
  await settle(queryClient);
};

beforeEach(() => {
  mockParams.current = { celebrate: "true", workoutSessionId: "session-1" };
  mockSessions.current = [longSession];
  mockHistory.current = undefined;
  serveExercises([
    fakeExercise("bench-press", {
      name: "Bench Press",
      translations: { uk: { name: "Жим лежачи" } },
    }),
  ]);
  setDeviceLanguages(["uk-UA"]);
  setDevice24HourClock(true);
});

// The language sync leaves the App language and region where a test put them.
afterEach(async () => {
  await i18n.changeLanguage("en");
  setDeviceConventions(i18n, { region: "US", uses24hourClock: false });
});

describe("the Workout Summary in Ukrainian", () => {
  it("shows its stats with their units and plural forms", async () => {
    await mount(<WorkoutSessionSummaryScreen />);

    expect(screen.getByText("ср, 21 жовт. 2026 р.")).toBeTruthy();
    expect(screen.getByText("Тренування завершено!")).toBeTruthy();
    // Its Workout is gone: History's untitled-Workout name.
    expect(screen.getByText("Тренування")).toBeTruthy();
    expect(screen.getByLabelText("Тривалість: 1 год 5 хв")).toBeTruthy();
    expect(screen.getByLabelText(LONG_SESSION_VOLUME)).toBeTruthy();
    expect(screen.getByLabelText("Вправи: 3 вправи")).toBeTruthy();
    expect(screen.getByLabelText("Підходи: 5 підходів")).toBeTruthy();
    // The Exercise rows name their Exercises in the App language.
    expect(screen.getByText("Жим лежачи")).toBeTruthy();
    expect(screen.getByLabelText("Жим лежачи, 2 підходи")).toBeTruthy();
    expect(screen.getByText("Продовжити")).toBeTruthy();
  });

  it("reads a row's Personal record the way History's row does", async () => {
    mockHistory.current = {
      sessions: [
        {
          id: "session-1",
          personal_records: [
            {
              exercise_slug: "bench-press",
              kind: "weight",
              reps: 10,
              weight: 50,
            },
          ],
        },
      ],
      weightUnit: "kg",
    };
    await mount(<WorkoutSessionSummaryScreen />);

    expect(
      screen.getByLabelText(
        "Жим лежачи, 2 підходи. Особистий рекорд: Жим лежачи, 50 кілограмів × 10 повторень"
      )
    ).toBeTruthy();
    // A row without one reads as before.
    expect(screen.getByLabelText("Push up, 2 підходи")).toBeTruthy();
  });
});
