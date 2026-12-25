import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react-native";
import type { ReactElement } from "react";

import type { ShownExercise } from "~/hooks/queries/library";
import type { WorkoutExercise, WorkoutSet } from "~/hooks/queries/workouts";
import { createTestQueryClient } from "~/test-utils/query-client";

import WorkoutExerciseCard from "../workout-exercise-card";

const mockPush = jest.fn();

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockPush }),
}));

// The real Clerk SDK (reached through the set rows' saves) opens a
// MessagePort at import that keeps Jest alive.
jest.mock("~/lib/clerk", () => ({
  getCurrentUserId: jest.requireActual<
    typeof import("~/test-utils/signed-in-user")
  >("~/test-utils/signed-in-user").getCurrentUserId,
}));

jest.mock("~/components/exercises/exercise-image", () => () => null);

jest.mock("~/components/symbol-image", () => ({ SymbolImage: () => null }));

jest.mock("~/components/ui/button", () =>
  jest.requireActual("~/test-utils/button-stub")
);

jest.mock("~/components/ui/dropdown-menu", () => ({
  DropdownMenu: ({
    accessibilityLabel,
    items,
  }: {
    accessibilityLabel: string;
    items: { label: string }[];
  }) => {
    const { Text } =
      jest.requireActual<typeof import("react-native")>("react-native");

    return (
      <Text>{`${accessibilityLabel}: ${items.map((item) => item.label).join(", ")}`}</Text>
    );
  },
}));

const BENCH: ShownExercise = {
  isResolved: true,
  muscle_groups: ["chest"],
  name: "Bench Press",
  slug: "bench-press",
  thumbnail_url: null,
  video_url: null,
};

// The header reads the name, then the muscle groups.
const BENCH_PRESS = /^Bench Press/u;
const MENU = /^More options/u;

const set = (order: number): WorkoutSet => ({
  id: `set-${order}`,
  logged_at: null,
  note: null,
  order,
  reps_completed: null,
  reps_recommended: 12,
  rest_recommended: 90,
  weight_completed: null,
  weight_recommended: 45,
});

const WORKOUT_EXERCISE: WorkoutExercise = {
  exercise_slug: "bench-press",
  id: "workout-exercise-1",
  order: 1,
  previous_sets: [],
  sets: [set(1), set(2)],
};

const renderCard = (element: ReactElement) =>
  render(
    <QueryClientProvider client={createTestQueryClient()}>
      {element}
    </QueryClientProvider>
  );

beforeEach(() => {
  mockPush.mockClear();
});

describe("WorkoutExerciseCard", () => {
  it("opens the Exercise of an open Workout, with its menu and Add Set", async () => {
    await renderCard(
      <WorkoutExerciseCard
        exercise={BENCH}
        onDelete={jest.fn()}
        onReplace={jest.fn()}
        planId="plan-1"
        readOnly={false}
        routineId="routine-1"
        workoutId="workout-1"
        weightUnit="kg"
        workoutExercise={WORKOUT_EXERCISE}
      />
    );

    expect(
      screen.getByText("More options for Bench Press: Replace, Remove")
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add Set" })).toBeTruthy();
    // Each set is a row to log, its target beside it.
    expect(screen.getAllByText("12×45kg")).toHaveLength(2);

    await fireEvent.press(screen.getByRole("button", { name: BENCH_PRESS }));
    expect(mockPush).toHaveBeenCalledWith(
      "/plans/plan-1/routines/routine-1/workouts/workout-1/exercises/workout-exercise-1"
    );
  });

  it("has no menu or Add Set once finished, and opens nothing without its Routine", async () => {
    await renderCard(
      <WorkoutExerciseCard
        exercise={BENCH}
        planId={null}
        readOnly
        routineId={null}
        workoutId="workout-1"
        weightUnit="kg"
        workoutExercise={WORKOUT_EXERCISE}
      />
    );

    expect(screen.queryByText(MENU)).toBeNull();
    expect(screen.queryByRole("button", { name: "Add Set" })).toBeNull();
    expect(screen.queryByRole("button", { name: BENCH_PRESS })).toBeNull();
    await fireEvent.press(screen.getByText("Bench Press"));
    expect(mockPush).not.toHaveBeenCalled();
  });
});
