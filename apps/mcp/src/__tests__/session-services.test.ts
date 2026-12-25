import type { WorkoutSet } from "@fitme/services/workouts";
import { describe, expect, it, vi } from "vitest";

import type { UserServices } from "../services.js";
import {
  BENCH,
  call,
  connectWithServices,
  exerciseNote,
  LIBRARY_OUTAGE,
  noted,
  recordingReporter,
  ROUTINE_ID,
  servicesRefusedStart,
  servicesWorkout,
  WORKOUT_ID,
  SET_ID,
  SQUAT,
  testLibrary,
} from "./harness.js";

const FINISHED_AT = "2026-10-01T11:00:00.123+00:00";

const loggedSet: WorkoutSet = {
  id: SET_ID,
  logged_at: "2026-10-01T10:30:00.5+00:00",
  note: "Felt easy",
  order: 1,
  reps_completed: 8,
  reps_recommended: 8,
  rest_recommended: 90,
  weight_completed: 62.5,
  weight_recommended: 60,
};

/** A Workout Session in full, its Routine under `routine`. */
const routineSession = {
  exercises: [
    {
      exercise_slug: BENCH.slug,
      id: "wse-1",
      order: 1,
      sets: [loggedSet],
    },
    {
      exercise_slug: "cable-fly-legacy",
      id: "wse-2",
      order: 2,
      sets: [],
    },
  ],
  finished_at: FINISHED_AT,
  id: WORKOUT_ID,
  plan: { id: "plan", name: null },
  routine: null,
  started_at: "2026-10-01T10:00:00+00:00",
  status: "finished" as const,
};

/**
 * The session as the services answer it: its Routine under `routine`
 * (ADR 0029).
 */
const sessionDetail = servicesWorkout(routineSession);

/**
 * The session as the tools return it: its Routine under `routine` alone,
 * Exercises by slug, named by the library or from the slug.
 */
const toolSession = {
  ...routineSession,
  exercises: [
    {
      exercise_note: null,
      exercise_slug: BENCH.slug,
      id: "wse-1",
      muscle_groups: BENCH.muscle_groups,
      name: BENCH.locales.en.name,
      order: 1,
      sets: [loggedSet],
    },
    {
      exercise_note: null,
      exercise_slug: "cable-fly-legacy",
      id: "wse-2",
      muscle_groups: [],
      name: "Cable fly legacy",
      order: 2,
      sets: [],
    },
  ],
};

describe("get_workout_session", () => {
  it("returns the session the service found, its Exercises named", async () => {
    const getWorkout = vi.fn<UserServices["getWorkout"]>(() =>
      Promise.resolve(noted(sessionDetail))
    );

    const client = await connectWithServices({ getWorkout });

    const result = await call(client, "get_workout_session", {
      sessionId: WORKOUT_ID,
    });

    expect(result.isError).toBeFalsy();
    expect(result.json).toStrictEqual(toolSession);
    expect(getWorkout).toHaveBeenCalledWith(WORKOUT_ID);
  });

  it("still answers, with slug-derived names, when the library fails, and reports it", async () => {
    const { reportError, reported } = recordingReporter();
    const library = testLibrary({ loads: "fail", reportError });

    const client = await connectWithServices(
      { getWorkout: () => Promise.resolve(noted(sessionDetail)) },
      reportError,
      library
    );

    const result = await call(client, "get_workout_session", {
      sessionId: WORKOUT_ID,
    });

    expect(result.isError).toBeFalsy();
    expect(result.json).toMatchObject({
      exercises: [
        { muscle_groups: [], name: "Bench press" },
        { name: "Cable fly legacy" },
      ],
    });
    expect(reported).toStrictEqual([LIBRARY_OUTAGE]);
  });

  it("shows the User's Exercise note beside each Exercise, read with the session", async () => {
    const getWorkout = vi.fn<UserServices["getWorkout"]>(() =>
      Promise.resolve(
        noted(sessionDetail, [
          exerciseNote("cable-fly-legacy", "Stand in the middle"),
          exerciseNote(SQUAT.slug, "Heels on plates"),
          exerciseNote(BENCH.slug, "Seat on hole 4"),
        ])
      )
    );

    const client = await connectWithServices({ getWorkout });

    const result = await call(client, "get_workout_session", {
      sessionId: WORKOUT_ID,
    });

    // an Exercise the Library doesn't know still shows its note
    expect(result.json).toMatchObject({
      exercises: [
        { exercise_note: "Seat on hole 4", exercise_slug: BENCH.slug },
        {
          exercise_note: "Stand in the middle",
          exercise_slug: "cable-fly-legacy",
        },
      ],
    });
    expect(getWorkout).toHaveBeenCalledOnce();
  });

  it("errors for an unknown session", async () => {
    const client = await connectWithServices({
      getWorkout: () => Promise.resolve(noted(null)),
    });

    const result = await call(client, "get_workout_session", {
      sessionId: WORKOUT_ID,
    });

    expect(result.isError).toBeTruthy();
    expect(result.text).toBe(
      `Workout session ${WORKOUT_ID} not found (it may have been deleted or belong to another user).`
    );
  });

  it("rejects a session id that isn't a uuid", async () => {
    const getWorkout = vi.fn<UserServices["getWorkout"]>();
    const client = await connectWithServices({ getWorkout });

    const result = await call(client, "get_workout_session", {
      sessionId: "nope",
    });

    expect(result.isError).toBeTruthy();
    expect(getWorkout).not.toHaveBeenCalled();
  });
});

