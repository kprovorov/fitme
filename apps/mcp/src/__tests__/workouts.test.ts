import type { WorkoutSet } from "@fitme/services/workouts";
import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import { describe, expect, it, vi } from "vitest";

import type { UserServices } from "../services.js";
import {
  BENCH,
  call,
  connect,
  connectWithServices,
  exerciseNote,
  noted,
  recordingReporter,
  ROUTINE_ID,
  servicesRefusedStart,
  servicesWorkout,
  SET_ID,
  WORKOUT_ID,
} from "./harness.js";

const FINISHED_AT = "2026-10-01T11:00:00.123+00:00";

const NOT_FOUND = `Workout ${WORKOUT_ID} not found (it may have been deleted or belong to another user).`;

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

const finishedWorkout = {
  exercises: [
    { exercise_slug: BENCH.slug, id: "we-1", order: 1, sets: [loggedSet] },
    { exercise_slug: "cable-fly-legacy", id: "we-2", order: 2, sets: [] },
  ],
  finished_at: FINISHED_AT,
  id: WORKOUT_ID,
  plan: { id: "plan", name: null },
  routine: null,
  started_at: "2026-10-01T10:00:00+00:00",
  status: "finished" as const,
};

const openWorkout = {
  ...finishedWorkout,
  finished_at: null,
  routine: { id: ROUTINE_ID, name: "Day A" },
  status: "in_progress" as const,
};

const NOTES = [exerciseNote(BENCH.slug, "Seat on hole 4")];

/** What the tools add to each Exercise: its name, muscle groups and note. */
const namedExercises = [
  {
    exercise_note: "Seat on hole 4",
    exercise_slug: BENCH.slug,
    id: "we-1",
    muscle_groups: BENCH.muscle_groups,
    name: BENCH.locales.en.name,
    order: 1,
    sets: [loggedSet],
  },
  {
    exercise_note: null,
    exercise_slug: "cable-fly-legacy",
    id: "we-2",
    muscle_groups: [],
    name: "Cable fly legacy",
    order: 2,
    sets: [],
  },
];

/** Each new tool with the old one it does the same as (ADR 0036). */
const TWINS = [
  ["delete_workout", "delete_workout_session"],
  ["finish_workout", "finish_workout_session"],
  ["get_workout", "get_workout_session"],
  ["list_workouts", "list_workout_sessions"],
  ["remove_set_from_workout", "remove_set_from_workout_session"],
  ["set_workout_set_note", "set_workout_session_set_note"],
  ["start_workout", "start_workout_session"],
] as const;

const listedTool = async (name: string) => {
  const client = await connect();
  const { tools } = await client.listTools();
  const tool = tools.find((each) => each.name === name);

  if (!tool) {
    throw new Error(`${name} is not listed.`);
  }

  return tool;
};

/** An input schema without its texts, `sessionId` read as `workoutId`. */
const inputShape = (schema: Tool["inputSchema"]) =>
  JSON.stringify(schema, (key, value: unknown) =>
    key === "description" ? undefined : value
  ).replaceAll("sessionId", "workoutId");

const SESSION = /session/iu;

describe("the seven Workout tools beside the old ones", () => {
  it.each(TWINS)(
    "%s takes what %s takes, with its annotations",
    async (name, twin) => {
      const [tool, old] = [await listedTool(name), await listedTool(twin)];

      expect(tool.annotations).toStrictEqual(old.annotations);
      expect(inputShape(tool.inputSchema)).toBe(inputShape(old.inputSchema));
    }
  );

  it.each([...TWINS.map(([name]) => name), "get_exercise_history", "log_set"])(
    "%s says workout, never session",
    async (name) => {
      const tool = await listedTool(name);

      expect(JSON.stringify(tool)).not.toMatch(SESSION);
      expect(tool.description).toContain("workout");
    }
  );

  it("tells the client in the instructions that both names are one tool", async () => {
    const client = await connect();
    const instructions = client.getInstructions() ?? "";

    for (const [name, twin] of TWINS) {
      expect(instructions).toContain(`${twin} is ${name}`);
    }

    expect(instructions).toContain(
      "start_workout(routineId) -> log_set(setId, ...) for each set -> finish_workout"
    );
  });
});

describe("get_workout", () => {
  it("returns the workout, its Exercises named and with the User's notes", async () => {
    const getWorkout = vi.fn<UserServices["getWorkout"]>(() =>
      Promise.resolve(noted(servicesWorkout(finishedWorkout), NOTES))
    );

    const client = await connectWithServices({ getWorkout });

    const result = await call(client, "get_workout", { workoutId: WORKOUT_ID });

    expect(result.json).toStrictEqual({
      ...finishedWorkout,
      exercises: namedExercises,
    });
    expect(getWorkout).toHaveBeenCalledExactlyOnceWith(WORKOUT_ID);
  });

  it("errors for an unknown workout", async () => {
    const client = await connectWithServices({
      getWorkout: () => Promise.resolve(noted(null)),
    });

    const result = await call(client, "get_workout", { workoutId: WORKOUT_ID });

    expect(result).toMatchObject({ isError: true, text: NOT_FOUND });
  });
});

