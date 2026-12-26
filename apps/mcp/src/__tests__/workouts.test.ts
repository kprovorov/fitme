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
  SET_ID,
  testLibrary,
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

  it("still answers, with slug-derived names, when the library fails, and reports it", async () => {
    const { reportError, reported } = recordingReporter();
    const library = testLibrary({ loads: "fail", reportError });

    const client = await connectWithServices(
      {
        getWorkout: () =>
          Promise.resolve(noted(servicesWorkout(finishedWorkout))),
      },
      reportError,
      library
    );

    const result = await call(client, "get_workout", { workoutId: WORKOUT_ID });

    expect(result.isError).toBeFalsy();
    expect(result.json).toMatchObject({
      exercises: [
        { muscle_groups: [], name: "Bench press" },
        { name: "Cable fly legacy" },
      ],
    });
    expect(reported).toStrictEqual([LIBRARY_OUTAGE]);
  });

  it("shows the note on an Exercise the Library doesn't know", async () => {
    const client = await connectWithServices({
      getWorkout: () =>
        Promise.resolve(
          noted(servicesWorkout(finishedWorkout), [
            exerciseNote("cable-fly-legacy", "Stand in the middle"),
          ])
        ),
    });

    const result = await call(client, "get_workout", { workoutId: WORKOUT_ID });

    expect(result.json).toMatchObject({
      exercises: [
        { exercise_note: null, exercise_slug: BENCH.slug },
        {
          exercise_note: "Stand in the middle",
          exercise_slug: "cable-fly-legacy",
        },
      ],
    });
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

  it("returns an empty page for an offset past the end", async () => {
    const client = await connectWithServices({
      listWorkouts: () => Promise.resolve({ total: 3, workouts: [] }),
    });

    const result = await call(client, "list_workouts", {
      offset: 20,
      status: "finished",
    });

    expect(result.json).toStrictEqual({
      hasMore: false,
      limit: 20,
      offset: 20,
      total: 3,
      workouts: [],
    });
  });

  it("rejects a page size over the maximum", async () => {
    const listWorkouts = vi.fn<UserServices["listWorkouts"]>();
    const client = await connectWithServices({ listWorkouts });

    const result = await call(client, "list_workouts", { limit: 101 });

    expect(result.isError).toBeTruthy();
    expect(listWorkouts).not.toHaveBeenCalled();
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

  it("refuses the old `workoutId` as invalid input, alone or beside `routineId` (ADR 0029)", async () => {
    const startWorkout = vi.fn<UserServices["startWorkout"]>();
    const client = await connectWithServices({ startWorkout });

    const old = await call(client, "start_workout", { workoutId: ROUTINE_ID });

    const both = await call(client, "start_workout", {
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

    const result = await call(client, "start_workout", { routineId: "nope" });

    expect(result.isError).toBeTruthy();
    expect(startWorkout).not.toHaveBeenCalled();
  });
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

describe("an id that isn't a uuid", () => {
  it.each([
    ["delete_workout", "workoutId"],
    ["finish_workout", "workoutId"],
    ["get_workout", "workoutId"],
    ["remove_set_from_workout", "setId"],
  ])("is refused by %s before it calls a service", async (name, id) => {
    // an unfaked service fails the call with another message
    const client = await connectWithServices({});

    const result = await call(client, name, { [id]: "nope" });

    expect(result.isError).toBeTruthy();
    expect(result.text).toContain("Input validation error");
    expect(result.text).toContain(id);
  });
});

describe("a database failure", () => {
  const fail = () =>
    Promise.reject(
      new Error("Failed query: ...", {
        cause: Object.assign(new Error("deadlock detected"), {
          code: "40P01",
        }),
      })
    );

  it.each([
    ["finish_workout", { workoutId: WORKOUT_ID }, { finishWorkout: fail }],
    [
      "log_set",
      { repsCompleted: 8, setId: SET_ID, weightCompleted: 62.5 },
      { logSet: fail },
    ],
    ["start_workout", { routineId: ROUTINE_ID }, { startWorkout: fail }],
  ])("is a tool error of %s", async (name, args, services) => {
    const client = await connectWithServices(services);

    const result = await call(client, name, args);

    expect(result.isError).toBeTruthy();
    expect(result.text).toBe("deadlock detected");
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
});

describe("remove_set_from_workout", () => {
  it("says what a removal does, that the Plan isn't changed, and promises no later offer", async () => {
    const client = await connectWithServices({});
    const { tools } = await client.listTools();

    const description =
      tools.find(({ name }) => name === "remove_set_from_workout")
        ?.description ?? "";

    expect(
      [
        "The plan isn't changed",
        "cannot be undone",
        "a finished workout can't be changed",
        "unknown or already removed set is an error",
        "keep their ids and their `order`",
        "count sets by position",
      ].filter((phrase) => !description.includes(phrase))
    ).toStrictEqual([]);
    expect(description).not.toMatch(/offer/iu);
  });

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