describe("list_workout_sessions", () => {
  const summary = {
    completed_rep_count: 16,
    exercise_count: 2,
    finished_at: null,
    id: WORKOUT_ID,
    logged_set_count: 2,
    personal_records: [],
    plan: null,
    set_count: 3,
    started_at: "2026-10-01T10:00:00+00:00",
    status: "in_progress" as const,
    // passed through as the services answer it
    trained_exercises: [{ exercise_slug: "barbell-back-squat", set_count: 2 }],
    volume: 1280,
    routine: null,
  };

  it("passes the defaults and returns the page with hasMore", async () => {
    const listWorkouts = vi.fn<UserServices["listWorkouts"]>(() =>
      Promise.resolve({ total: 21, workouts: [servicesWorkout(summary)] })
    );

    const client = await connectWithServices({ listWorkouts });

    const result = await call(client, "list_workout_sessions");

    expect(listWorkouts).toHaveBeenCalledWith({
      limit: 20,
      offset: 0,
      status: "all",
    });
    expect(result.json).toStrictEqual({
      hasMore: true,
      limit: 20,
      offset: 0,
      sessions: [summary],
      total: 21,
    });
  });

  it("passes the status filter and reports the last page", async () => {
    const listWorkouts = vi.fn<UserServices["listWorkouts"]>(() =>
      Promise.resolve({ total: 6, workouts: [servicesWorkout(summary)] })
    );

    const client = await connectWithServices({ listWorkouts });

    const result = await call(client, "list_workout_sessions", {
      limit: 5,
      offset: 5,
      status: "in_progress",
    });

    expect(listWorkouts).toHaveBeenCalledWith({
      limit: 5,
      offset: 5,
      status: "in_progress",
    });
    expect(result.json).toMatchObject({ hasMore: false, total: 6 });
  });

  it("returns an empty page for an offset past the end", async () => {
    const client = await connectWithServices({
      listWorkouts: () => Promise.resolve({ total: 3, workouts: [] }),
    });

    const result = await call(client, "list_workout_sessions", {
      offset: 20,
      status: "finished",
    });

    expect(result.json).toStrictEqual({
      hasMore: false,
      limit: 20,
      offset: 20,
      sessions: [],
      total: 3,
    });
  });

  it("rejects a page size over the maximum", async () => {
    const listWorkouts = vi.fn<UserServices["listWorkouts"]>();
    const client = await connectWithServices({ listWorkouts });

    const result = await call(client, "list_workout_sessions", {
      limit: 101,
    });

    expect(result.isError).toBeTruthy();
    expect(listWorkouts).not.toHaveBeenCalled();
  });
});