describe("list_workouts", () => {
  const summary = {
    completed_rep_count: 16,
    exercise_count: 2,
    finished_at: null,
    id: WORKOUT_ID,
    logged_set_count: 2,
    personal_records: [],
    plan: null,
    routine: null,
    set_count: 3,
    started_at: "2026-10-01T10:00:00+00:00",
    status: "in_progress" as const,
    trained_exercises: [{ exercise_slug: "barbell-back-squat", set_count: 2 }],
    volume: 1280,
  };

  it("passes the defaults and returns the page under `workouts`, with hasMore", async () => {
    const listWorkouts = vi.fn<UserServices["listWorkouts"]>(() =>
      Promise.resolve({ total: 21, workouts: [servicesWorkout(summary)] })
    );

    const client = await connectWithServices({ listWorkouts });

    const result = await call(client, "list_workouts");

    expect(listWorkouts).toHaveBeenCalledExactlyOnceWith({
      limit: 20,
      offset: 0,
      status: "all",
    });
    expect(result.json).toStrictEqual({
      hasMore: true,
      limit: 20,
      offset: 0,
      total: 21,
      workouts: [summary],
    });
  });

  it("passes the page and the status filter on, and reports the last page", async () => {
    const listWorkouts = vi.fn<UserServices["listWorkouts"]>(() =>
      Promise.resolve({ total: 6, workouts: [servicesWorkout(summary)] })
    );

    const client = await connectWithServices({ listWorkouts });
    const page = { limit: 5, offset: 5, status: "in_progress" };

    const result = await call(client, "list_workouts", page);

    expect(listWorkouts).toHaveBeenCalledExactlyOnceWith(page);
    expect(result.json).toMatchObject({ hasMore: false, total: 6 });
  });
});

describe("start_workout", () => {
  it.each([false, true])(
    "returns the workout it started or resumed (resumed: %s)",
    async (resumed) => {
      const startWorkout = vi.fn<UserServices["startWorkout"]>(() =>
        Promise.resolve(
          noted(
            {
              resumed,
              status: "started" as const,
              workout: servicesWorkout(openWorkout),
            },
            NOTES
          )
        )
      );

      const client = await connectWithServices({ startWorkout });

      const result = await call(client, "start_workout", {
        routineId: ROUTINE_ID,
      });

      expect(result.json).toStrictEqual({
        resumed,
        workout: { ...openWorkout, exercises: namedExercises },
      });
      expect(startWorkout).toHaveBeenCalledExactlyOnceWith(ROUTINE_ID);
    }
  );

  it("errors for a Routine it can't start", async () => {
    const client = await connectWithServices({
      startWorkout: () =>
        Promise.resolve(noted({ status: "not_found" as const })),
    });

    const result = await call(client, "start_workout", {
      routineId: ROUTINE_ID,
    });

    expect(result).toMatchObject({
      isError: true,
      text: `Routine ${ROUTINE_ID} not found (its plan may have been deleted or belong to another user, or update_plan replaced it — get_plan returns the current routine ids).`,
    });
  });

  it.each([
    [
      "Day A",
      `A workout of routine "Day A" is already in progress (workout ${WORKOUT_ID})`,
    ],
    [null, `Workout ${WORKOUT_ID} is already in progress`],
  ])(
    "refuses, unreported, while another workout is open (Routine: %s)",
    async (routineName, says) => {
      const { reportError, reported } = recordingReporter();

      const client = await connectWithServices(
        {
          startWorkout: () =>
            Promise.resolve(
              noted(servicesRefusedStart(WORKOUT_ID, routineName))
            ),
        },
        reportError
      );

      const result = await call(client, "start_workout", {
        routineId: ROUTINE_ID,
      });

      expect(result).toMatchObject({
        isError: true,
        text: `${says}: a user has at most one open workout. Finish it with finish_workout (or delete_workout) before starting another.`,
      });
      expect(reported).toStrictEqual([]);
    }
  );

  it.each(["sessionId", "workoutId"])(
    "refuses an unknown `%s` beside `routineId`, as its twin does",
    async (unknown) => {
      const startWorkout = vi.fn<UserServices["startWorkout"]>();
      const client = await connectWithServices({ startWorkout });

      const args = { routineId: ROUTINE_ID, [unknown]: WORKOUT_ID };

      const results = [
        await call(client, "start_workout", args),
        await call(client, "start_workout_session", args),
      ];

      for (const result of results) {
        expect(result.isError).toBeTruthy();
        expect(result.text).toContain(unknown);
      }

      expect(startWorkout).not.toHaveBeenCalled();
    }
  );
});

