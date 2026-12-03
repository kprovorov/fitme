import { ApiError } from "@fitme/api-client";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";
import * as Sentry from "@sentry/react-native";
import { QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react-native";
import type * as React from "react";
import { Alert } from "react-native";

import { PlanUpdateSheetHost } from "~/components/workout-sessions/plan-update-sheet";
import { closePlanUpdatePrompt } from "~/hooks/plan-update-prompt";
import { i18n } from "~/lib/i18n";
import { celebrationHref } from "~/lib/workout-summary";
import { setDeviceLanguages } from "~/test-utils/device-locales";
import { sentAnalytics } from "~/test-utils/fake-analytics";
import { fakeExercise, serveExercises } from "~/test-utils/fake-exercises";
import { createTestQueryClient } from "~/test-utils/query-client";

import { useFinishWorkoutSession } from "../finish-workout-session";

/** The celebration: the app's own Finish opens it. */
const SUMMARY_HREF = celebrationHref("session-1");

const mockReplace = jest.fn();
const mockDismiss = jest.fn();

const mockNavigationState: {
  index: number;
  routes: { params?: object }[];
} = { index: 0, routes: [{}] };

const mockFinishRpc =
  jest.fn<(variables: { sessionId: string }) => Promise<unknown>>();

const mockFetchSession = jest.fn<() => Promise<unknown>>();

const mockPlanUpdate =
  jest.fn<
    (sessionId: string, options: { apply: boolean }) => Promise<unknown>
  >();

const mockDiscard = jest.fn();

jest.mock("expo-router", () => ({
  useNavigation: () => ({ getState: () => mockNavigationState }),
  useRouter: () => ({ dismiss: mockDismiss, replace: mockReplace }),
}));

jest.mock("@sentry/react-native", () => ({ captureException: jest.fn() }));

jest.mock("~/components/ui/dialog", () =>
  jest.requireActual("~/test-utils/dialog-stub")
);

jest.mock("~/components/ui/button", () =>
  jest.requireActual("~/test-utils/button-stub")
);

jest.mock("~/components/symbol-image", () => ({ SymbolImage: () => null }));

// Who started a finish: the fake Public API's User unless a test signs
// someone else in.
jest.mock("~/lib/clerk", () => ({
  getCurrentUserId: jest.requireActual<
    typeof import("~/test-utils/signed-in-user")
  >("~/test-utils/signed-in-user").getCurrentUserId,
}));

// Keeps the real mutation key, react-query wiring and seeding, swapping only
// the network call.
jest.mock("~/hooks/queries/workout-sessions", () => {
  const { createMutation, createQuery } =
    jest.requireActual<typeof import("react-query-kit")>("react-query-kit");

  const { rememberWriteStarter, seedWriteAnswer } = jest.requireActual<
    typeof import("~/lib/write-answers")
  >("~/lib/write-answers");

  const {
    discardingFilters,
    FINISH_WORKOUT_SESSION_MUTATION_KEY,
    finishingFilters,
  } = jest.requireActual<typeof import("~/hooks/queries/workout-sessions")>(
    "~/hooks/queries/workout-sessions"
  );

  return {
    discardingFilters,
    finishingFilters,
    FINISH_WORKOUT_SESSION_MUTATION_KEY,
    fetchPlanUpdate: (sessionId: string) =>
      mockPlanUpdate(sessionId, { apply: false }),
    OPEN_WORKOUT_SESSION_QUERY_KEY: ["open-workout-session"],
    seedWorkoutSession: (
      client: import("@tanstack/react-query").QueryClient,
      starter: import("~/lib/write-answers").WriteStarter | undefined,
      session: { id: string },
      alsoInvalidate: import("@tanstack/react-query").InvalidateQueryFilters[]
    ) =>
      seedWriteAnswer(client, starter, {
        alsoInvalidate,
        answer: session,
        queryKey: ["workout-session", { sessionId: session.id }],
      }),
    useApplyPlanUpdateMutation: createMutation({
      mutationFn: ({ sessionId }: { sessionId: string }) =>
        mockPlanUpdate(sessionId, { apply: true }),
    }),
    useFinishWorkoutSessionMutation: createMutation({
      mutationFn: async (variables: { sessionId: string }) => ({
        alreadyFinished: false,
        session: await mockFinishRpc(variables),
      }),
      mutationKey: FINISH_WORKOUT_SESSION_MUTATION_KEY,
      onMutate: (
        { sessionId }: { sessionId: string },
        { client }: { client: import("@tanstack/react-query").QueryClient }
      ) => rememberWriteStarter(client, [["workout-session", { sessionId }]]),
    }),
    useWorkoutSessionQuery: createQuery({
      fetcher: () => mockFetchSession(),
      queryKey: ["workout-session"],
    }),
  };
});

const deferred = () => Promise.withResolvers<unknown>();

const setup = async (screensAboveSession = 0) => {
  const queryClient = createTestQueryClient();

  // The sheet's host sits in the root layout, next to every screen.
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      {children}
      <PlanUpdateSheetHost />
    </QueryClientProvider>
  );

  // Two screens of the same session, e.g. the session and an exercise.
  const { result } = await renderHook(
    () => ({
      exercise: useFinishWorkoutSession("session-1", { screensAboveSession }),
      session: useFinishWorkoutSession("session-1"),
    }),
    { wrapper }
  );

  // Waits until no finish is running, then lets react-query's last
  // notification (a 0 ms timer) re-render the hooks inside act.
  const settled = async () => {
    await waitFor(() => expect(queryClient.isMutating()).toBe(0));
    await act(
      () =>
        new Promise((resolve) => {
          setTimeout(resolve, 0);
        })
    );
    expect([
      result.current.session.isFinishing,
      result.current.exercise.isFinishing,
    ]).toEqual([false, false]);
  };

  return { queryClient, result, settled };
};