describe("remove_set_from_workout_session", () => {
  const removeSetTool = async () => {
    const client = await connectWithServices({});
    const { tools } = await client.listTools();

    return tools.find(({ name }) => name === "remove_set_from_workout_session");
  };

  it("says the Plan isn't changed and promises no later offer", async () => {
    const tool = await removeSetTool();
    const description = tool?.description ?? "";

    expect(description).toContain("The plan isn't changed");
    expect(description).not.toMatch(/offer/iu);
  });

  it("keeps the rest of its description and its annotations", async () => {
    const tool = await removeSetTool();
    const description = tool?.description ?? "";

    expect(
      [
        "cannot be undone",
        "a finished session can't be changed",
        "unknown or already removed set is an error",
        "keep their ids and their `order`",
        "count sets by position",
      ].filter((phrase) => !description.includes(phrase))
    ).toStrictEqual([]);
    expect(tool?.annotations).toStrictEqual({
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false,
      readOnlyHint: false,
    });
  });

  it("removes the set", async () => {
    const removeSetFromWorkout = vi.fn<UserServices["removeSetFromWorkout"]>(
      () => Promise.resolve({ status: "removed" })
    );

    const client = await connectWithServices({ removeSetFromWorkout });

    const result = await call(client, "remove_set_from_workout_session", {
      setId: SET_ID,
    });

    expect(result.isError).toBeFalsy();
    expect(result.json).toStrictEqual({ removed: true, setId: SET_ID });
    expect(removeSetFromWorkout).toHaveBeenCalledWith(SET_ID);
  });

  it("errors, unreported, when no set matches", async () => {
    const { reportError, reported } = recordingReporter();

    const client = await connectWithServices(
      {
        removeSetFromWorkout: () => Promise.resolve({ status: "not_found" }),
      },
      reportError
    );

    const result = await call(client, "remove_set_from_workout_session", {
      setId: SET_ID,
    });

    expect(result.isError).toBeTruthy();
    expect(result.text).toBe(
      `Set ${SET_ID} not found. Use the set ids from get_workout_session (workout_session_exercise_sets.id).`
    );
    expect(reported).toStrictEqual([]);
  });

  it("refuses, unreported, to remove from a finished session", async () => {
    const { reportError, reported } = recordingReporter();

    const client = await connectWithServices(
      {
        removeSetFromWorkout: () =>
          Promise.resolve({
            finishedAt: FINISHED_AT,
            status: "workout_finished",
            workoutId: WORKOUT_ID,
          }),
      },
      reportError
    );

    const result = await call(client, "remove_set_from_workout_session", {
      setId: SET_ID,
    });

    expect(result.isError).toBeTruthy();
    expect(result.text).toBe(
      `Workout session ${WORKOUT_ID} was finished at ${FINISHED_AT}; its sets can no longer be removed.`
    );
    expect(reported).toStrictEqual([]);
  });

  it("rejects a set id that isn't a uuid", async () => {
    const removeSetFromWorkout = vi.fn<UserServices["removeSetFromWorkout"]>();

    const client = await connectWithServices({ removeSetFromWorkout });

    const result = await call(client, "remove_set_from_workout_session", {
      setId: "nope",
    });

    expect(result.isError).toBeTruthy();
    expect(removeSetFromWorkout).not.toHaveBeenCalled();
  });
});

describe("delete_workout_session", () => {
  it("deletes the session", async () => {
    const deleteWorkout = vi.fn<UserServices["deleteWorkout"]>(() =>
      Promise.resolve(true)
    );

    const client = await connectWithServices({ deleteWorkout });

    const result = await call(client, "delete_workout_session", {
      sessionId: WORKOUT_ID,
    });

    expect(result.json).toStrictEqual({ deleted: true, sessionId: WORKOUT_ID });
    expect(deleteWorkout).toHaveBeenCalledWith(WORKOUT_ID);
  });

  it("errors when nothing was deleted", async () => {
    const client = await connectWithServices({
      deleteWorkout: () => Promise.resolve(false),
    });

    const result = await call(client, "delete_workout_session", {
      sessionId: WORKOUT_ID,
    });

    expect(result.isError).toBeTruthy();
    expect(result.text).toBe(
      `Workout session ${WORKOUT_ID} not found (it may have been deleted or belong to another user).`
    );
  });
});

const openSession = servicesWorkout({
  ...routineSession,
  finished_at: null,
  routine: { id: ROUTINE_ID, name: "Day A" },
  status: "in_progress" as const,
});

const toolOpenSession = {
  ...toolSession,
  finished_at: null,
  status: "in_progress",
  routine: { id: ROUTINE_ID, name: "Day A" },
};