describe("finish_workout", () => {
  it.each([
    [false, true],
    [false, false],
    [true, false],
  ])(
    "returns the finished workout (alreadyFinished: %s, rotated: %s)",
    async (alreadyFinished, rotated) => {
      const finishWorkout = vi.fn<UserServices["finishWorkout"]>(() =>
        Promise.resolve(
          noted(
            {
              alreadyFinished,
              rotated,
              status: "finished" as const,
              workout: servicesWorkout(finishedWorkout),
            },
            NOTES
          )
        )
      );

      const client = await connectWithServices({ finishWorkout });

      const result = await call(client, "finish_workout", {
        workoutId: WORKOUT_ID,
      });

      expect(result.json).toStrictEqual({
        alreadyFinished,
        rotated,
        workout: { ...finishedWorkout, exercises: namedExercises },
      });
      expect(finishWorkout).toHaveBeenCalledExactlyOnceWith(WORKOUT_ID);
    }
  );

  it("errors for an unknown workout", async () => {
    const client = await connectWithServices({
      finishWorkout: () =>
        Promise.resolve(noted({ status: "not_found" as const })),
    });

    const result = await call(client, "finish_workout", {
      workoutId: WORKOUT_ID,
    });

    expect(result).toMatchObject({ isError: true, text: NOT_FOUND });
  });
});

describe("delete_workout", () => {
  it("deletes the workout", async () => {
    const deleteWorkout = vi.fn<UserServices["deleteWorkout"]>(() =>
      Promise.resolve(true)
    );

    const client = await connectWithServices({ deleteWorkout });

    const result = await call(client, "delete_workout", {
      workoutId: WORKOUT_ID,
    });

    expect(result.json).toStrictEqual({ deleted: true, workoutId: WORKOUT_ID });
    expect(deleteWorkout).toHaveBeenCalledExactlyOnceWith(WORKOUT_ID);
  });

  it("errors when nothing was deleted", async () => {
    const client = await connectWithServices({
      deleteWorkout: () => Promise.resolve(false),
    });

    const result = await call(client, "delete_workout", {
      workoutId: WORKOUT_ID,
    });

    expect(result).toMatchObject({ isError: true, text: NOT_FOUND });
  });
});

describe("a Workout tool given its twin's `sessionId`", () => {
  it.each(["delete_workout", "finish_workout", "get_workout"])(
    "%s refuses it before calling a service",
    async (name) => {
      // an unfaked service fails the call with another message
      const client = await connectWithServices({});

      const result = await call(client, name, { sessionId: WORKOUT_ID });

      expect(result.isError).toBeTruthy();
      expect(result.text).toContain("Input validation error");
      expect(result.text).toContain("workoutId");
    }
  );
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
      `Set ${SET_ID} not found. Use the set ids from get_workout (workout_exercise_sets.id).`
    );
  });

  it("refuses to log into a finished workout", async () => {
    const client = await connectWithServices({
      logSet: () =>
        Promise.resolve({
          finishedAt: FINISHED_AT,
          status: "workout_finished" as const,
          workoutId: WORKOUT_ID,
        }),
    });

    const result = await call(client, "log_set", args);

    expect(result.isError).toBeTruthy();
    expect(result.text).toBe(
      `Workout ${WORKOUT_ID} was finished at ${FINISHED_AT}; its sets can no longer be logged.`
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

describe("remove_set_from_workout", () => {
  it("removes the set", async () => {
    const removeSetFromWorkout = vi.fn<UserServices["removeSetFromWorkout"]>(
      () => Promise.resolve({ status: "removed" })
    );

    const client = await connectWithServices({ removeSetFromWorkout });

    const result = await call(client, "remove_set_from_workout", {
      setId: SET_ID,
    });

    expect(result.json).toStrictEqual({ removed: true, setId: SET_ID });
    expect(removeSetFromWorkout).toHaveBeenCalledExactlyOnceWith(SET_ID);
  });

  it.each([
    [
      { status: "not_found" as const },
      `Set ${SET_ID} not found. Use the set ids from get_workout (workout_exercise_sets.id).`,
    ],
    [
      {
        finishedAt: FINISHED_AT,
        status: "workout_finished" as const,
        workoutId: WORKOUT_ID,
      },
      `Workout ${WORKOUT_ID} was finished at ${FINISHED_AT}; its sets can no longer be removed.`,
    ],
  ])(
    "refuses, unreported, a set it can't remove: %o",
    async (refusal, says) => {
      const { reportError, reported } = recordingReporter();

      const client = await connectWithServices(
        { removeSetFromWorkout: () => Promise.resolve(refusal) },
        reportError
      );

      const result = await call(client, "remove_set_from_workout", {
        setId: SET_ID,
      });

      expect(result).toMatchObject({ isError: true, text: says });
      expect(reported).toStrictEqual([]);
    }
  );
});