const NO_CHANGES = {
  changes: [],
  plan: null,
  routine: null,
  weight_unit: "kg",
};

/**
 * Sets added to an Exercise that stays, and Plan sets removed: never part of
 * a Plan Update, as an API rolled back could still answer them.
 */
const ADD_SETS = {
  exercise_slug: "squat",
  kind: "add_sets",
  sets: [{ reps: 5, weight: 100 }],
};

const SET_REMOVALS = [
  { exercise_slug: "bench-press", sets: [{ reps: 10, weight: 40 }] },
];

/** Exercise changes, next to set changes the sheet never lists. */
const CHANGES = {
  changes: [
    {
      exercise_slug: "dumbbell-press",
      kind: "replace_exercise",
      replaced_exercise_slug: "bench-press",
      sets: [
        { reps: 8, weight: 30 },
        { reps: 8, weight: 30 },
        { reps: 6, weight: 30 },
      ],
    },
    ADD_SETS,
    { exercise_slug: "dips", kind: "remove_exercise" },
    {
      exercise_slug: "cable-fly",
      kind: "add_exercise",
      sets: [
        { reps: 12, weight: 15 },
        { reps: 12, weight: 17.5 },
      ],
    },
  ],
  plan: { id: "plan-1", name: "PPL 4-week" },
  routine: { id: "workout-1", name: "Push Day" },
  set_removals: SET_REMOVALS,
  weight_unit: "kg",
};

/** The Library's names for the changes' slugs; dips it doesn't know. */
const LIBRARY = [
  fakeExercise("dumbbell-press", { name: "Dumbbell Press" }),
  fakeExercise("bench-press", { name: "Bench Press" }),
  fakeExercise("squat", { name: "Back Squat" }),
  fakeExercise("cable-fly", { name: "Cable Fly" }),
];

const SUMMARY = SUMMARY_HREF;
const UPDATE = { name: "Update plan" } as const;
const RETRY = { name: "Retry" } as const;
const KEEP = { name: "Keep plan as is" } as const;