describe("start_workout_session", () => {
  it("starts a session and returns it", async () => {
    const startWorkout = vi.fn<UserServices["startWorkout"]>(() =>
      Promise.resolve(
        noted({
          resumed: false,
          status: "started" as const,
          workout: openSession,
        })
      )
    );

    const client = await connectWithServices({ startWorkout });

    const result = await call(client, "start_workout_session", {
      routineId: ROUTINE_ID,
    });

    expect(result.isError).toBeFalsy();
    expect(result.json).toStrictEqual({
      resumed: false,
      session: toolOpenSession,
    });
    expect(startWorkout).toHaveBeenCalledWith(ROUTINE_ID);
  });

  it("returns the open session it resumed", async () => {
    const client = await connectWithServices({
      startWorkout: () =>
        Promise.resolve(
          noted({
            resumed: true,
            status: "started" as const,
            workout: openSession,
          })
        ),
    });

    const result = await call(client, "start_workout_session", {
      routineId: ROUTINE_ID,
    });

    expect(result.json).toStrictEqual({
      resumed: true,
      session: toolOpenSession,
    });
  });

  it("errors for a Routine it can't start (unknown, another user's or of a deleted plan)", async () => {
    const client = await connectWithServices({
      startWorkout: () =>
        Promise.resolve(noted({ status: "not_found" as const })),
    });

    const result = await call(client, "start_workout_session", {
      routineId: ROUTINE_ID,
    });

    expect(result.isError).toBeTruthy();
    expect(result.text).toBe(
      `Routine ${ROUTINE_ID} not found (its plan may have been deleted or belong to another user, or update_plan replaced it — get_plan returns the current routine ids).`
    );
  });

  it("refuses while another Routine's session is open, naming the Routine, unreported", async () => {
    const { reportError, reported } = recordingReporter();

    const client = await connectWithServices(
      {
        startWorkout: () =>
          Promise.resolve(noted(servicesRefusedStart(WORKOUT_ID, "Day A"))),
      },
      reportError
    );

    const result = await call(client, "start_workout_session", {
      routineId: ROUTINE_ID,
    });

    expect(result.isError).toBeTruthy();
    expect(result.text).toBe(
      `A workout session of routine "Day A" is already in progress (session ${WORKOUT_ID}): a user has at most one open workout session. Finish it with finish_workout_session (or delete_workout_session) before starting another.`
    );
    expect(reported).toStrictEqual([]);
  });

  it("refuses while a session whose Routine is gone is open", async () => {
    const client = await connectWithServices({
      startWorkout: () =>
        Promise.resolve(noted(servicesRefusedStart(WORKOUT_ID, null))),
    });

    const result = await call(client, "start_workout_session", {
      routineId: ROUTINE_ID,
    });

    expect(result.isError).toBeTruthy();
    expect(result.text).toBe(
      `Workout session ${WORKOUT_ID} is already in progress: a user has at most one open workout session. Finish it with finish_workout_session (or delete_workout_session) before starting another.`
    );
  });

  it("refuses the old `workoutId` as invalid input, alone or beside `routineId` (ADR 0029)", async () => {
    const startWorkout = vi.fn<UserServices["startWorkout"]>();
    const client = await connectWithServices({ startWorkout });

    const old = await call(client, "start_workout_session", {
      workoutId: ROUTINE_ID,
    });

    const both = await call(client, "start_workout_session", {
      routineId: ROUTINE_ID,
      workoutId: ROUTINE_ID,
    });

    expect(old.isError).toBeTruthy();
    expect(both.isError).toBeTruthy();
    expect(both.text).toContain("workoutId");
    expect(startWorkout).not.toHaveBeenCalled();
  });

  it("rejects a routine id that isn't a uuid", async () => {
    const startWorkout = vi.fn<UserServices["startWorkout"]>();
    const client = await connectWithServices({ startWorkout });

    const result = await call(client, "start_workout_session", {
      routineId: "nope",
    });

    expect(result.isError).toBeTruthy();
    expect(startWorkout).not.toHaveBeenCalled();
  });

  it("reports a database failure as a tool error", async () => {
    const client = await connectWithServices({
      startWorkout: () =>
        Promise.reject(
          new Error("Failed query: ...", {
            cause: Object.assign(new Error("deadlock detected"), {
              code: "40P01",
            }),
          })
        ),
    });

    const result = await call(client, "start_workout_session", {
      routineId: ROUTINE_ID,
    });

    expect(result.isError).toBeTruthy();
    expect(result.text).toBe("deadlock detected");
  });
});

