import type { WorkoutSessionSet } from "@fitme/services/workout-sessions";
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
  servicesSession,
  SESSION_ID,
  SET_ID,
  SQUAT,
  testLibrary,
} from "./harness.js";

const FINISHED_AT = "2026-10-01T11:00:00.123+00:00";

const loggedSet: WorkoutSessionSet = {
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
  id: SESSION_ID,
  plan: { id: "plan", name: null },
  routine: null,
  started_at: "2026-10-01T10:00:00+00:00",
  status: "finished" as const,
};

/**
 * The session as the services answer it: its Routine under the old
 * `workout`, with its `routine` twin (ADR 0029).
 */
const sessionDetail = servicesSession(routineSession);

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
    const getWorkoutSession = vi.fn<UserServices["getWorkoutSession"]>(() =>
      Promise.resolve(noted(sessionDetail))
    );

    const client = await connectWithServices({ getWorkoutSession });

    const result = await call(client, "get_workout_session", {
      sessionId: SESSION_ID,
    });

    expect(result.isError).toBeFalsy();
    expect(result.json).toStrictEqual(toolSession);
    expect(getWorkoutSession).toHaveBeenCalledWith(SESSION_ID);
  });

  it("still answers, with slug-derived names, when the library fails, and reports it", async () => {
    const { reportError, reported } = recordingReporter();
    const library = testLibrary({ loads: "fail", reportError });

    const client = await connectWithServices(
      { getWorkoutSession: () => Promise.resolve(noted(sessionDetail)) },
      reportError,
      library
    );

    const result = await call(client, "get_workout_session", {
      sessionId: SESSION_ID,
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
    const getWorkoutSession = vi.fn<UserServices["getWorkoutSession"]>(() =>
      Promise.resolve(
        noted(sessionDetail, [
          exerciseNote("cable-fly-legacy", "Stand in the middle"),
          exerciseNote(SQUAT.slug, "Heels on plates"),
          exerciseNote(BENCH.slug, "Seat on hole 4"),
        ])
      )
    );

    const client = await connectWithServices({ getWorkoutSession });

    const result = await call(client, "get_workout_session", {
      sessionId: SESSION_ID,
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
    expect(getWorkoutSession).toHaveBeenCalledOnce();
  });

  it("errors for an unknown session", async () => {
    const client = await connectWithServices({
      getWorkoutSession: () => Promise.resolve(noted(null)),
    });

    const result = await call(client, "get_workout_session", {
      sessionId: SESSION_ID,
    });

    expect(result.isError).toBeTruthy();
    expect(result.text).toBe(
      `Workout session ${SESSION_ID} not found (it may have been deleted or belong to another user).`
    );
  });

  it("rejects a session id that isn't a uuid", async () => {
    const getWorkoutSession = vi.fn<UserServices["getWorkoutSession"]>();
    const client = await connectWithServices({ getWorkoutSession });

    const result = await call(client, "get_workout_session", {
      sessionId: "nope",
    });

    expect(result.isError).toBeTruthy();
    expect(getWorkoutSession).not.toHaveBeenCalled();
  });
});

describe("list_workout_sessions", () => {
  const summary = {
    completed_rep_count: 16,
    exercise_count: 2,
    finished_at: null,
    id: SESSION_ID,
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
    const listWorkoutSessions = vi.fn<UserServices["listWorkoutSessions"]>(() =>
      Promise.resolve({ sessions: [servicesSession(summary)], total: 21 })
    );

    const client = await connectWithServices({ listWorkoutSessions });

    const result = await call(client, "list_workout_sessions");

    expect(listWorkoutSessions).toHaveBeenCalledWith({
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
    const listWorkoutSessions = vi.fn<UserServices["listWorkoutSessions"]>(() =>
      Promise.resolve({ sessions: [servicesSession(summary)], total: 6 })
    );

    const client = await connectWithServices({ listWorkoutSessions });

    const result = await call(client, "list_workout_sessions", {
      limit: 5,
      offset: 5,
      status: "in_progress",
    });

    expect(listWorkoutSessions).toHaveBeenCalledWith({
      limit: 5,
      offset: 5,
      status: "in_progress",
    });
    expect(result.json).toMatchObject({ hasMore: false, total: 6 });
  });

  it("returns an empty page for an offset past the end", async () => {
    const client = await connectWithServices({
      listWorkoutSessions: () => Promise.resolve({ sessions: [], total: 3 }),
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
    const listWorkoutSessions = vi.fn<UserServices["listWorkoutSessions"]>();
    const client = await connectWithServices({ listWorkoutSessions });

    const result = await call(client, "list_workout_sessions", {
      limit: 101,
    });

    expect(result.isError).toBeTruthy();
    expect(listWorkoutSessions).not.toHaveBeenCalled();
  });
});

describe("log_set", () => {
  const args = { repsCompleted: 8, setId: SET_ID, weightCompleted: 62.5 };

  it("logs the set and returns it, weight unconverted", async () => {
    const logSet = vi.fn<UserServices["logSet"]>(() =>
      Promise.resolve({ set: loggedSet, status: "logged" as const })
    );

    const client = await connectWithServices({ logSet });

    const result = await call(client, "log_set", args);

    expect(result.isError).toBeFalsy();
    expect(result.json).toStrictEqual(loggedSet);
    expect(logSet).toHaveBeenCalledWith(args);
  });

  it("errors when no set matches (e.g. another user's set or a plan set id)", async () => {
    const client = await connectWithServices({
      logSet: () => Promise.resolve({ status: "not_found" as const }),
    });

    const result = await call(client, "log_set", args);

    expect(result.isError).toBeTruthy();
    expect(result.text).toBe(
      `Set ${SET_ID} not found. Use the set ids from get_workout_session (workout_session_exercise_sets.id).`
    );
  });

  it("refuses to log into a finished session", async () => {
    const client = await connectWithServices({
      logSet: () =>
        Promise.resolve({
          finishedAt: FINISHED_AT,
          sessionId: SESSION_ID,
          status: "session_finished" as const,
        }),
    });

    const result = await call(client, "log_set", args);

    expect(result.isError).toBeTruthy();
    expect(result.text).toBe(
      `Workout session ${SESSION_ID} was finished at ${FINISHED_AT}; its sets can no longer be logged.`
    );
  });

  it("rejects negative reps before calling the service", async () => {
    const logSet = vi.fn<UserServices["logSet"]>();
    const client = await connectWithServices({ logSet });

    const result = await call(client, "log_set", {
      ...args,
      repsCompleted: -1,
    });

    expect(result.isError).toBeTruthy();
    expect(logSet).not.toHaveBeenCalled();
  });

  it("reports a database failure as a tool error", async () => {
    const client = await connectWithServices({
      logSet: () =>
        Promise.reject(
          new Error("Failed query: update ...", {
            cause: Object.assign(new Error("deadlock detected"), {
              code: "40P01",
            }),
          })
        ),
    });

    const result = await call(client, "log_set", args);

    expect(result.isError).toBeTruthy();
    expect(result.text).toBe("deadlock detected");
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
    const removeSetFromWorkoutSession = vi.fn<
      UserServices["removeSetFromWorkoutSession"]
    >(() => Promise.resolve({ status: "removed" }));

    const client = await connectWithServices({ removeSetFromWorkoutSession });

    const result = await call(client, "remove_set_from_workout_session", {
      setId: SET_ID,
    });

    expect(result.isError).toBeFalsy();
    expect(result.json).toStrictEqual({ removed: true, setId: SET_ID });
    expect(removeSetFromWorkoutSession).toHaveBeenCalledWith(SET_ID);
  });

  it("errors, unreported, when no set matches", async () => {
    const { reportError, reported } = recordingReporter();

    const client = await connectWithServices(
      {
        removeSetFromWorkoutSession: () =>
          Promise.resolve({ status: "not_found" }),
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
        removeSetFromWorkoutSession: () =>
          Promise.resolve({
            finishedAt: FINISHED_AT,
            sessionId: SESSION_ID,
            status: "session_finished",
          }),
      },
      reportError
    );

    const result = await call(client, "remove_set_from_workout_session", {
      setId: SET_ID,
    });

    expect(result.isError).toBeTruthy();
    expect(result.text).toBe(
      `Workout session ${SESSION_ID} was finished at ${FINISHED_AT}; its sets can no longer be removed.`
    );
    expect(reported).toStrictEqual([]);
  });

  it("rejects a set id that isn't a uuid", async () => {
    const removeSetFromWorkoutSession =
      vi.fn<UserServices["removeSetFromWorkoutSession"]>();

    const client = await connectWithServices({ removeSetFromWorkoutSession });

    const result = await call(client, "remove_set_from_workout_session", {
      setId: "nope",
    });

    expect(result.isError).toBeTruthy();
    expect(removeSetFromWorkoutSession).not.toHaveBeenCalled();
  });
});

describe("delete_workout_session", () => {
  it("deletes the session", async () => {
    const deleteWorkoutSession = vi.fn<UserServices["deleteWorkoutSession"]>(
      () => Promise.resolve(true)
    );

    const client = await connectWithServices({ deleteWorkoutSession });

    const result = await call(client, "delete_workout_session", {
      sessionId: SESSION_ID,
    });

    expect(result.json).toStrictEqual({ deleted: true, sessionId: SESSION_ID });
    expect(deleteWorkoutSession).toHaveBeenCalledWith(SESSION_ID);
  });

  it("errors when nothing was deleted", async () => {
    const client = await connectWithServices({
      deleteWorkoutSession: () => Promise.resolve(false),
    });

    const result = await call(client, "delete_workout_session", {
      sessionId: SESSION_ID,
    });

    expect(result.isError).toBeTruthy();
    expect(result.text).toBe(
      `Workout session ${SESSION_ID} not found (it may have been deleted or belong to another user).`
    );
  });
});

const openSession = servicesSession({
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
    const startWorkoutSession = vi.fn<UserServices["startWorkoutSession"]>(() =>
      Promise.resolve(
        noted({
          resumed: false,
          session: openSession,
          status: "started" as const,
        })
      )
    );

    const client = await connectWithServices({ startWorkoutSession });

    const result = await call(client, "start_workout_session", {
      routineId: ROUTINE_ID,
    });

    expect(result.isError).toBeFalsy();
    expect(result.json).toStrictEqual({
      resumed: false,
      session: toolOpenSession,
    });
    expect(startWorkoutSession).toHaveBeenCalledWith(ROUTINE_ID);
  });

  it("returns the open session it resumed", async () => {
    const client = await connectWithServices({
      startWorkoutSession: () =>
        Promise.resolve(
          noted({
            resumed: true,
            session: openSession,
            status: "started" as const,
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
      startWorkoutSession: () =>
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
        startWorkoutSession: () =>
          Promise.resolve(noted(servicesRefusedStart(SESSION_ID, "Day A"))),
      },
      reportError
    );

    const result = await call(client, "start_workout_session", {
      routineId: ROUTINE_ID,
    });

    expect(result.isError).toBeTruthy();
    expect(result.text).toBe(
      `A workout session of routine "Day A" is already in progress (session ${SESSION_ID}): a user has at most one open workout session. Finish it with finish_workout_session (or delete_workout_session) before starting another.`
    );
    expect(reported).toStrictEqual([]);
  });

  it("refuses while a session whose Routine is gone is open", async () => {
    const client = await connectWithServices({
      startWorkoutSession: () =>
        Promise.resolve(noted(servicesRefusedStart(SESSION_ID, null))),
    });

    const result = await call(client, "start_workout_session", {
      routineId: ROUTINE_ID,
    });

    expect(result.isError).toBeTruthy();
    expect(result.text).toBe(
      `Workout session ${SESSION_ID} is already in progress: a user has at most one open workout session. Finish it with finish_workout_session (or delete_workout_session) before starting another.`
    );
  });

  it("refuses the old `workoutId` as invalid input, alone or beside `routineId` (ADR 0029)", async () => {
    const startWorkoutSession = vi.fn<UserServices["startWorkoutSession"]>();
    const client = await connectWithServices({ startWorkoutSession });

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
    expect(startWorkoutSession).not.toHaveBeenCalled();
  });

  it("rejects a routine id that isn't a uuid", async () => {
    const startWorkoutSession = vi.fn<UserServices["startWorkoutSession"]>();
    const client = await connectWithServices({ startWorkoutSession });

    const result = await call(client, "start_workout_session", {
      routineId: "nope",
    });

    expect(result.isError).toBeTruthy();
    expect(startWorkoutSession).not.toHaveBeenCalled();
  });

  it("reports a database failure as a tool error", async () => {
    const client = await connectWithServices({
      startWorkoutSession: () =>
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
      session: sessionDetail,
      status: "finished" as const,
    })
  );

describe("Exercise notes on start and finish", () => {
  const notes = [exerciseNote(BENCH.slug, "Seat on hole 4")];

  it("start_workout_session shows each Exercise's note", async () => {
    const client = await connectWithServices({
      startWorkoutSession: () =>
        Promise.resolve(
          noted(
            {
              resumed: false,
              session: openSession,
              status: "started" as const,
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
      finishWorkoutSession: () =>
        Promise.resolve(
          noted(
            {
              alreadyFinished: false,
              rotated: true,
              session: sessionDetail,
              status: "finished" as const,
            },
            notes
          )
        ),
    });

    const result = await call(client, "finish_workout_session", {
      sessionId: SESSION_ID,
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
    const finishWorkoutSession = vi.fn<UserServices["finishWorkoutSession"]>(
      finished(false, true)
    );

    const client = await connectWithServices({ finishWorkoutSession });

    const result = await call(client, "finish_workout_session", {
      sessionId: SESSION_ID,
    });

    expect(result.isError).toBeFalsy();
    expect(result.json).toStrictEqual({
      alreadyFinished: false,
      rotated: true,
      session: toolSession,
    });
    expect(finishWorkoutSession).toHaveBeenCalledWith(SESSION_ID);
  });

  it("reports rotated: false when the session's Routine is gone", async () => {
    const client = await connectWithServices({
      finishWorkoutSession: finished(false, false),
    });

    const result = await call(client, "finish_workout_session", {
      sessionId: SESSION_ID,
    });

    expect(result.json).toMatchObject({
      alreadyFinished: false,
      rotated: false,
    });
  });

  it("reports an already finished session", async () => {
    const client = await connectWithServices({
      finishWorkoutSession: finished(true, false),
    });

    const result = await call(client, "finish_workout_session", {
      sessionId: SESSION_ID,
    });

    expect(result.json).toMatchObject({
      alreadyFinished: true,
      rotated: false,
    });
  });

  it("errors for an unknown session", async () => {
    const client = await connectWithServices({
      finishWorkoutSession: () =>
        Promise.resolve(noted({ status: "not_found" as const })),
    });

    const result = await call(client, "finish_workout_session", {
      sessionId: SESSION_ID,
    });

    expect(result.isError).toBeTruthy();
    expect(result.text).toBe(
      `Workout session ${SESSION_ID} not found (it may have been deleted or belong to another user).`
    );
  });

  it("rejects a session id that isn't a uuid", async () => {
    const finishWorkoutSession = vi.fn<UserServices["finishWorkoutSession"]>();
    const client = await connectWithServices({ finishWorkoutSession });

    const result = await call(client, "finish_workout_session", {
      sessionId: "nope",
    });

    expect(result.isError).toBeTruthy();
    expect(finishWorkoutSession).not.toHaveBeenCalled();
  });

  it("reports a database failure as a tool error", async () => {
    const client = await connectWithServices({
      finishWorkoutSession: () =>
        Promise.reject(
          new Error("Failed query: ...", {
            cause: Object.assign(new Error("deadlock detected"), {
              code: "40P01",
            }),
          })
        ),
    });

    const result = await call(client, "finish_workout_session", {
      sessionId: SESSION_ID,
    });

    expect(result.isError).toBeTruthy();
    expect(result.text).toBe("deadlock detected");
  });
});