describe("useFinishWorkoutSession", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    Object.assign(mockNavigationState, { index: 0, routes: [{}] });
    serveExercises(LIBRARY);
    mockPlanUpdate.mockResolvedValue(NO_CHANGES);
    jest.spyOn(Alert, "alert").mockReturnValue(undefined);
  });

  // A question left open would show in the next test's sheet.
  afterEach(async () => {
    await act(() => closePlanUpdatePrompt("session-1"));
  });

  it("finishes the session and opens its summary", async () => {
    mockFinishRpc.mockResolvedValue({});
    const { result, settled } = await setup();

    await act(() => result.current.session.finish());

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(SUMMARY_HREF));
    await settled();
    expect(mockFinishRpc).toHaveBeenCalledWith({ sessionId: "session-1" });
  });

  it("shows the finished session everywhere at once", async () => {
    const finished = { finished_at: "2026-10-08T10:00:00Z", id: "session-1" };
    mockFinishRpc.mockResolvedValue(finished);
    const { queryClient, result, settled } = await setup();

    await act(() => result.current.session.finish());

    await waitFor(() => expect(mockReplace).toHaveBeenCalled());
    await settled();
    expect(
      queryClient.getQueryData(["workout-session", { sessionId: "session-1" }])
    ).toEqual(finished);
  });

  it("closes the screens above the session screen before the summary", async () => {
    mockFinishRpc.mockResolvedValue({});
    Object.assign(mockNavigationState, {
      index: 2,
      routes: [{}, { params: { sessionId: "session-1" } }, {}],
    });
    const { result, settled } = await setup(1);

    await act(() => result.current.exercise.finish());

    await waitFor(() => expect(mockReplace).toHaveBeenCalled());
    await settled();
    expect(mockDismiss).toHaveBeenCalledWith(1);
    expect(mockDismiss.mock.invocationCallOrder[0]).toBeLessThan(
      mockReplace.mock.invocationCallOrder[0] ?? 0
    );
  });

  it("closes nothing when the session screen is not below", async () => {
    mockFinishRpc.mockResolvedValue({});
    Object.assign(mockNavigationState, {
      index: 1,
      routes: [{ params: {} }, {}],
    });
    const { result, settled } = await setup(1);

    await act(() => result.current.exercise.finish());

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(SUMMARY_HREF));
    await settled();
    expect(mockDismiss).not.toHaveBeenCalled();
  });

  it("never finishes twice while a finish is pending, from any screen", async () => {
    const pending = deferred();
    mockFinishRpc.mockReturnValue(pending.promise);
    const { result, settled } = await setup();

    await act(() => {
      result.current.session.finish();
      result.current.session.finish();
    });
    await waitFor(() => expect(result.current.exercise.isFinishing).toBe(true));
    await act(() => result.current.exercise.finish());

    expect(mockFinishRpc).toHaveBeenCalledTimes(1);
    expect(result.current.session.isFinishing).toBe(true);

    await act(async () => {
      pending.resolve({});
      await pending.promise;
    });
    await settled();
  });

  it("alerts on failure and allows another try", async () => {
    mockFinishRpc.mockRejectedValueOnce(new Error("offline"));
    const { result, settled } = await setup();

    await act(() => result.current.session.finish());

    await waitFor(() => expect(Alert.alert).toHaveBeenCalledTimes(1));
    await settled();
    expect(result.current.session.isFinishing).toBe(false);
    expect(mockReplace).not.toHaveBeenCalled();

    mockFinishRpc.mockResolvedValueOnce({});
    await act(() => result.current.session.finish());

    await waitFor(() => expect(mockReplace).toHaveBeenCalledTimes(1));
    await settled();
    expect(mockFinishRpc).toHaveBeenCalledTimes(2);
  });

  describe("confirmFinish", () => {
    const partlyLogged = {
      exercises: [
        { sets: [{ reps_completed: 8 }, { reps_completed: null }] },
        { sets: [{ reps_completed: null }, { reps_completed: null }] },
      ],
      id: "session-1",
    };

    const pressAlertButton = async (text: string, call = 0) => {
      const buttons = jest.mocked(Alert.alert).mock.calls[call]?.[2];

      const button = buttons?.find((candidate) => candidate.text === text);
      await act(() => button?.onPress?.());
    };

    const setupWith = async (session: unknown) => {
      const setupResult = await setup();
      setupResult.queryClient.setQueryData(
        ["workout-session", { sessionId: "session-1" }],
        session
      );

      return setupResult;
    };

    it("asks before finishing when planned sets are unlogged, and finishes once confirmed", async () => {
      mockFinishRpc.mockResolvedValue({});
      const { result, settled } = await setupWith(partlyLogged);

      await act(() => result.current.session.confirmFinish(mockDiscard));

      await waitFor(() =>
        expect(Alert.alert).toHaveBeenCalledWith(
          "Finish workout?",
          "3 planned sets aren't logged.",
          expect.any(Array),
          expect.any(Object)
        )
      );
      expect(mockFinishRpc).not.toHaveBeenCalled();

      await pressAlertButton("Finish");

      await waitFor(() =>
        expect(mockReplace).toHaveBeenCalledWith(SUMMARY_HREF)
      );
      await settled();
      expect(mockFinishRpc).toHaveBeenCalledTimes(1);
    });

    it("keeps the session going when cancelled", async () => {
      const { result } = await setupWith(partlyLogged);

      await act(() => result.current.session.confirmFinish(mockDiscard));
      await waitFor(() => expect(Alert.alert).toHaveBeenCalled());
      await pressAlertButton("Cancel");

      expect(mockFinishRpc).not.toHaveBeenCalled();
      expect(mockReplace).not.toHaveBeenCalled();
    });

    it("says set, not sets, for a single unlogged set", async () => {
      const { result } = await setupWith({
        exercises: [
          { sets: [{ reps_completed: 8 }, { reps_completed: null }] },
        ],
        id: "session-1",
      });

      await act(() => result.current.session.confirmFinish(mockDiscard));

      await waitFor(() =>
        expect(Alert.alert).toHaveBeenCalledWith(
          "Finish workout?",
          "1 planned set isn't logged.",
          expect.any(Array),
          expect.any(Object)
        )
      );
      await pressAlertButton("Cancel");
    });

    it("finishes without asking when every set is logged", async () => {
      mockFinishRpc.mockResolvedValue({});

      const { result, settled } = await setupWith({
        exercises: [{ sets: [{ reps_completed: 0 }] }],
        id: "session-1",
      });

      await act(() => result.current.session.confirmFinish(mockDiscard));

      await waitFor(() => expect(mockReplace).toHaveBeenCalled());
      await settled();
      expect(Alert.alert).not.toHaveBeenCalled();
    });

    it("asks only once while the question is open", async () => {
      mockFinishRpc.mockResolvedValue({});
      const { result, settled } = await setupWith(partlyLogged);

      await act(() => {
        result.current.session.confirmFinish(mockDiscard);
        result.current.exercise.confirmFinish(mockDiscard);
      });
      await waitFor(() => expect(Alert.alert).toHaveBeenCalled());
      await act(
        () =>
          new Promise((resolve) => {
            setTimeout(resolve, 0);
          })
      );
      expect(Alert.alert).toHaveBeenCalledTimes(1);

      await pressAlertButton("Finish");
      await waitFor(() => expect(mockReplace).toHaveBeenCalled());
      await settled();
      expect(mockFinishRpc).toHaveBeenCalledTimes(1);
    });

    it("doesn't finish when the session can't be read", async () => {
      mockFetchSession.mockRejectedValueOnce(new Error("offline"));
      const { result } = await setup();

      await act(() => result.current.session.confirmFinish(mockDiscard));

      await waitFor(() =>
        expect(Alert.alert).toHaveBeenCalledWith(
          "Couldn't finish workout",
          "Check your connection and try again."
        )
      );
      expect(mockFinishRpc).not.toHaveBeenCalled();
    });

    it("finish skips the question, for the finish suggestion", async () => {
      mockFinishRpc.mockResolvedValue({});
      const { result, settled } = await setupWith(partlyLogged);

      await act(() => result.current.session.finish());

      await waitFor(() => expect(mockReplace).toHaveBeenCalled());
      await settled();
      expect(Alert.alert).not.toHaveBeenCalled();
    });
  });

  describe("update your plan?", () => {
    const finishWithChanges = async (
      how: "confirmFinish" | "finish" = "finish"
    ) => {
      mockFinishRpc.mockResolvedValue({});
      mockPlanUpdate.mockResolvedValueOnce(CHANGES);
      const setupResult = await setup();
      setupResult.queryClient.setQueryData(
        ["workout-session", { sessionId: "session-1" }],
        { exercises: [{ sets: [{ reps_completed: 8 }] }], id: "session-1" }
      );
      await act(() =>
        how === "finish"
          ? setupResult.result.current.session.finish()
          : setupResult.result.current.session.confirmFinish(mockDiscard)
      );
      await screen.findByText("Update your plan?");

      return setupResult;
    };

    it("goes straight to the summary when nothing changed", async () => {
      mockFinishRpc.mockResolvedValue({});
      const { result, settled } = await setup();

      await act(() => result.current.session.finish());

      await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(SUMMARY));
      await settled();
      expect(mockPlanUpdate).toHaveBeenCalledWith("session-1", {
        apply: false,
      });
      expect(screen.queryByText("Update your plan?")).toBeNull();
      // The finish itself, and no Plan Update event.
      expect(sentAnalytics.events()).toEqual([
        { name: "Workout Completed", properties: {} },
      ]);
    });

    it.each([
      ["added sets", { changes: [ADD_SETS] }],
      ["removed Plan sets", { set_removals: SET_REMOVALS }],
      ["both", { changes: [ADD_SETS], set_removals: SET_REMOVALS }],
    ])(
      "goes straight to the summary when the answer holds only %s",
      async (_label, answer) => {
        mockFinishRpc.mockResolvedValue({});
        mockPlanUpdate.mockResolvedValueOnce({
          ...CHANGES,
          changes: [],
          set_removals: [],
          ...answer,
        });
        const { result, settled } = await setup();

        await act(() => result.current.session.finish());

        await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(SUMMARY));
        await settled();
        expect(screen.queryByText("Update your plan?")).toBeNull();
        expect(sentAnalytics.events()).toEqual([
          { name: "Workout Completed", properties: {} },
        ]);
      }
    );

    it("asks after the finish has committed, with one line per Exercise change, Exercises by their Library names", async () => {
      const { settled } = await finishWithChanges();
      await settled();

      expect(
        mockFinishRpc.mock.invocationCallOrder[0] ?? Number.POSITIVE_INFINITY
      ).toBeLessThan(mockPlanUpdate.mock.invocationCallOrder[0] ?? 0);
      expect(
        screen.getByText("Save today's changes to Push Day in PPL 4-week.")
      ).toBeTruthy();
      // The names resolve in one Library lookup.
      await screen.findByText(
        "Replace Bench Press with Dumbbell Press · 8×30, 8×30, 6×30 kg"
      );

      for (const line of [
        "Replace Bench Press with Dumbbell Press · 8×30, 8×30, 6×30 kg",
        // Unknown to the Library: the slug's name.
        "Remove Dips",
        "Add Cable Fly · 12×15, 12×17.5 kg",
      ]) {
        expect(screen.getByText(line)).toBeTruthy();
      }

      // The sets added to the Squat and removed from the Bench Press aren't.
      expect(screen.getByTestId("plan-update-changes").children).toHaveLength(
        3
      );
      expect(screen.queryByText(/set to|sets? from/u)).toBeNull();

      expect(screen.getByRole("button", UPDATE)).toBeTruthy();
      expect(screen.getByRole("button", KEEP)).toBeTruthy();
      expect(mockReplace).not.toHaveBeenCalled();
      expect(screen.getByTestId("native-sheet")).toHaveProp(
        "dismissDisabled",
        true
      );
    });

    it("shows weights in the Plan Update's unit", async () => {
      mockFinishRpc.mockResolvedValue({});
      mockPlanUpdate.mockResolvedValueOnce({
        ...CHANGES,
        weight_unit: "lbs",
      });
      const { result } = await setup();

      await act(() => result.current.session.finish());

      await expect(
        screen.findByText("Add Cable Fly · 12×15, 12×17.5 lbs")
      ).resolves.toBeTruthy();
    });

    it("reports how many Exercise changes of each kind it suggested, and no set counts", async () => {
      await finishWithChanges();

      expect(sentAnalytics.events()).toContainEqual({
        name: "Plan Update Suggested",
        properties: {
          add_exercise: 1,
          plan_id: "plan-1",
          remove_exercise: 1,
          replace_exercise: 1,
          routine_id: "workout-1",
          workout_session_id: "session-1",
        },
      });
    });

    it("labels the sheet, each Exercise change and both buttons for VoiceOver", async () => {
      await finishWithChanges();

      expect(
        screen.getByRole("heading", { name: "Update your plan?" })
      ).toBeTruthy();
      await expect(
        screen.findByLabelText(
          "Replace Bench Press with Dumbbell Press: 8 reps at 30 kilograms, 8 reps at 30 kilograms, 6 reps at 30 kilograms"
        )
      ).resolves.toBeTruthy();
      expect(
        screen.getByLabelText(
          "Add Cable Fly: 12 reps at 15 kilograms, 12 reps at 17.5 kilograms"
        )
      ).toBeTruthy();
      expect(screen.getByLabelText("Remove Dips")).toBeTruthy();
      expect(screen.queryByLabelText(/set to|sets? from/u)).toBeNull();
      expect(screen.getByTestId("plan-update-accept")).toHaveProp(
        "accessibilityHint",
        "Saves these changes to your plan, then shows the workout summary"
      );
      expect(screen.getByTestId("plan-update-decline")).toHaveProp(
        "accessibilityHint",
        "Leaves your plan unchanged and shows the workout summary"
      );
    });

    it("applies the changes once, refetches the Plan and opens the summary on Update plan", async () => {
      const { queryClient } = await finishWithChanges();
      queryClient.setQueryData(["plans"], []);
      queryClient.setQueryData(["plan", { planId: "plan-1" }], {});
      mockPlanUpdate.mockResolvedValueOnce(CHANGES);

      const update = screen.getByRole("button", UPDATE);
      await fireEvent.press(update);
      await fireEvent.press(update);

      await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(SUMMARY));
      expect(mockPlanUpdate).toHaveBeenCalledTimes(2);
      expect(mockPlanUpdate).toHaveBeenLastCalledWith("session-1", {
        apply: true,
      });
      expect(queryClient.getQueryState(["plans"])?.isInvalidated).toBe(true);
      expect(
        queryClient.getQueryState(["plan", { planId: "plan-1" }])?.isInvalidated
      ).toBe(true);
      expect(sentAnalytics.events()).toContainEqual({
        name: "Plan Update Accepted",
        properties: {
          plan_id: "plan-1",
          routine_id: "workout-1",
          workout_session_id: "session-1",
        },
      });
      expect(screen.getByTestId("native-sheet")).toHaveProp(
        "isPresented",
        false
      );
    });

    it("opens the summary without applying on Keep plan as is", async () => {
      await finishWithChanges();

      await fireEvent.press(screen.getByRole("button", KEEP));

      expect(mockReplace).toHaveBeenCalledWith(SUMMARY);
      expect(mockPlanUpdate).toHaveBeenCalledTimes(1);
      expect(sentAnalytics.events()).toContainEqual({
        name: "Plan Update Declined",
        properties: {
          plan_id: "plan-1",
          routine_id: "workout-1",
          workout_session_id: "session-1",
        },
      });
      expect(screen.getByTestId("native-sheet")).toHaveProp(
        "isPresented",
        false
      );
    });

    it("shows an error with Retry when the apply fails, and Retry works", async () => {
      await finishWithChanges();
      mockPlanUpdate.mockRejectedValueOnce(new Error("offline"));

      await fireEvent.press(screen.getByRole("button", UPDATE));

      await expect(
        screen.findByText(
          "Couldn't update your plan. Check your connection and try again."
        )
      ).resolves.toBeTruthy();
      expect(Sentry.captureException).toHaveBeenCalled();
      expect(mockReplace).not.toHaveBeenCalled();
      expect(sentAnalytics.events()).not.toContainEqual(
        expect.objectContaining({ name: "Plan Update Accepted" })
      );

      mockPlanUpdate.mockResolvedValueOnce(NO_CHANGES);
      await fireEvent.press(screen.getByRole("button", RETRY));

      await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(SUMMARY));
      expect(mockPlanUpdate).toHaveBeenCalledTimes(3);
    });

    it("still reaches the summary with Keep plan as is after a failed apply", async () => {
      await finishWithChanges();
      mockPlanUpdate.mockRejectedValueOnce(new Error("offline"));

      await fireEvent.press(screen.getByRole("button", UPDATE));
      await screen.findByRole("button", RETRY);
      await fireEvent.press(screen.getByRole("button", KEEP));

      expect(mockReplace).toHaveBeenCalledWith(SUMMARY);
    });

    it("opens the summary without asking when the changes can't be read", async () => {
      mockFinishRpc.mockResolvedValue({});
      const failure = new Error("offline");
      mockPlanUpdate.mockRejectedValueOnce(failure);
      const { result, settled } = await setup();

      await act(() => result.current.session.finish());

      await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(SUMMARY));
      await settled();
      expect(Sentry.captureException).toHaveBeenCalledWith(failure);
      expect(screen.queryByText("Update your plan?")).toBeNull();
      expect(Alert.alert).not.toHaveBeenCalled();
    });

    it("asks after the unlogged-sets confirmation, from the header's Finish", async () => {
      mockFinishRpc.mockResolvedValue({});
      mockPlanUpdate.mockResolvedValueOnce(CHANGES);
      const { queryClient, result } = await setup();
      queryClient.setQueryData(
        ["workout-session", { sessionId: "session-1" }],
        { exercises: [{ sets: [{ reps_completed: null }] }], id: "session-1" }
      );

      await act(() => result.current.session.confirmFinish(mockDiscard));
      await waitFor(() => expect(Alert.alert).toHaveBeenCalled());
      expect(mockPlanUpdate).not.toHaveBeenCalled();
      expect(screen.queryByText("Update your plan?")).toBeNull();

      const buttons = jest.mocked(Alert.alert).mock.calls[0]?.[2];
      await act(() =>
        buttons?.find((button) => button.text === "Finish")?.onPress?.()
      );

      await expect(
        screen.findByText("Update your plan?")
      ).resolves.toBeTruthy();
      await fireEvent.press(screen.getByRole("button", KEEP));
      expect(mockReplace).toHaveBeenCalledWith(SUMMARY);
    });

    it("asks when finishing from a screen above the session, then closes it", async () => {
      Object.assign(mockNavigationState, {
        index: 1,
        routes: [{ params: { sessionId: "session-1" } }, {}],
      });
      mockFinishRpc.mockResolvedValue({});
      mockPlanUpdate.mockResolvedValueOnce(CHANGES);
      const { result } = await setup(1);

      await act(() => result.current.exercise.finish());
      await screen.findByText("Update your plan?");
      expect(mockDismiss).not.toHaveBeenCalled();

      await fireEvent.press(screen.getByRole("button", KEEP));
      expect(mockDismiss).toHaveBeenCalledWith(1);
      expect(mockReplace).toHaveBeenCalledWith(SUMMARY);
    });
  });

  describe("in Ukrainian", () => {
    /** The Library's names in Ukrainian; Cable Fly has no translation. */
    const UK_LIBRARY = [
      fakeExercise("dumbbell-press", {
        name: "Dumbbell Press",
        translations: { uk: { name: "Жим гантелей" } },
      }),
      fakeExercise("bench-press", {
        name: "Bench Press",
        translations: { uk: { name: "Жим лежачи" } },
      }),
      fakeExercise("squat", {
        name: "Back Squat",
        translations: { uk: { name: "Присідання зі штангою" } },
      }),
      fakeExercise("cable-fly", { name: "Cable Fly" }),
    ];

    const UK_UPDATE = { name: "Оновити план" } as const;
    const UK_RETRY = { name: "Повторити" } as const;

    beforeEach(async () => {
      serveExercises(UK_LIBRARY);
      setDeviceLanguages(["uk-UA"]);
      // The root layout's sync isn't mounted here.
      await act(() => i18n.changeLanguage("uk"));
    });

    // The i18n instance outlives a test; the device goes back to English on its own.
    afterEach(async () => {
      await act(() => i18n.changeLanguage("en"));
    });

    it.each([
      [1, "1 запланований підхід не записано."],
      [2, "2 заплановані підходи не записано."],
      [5, "5 запланованих підходів не записано."],
    ])(
      "asks to finish with %i unlogged set(s), then finishes on Завершити",
      async (unlogged, message) => {
        mockFinishRpc.mockResolvedValue({});
        const { queryClient, result, settled } = await setup();
        queryClient.setQueryData(
          ["workout-session", { sessionId: "session-1" }],
          {
            exercises: [
              {
                sets: [
                  { reps_completed: 8 },
                  ...Array.from({ length: unlogged }, () => ({
                    reps_completed: null,
                  })),
                ],
              },
            ],
            id: "session-1",
          }
        );

        await act(() => result.current.session.confirmFinish(mockDiscard));

        await waitFor(() =>
          expect(Alert.alert).toHaveBeenCalledWith(
            "Завершити тренування?",
            message,
            [
              expect.objectContaining({ style: "cancel", text: "Скасувати" }),
              expect.objectContaining({ text: "Завершити" }),
            ],
            expect.any(Object)
          )
        );
        const buttons = jest.mocked(Alert.alert).mock.calls[0]?.[2];
        await act(() =>
          buttons?.find(({ text }) => text === "Завершити")?.onPress?.()
        );
        await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(SUMMARY));
        await settled();
      }
    );

    it("alerts a failed finish in Ukrainian", async () => {
      mockFinishRpc.mockRejectedValue(new Error("offline"));
      const { result, settled } = await setup();

      await act(() => result.current.session.finish());

      await waitFor(() =>
        expect(Alert.alert).toHaveBeenCalledWith(
          "Не вдалося завершити тренування",
          "Перевірте з’єднання і спробуйте ще раз."
        )
      );
      await settled();
    });

    it("lists each change in Ukrainian, Exercises by their Ukrainian names", async () => {
      mockFinishRpc.mockResolvedValue({});
      mockPlanUpdate.mockResolvedValueOnce(CHANGES);
      const { result } = await setup();

      await act(() => result.current.session.finish());

      expect(
        screen.getByRole("heading", { name: "Оновити план?" })
      ).toBeTruthy();
      expect(
        screen.getByText(
          "Зберегти сьогоднішні зміни в «Push Day» у плані «PPL 4-week»."
        )
      ).toBeTruthy();
      await screen.findByText(
        "Замінити «Жим лежачи» на «Жим гантелей» · 8×30, 8×30, 6×30 кг"
      );

      for (const line of [
        "Замінити «Жим лежачи» на «Жим гантелей» · 8×30, 8×30, 6×30 кг",
        // Unknown to the Library: the slug's name.
        "Видалити «Dips»",
        // No Ukrainian translation: the Exercise wholly in English.
        "Додати «Cable Fly» · 12×15, 12×17,5 кг",
      ]) {
        expect(screen.getByText(line)).toBeTruthy();
      }

      // The sets added to the Squat and removed from the Bench Press aren't.
      expect(screen.getByTestId("plan-update-changes").children).toHaveLength(
        3
      );
      expect(screen.queryByText(/підхід/u)).toBeNull();
      expect(
        screen.getByLabelText(
          "Замінити «Жим лежачи» на «Жим гантелей»: 8 повторень по 30 кілограмів, 8 повторень по 30 кілограмів, 6 повторень по 30 кілограмів"
        )
      ).toBeTruthy();
      expect(screen.getByTestId("plan-update-accept")).toHaveProp(
        "accessibilityHint",
        "Зберігає ці зміни в плані, потім показує підсумок тренування"
      );
      expect(
        screen.getByRole("button", { name: "Залишити план без змін" })
      ).toBeTruthy();
    });

    it("shows a failed apply with Повторити, which works", async () => {
      mockFinishRpc.mockResolvedValue({});
      mockPlanUpdate.mockResolvedValueOnce(CHANGES);
      const { result } = await setup();
      await act(() => result.current.session.finish());
      mockPlanUpdate.mockRejectedValueOnce(new Error("offline"));

      await fireEvent.press(await screen.findByRole("button", UK_UPDATE));

      await expect(
        screen.findByText(
          "Не вдалося оновити план. Перевірте з’єднання і спробуйте ще раз."
        )
      ).resolves.toBeTruthy();
      mockPlanUpdate.mockResolvedValueOnce(NO_CHANGES);
      await fireEvent.press(screen.getByRole("button", UK_RETRY));

      await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(SUMMARY));
    });

    it("gives the wait when the apply is rate limited", async () => {
      mockFinishRpc.mockResolvedValue({});
      mockPlanUpdate.mockResolvedValueOnce(CHANGES);
      const { result } = await setup();
      await act(() => result.current.session.finish());
      mockPlanUpdate.mockRejectedValueOnce(
        new ApiError("Too many requests", {
          code: "rate_limited",
          retryAfterSeconds: 12,
          status: 429,
        })
      );

      await fireEvent.press(await screen.findByRole("button", UK_UPDATE));

      await expect(
        screen.findByText("Забагато запитів. Спробуйте ще раз через 12 с.")
      ).resolves.toBeTruthy();
      expect(screen.getByRole("button", UK_RETRY)).toBeTruthy();
    });
  });
});