const finished = (alreadyFinished: boolean, rotated: boolean) => () =>
  Promise.resolve(
    noted({
      alreadyFinished,
      rotated,
      status: "finished" as const,
      workout: sessionDetail,
    })
  );

describe("Exercise notes on start and finish", () => {
  const notes = [exerciseNote(BENCH.slug, "Seat on hole 4")];

  it("start_workout_session shows each Exercise's note", async () => {
    const client = await connectWithServices({
      startWorkout: () =>
        Promise.resolve(
          noted(
            {
              resumed: false,
              status: "started" as const,
              workout: openSession,
            },
            notes
          )
        ),
    });

    const result = await call(client, "start_workout_session", {
      routineId: ROUTINE_ID,
    });

    expect(result.json).toMatchObject({
      session: {
        exercises: [
          { exercise_note: "Seat on hole 4" },
          { exercise_note: null },
        ],
      },
    });
  });

  it("finish_workout_session shows each Exercise's note", async () => {
    const client = await connectWithServices({
      finishWorkout: () =>
        Promise.resolve(
          noted(
            {
              alreadyFinished: false,
              rotated: true,
              status: "finished" as const,
              workout: sessionDetail,
            },
            notes
          )
        ),
    });

    const result = await call(client, "finish_workout_session", {
      sessionId: WORKOUT_ID,
    });

    expect(result.json).toMatchObject({
      session: {
        exercises: [
          { exercise_note: "Seat on hole 4" },
          { exercise_note: null },
        ],
      },
    });
  });
});

describe("finish_workout_session", () => {
  it("finishes the session and reports the rotation", async () => {
    const finishWorkout = vi.fn<UserServices["finishWorkout"]>(
      finished(false, true)
    );

    const client = await connectWithServices({ finishWorkout });

    const result = await call(client, "finish_workout_session", {
      sessionId: WORKOUT_ID,
    });

    expect(result.isError).toBeFalsy();
    expect(result.json).toStrictEqual({
      alreadyFinished: false,
      rotated: true,
      session: toolSession,
    });
    expect(finishWorkout).toHaveBeenCalledWith(WORKOUT_ID);
  });

  it("reports rotated: false when the session's Routine is gone", async () => {
    const client = await connectWithServices({
      finishWorkout: finished(false, false),
    });

    const result = await call(client, "finish_workout_session", {
      sessionId: WORKOUT_ID,
    });

    expect(result.json).toMatchObject({
      alreadyFinished: false,
      rotated: false,
    });
  });

  it("reports an already finished session", async () => {
    const client = await connectWithServices({
      finishWorkout: finished(true, false),
    });

    const result = await call(client, "finish_workout_session", {
      sessionId: WORKOUT_ID,
    });

    expect(result.json).toMatchObject({
      alreadyFinished: true,
      rotated: false,
    });
  });

  it("errors for an unknown session", async () => {
    const client = await connectWithServices({
      finishWorkout: () =>
        Promise.resolve(noted({ status: "not_found" as const })),
    });

    const result = await call(client, "finish_workout_session", {
      sessionId: WORKOUT_ID,
    });

    expect(result.isError).toBeTruthy();
    expect(result.text).toBe(
      `Workout session ${WORKOUT_ID} not found (it may have been deleted or belong to another user).`
    );
  });

  it("rejects a session id that isn't a uuid", async () => {
    const finishWorkout = vi.fn<UserServices["finishWorkout"]>();
    const client = await connectWithServices({ finishWorkout });

    const result = await call(client, "finish_workout_session", {
      sessionId: "nope",
    });

    expect(result.isError).toBeTruthy();
    expect(finishWorkout).not.toHaveBeenCalled();
  });

  it("reports a database failure as a tool error", async () => {
    const client = await connectWithServices({
      finishWorkout: () =>
        Promise.reject(
          new Error("Failed query: ...", {
            cause: Object.assign(new Error("deadlock detected"), {
              code: "40P01",
            }),
          })
        ),
    });

    const result = await call(client, "finish_workout_session", {
      sessionId: WORKOUT_ID,
    });

    expect(result.isError).toBeTruthy();
    expect(result.text).toBe("deadlock detected");
  });
});
