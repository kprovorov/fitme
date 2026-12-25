import { randomUUID } from "node:crypto";

import { asUser, withService, workouts } from "@fitme/db";
import type { Transaction } from "@fitme/db";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { getExerciseHistory } from "../src/exercises";
import { createPlan } from "../src/plans";
import * as sessionServices from "../src/workout-sessions";
import { deleteTestUsers } from "./delete-test-users";

/**
 * The Workout Session names (ADR 0036): each old function answers exactly what
 * it did before the Workouts module, its refusals included, until every app
 * has moved. Through asUser and withService, against a local Supabase stack
 * via the Supavisor pooler as the fitme login. Goes with the old module.
 */

const runId = randomUUID().replaceAll("-", "").slice(0, 12);
const benchSlug = `test-wrap-bench-${runId}`;
const squatSlug = `test-wrap-squat-${runId}`;

const users: string[] = [];
let owner = "";
let routineA = "";
let routineB = "";

const NOT_FOUND = { status: "not_found" };
const anyString: unknown = expect.any(String);

const as = async <T>(fn: (tx: Transaction) => Promise<T>) =>
  await asUser(owner, fn);

const start = async (routineId = routineA) => {
  const result = await as(
    async (tx) => await sessionServices.startWorkoutSession(tx, routineId)
  );

  if (result.status !== "started") {
    throw new Error(`Expected a session, got ${result.status}`);
  }

  return result.session;
};

const finish = async (sessionId: string) =>
  await as(
    async (tx) => await sessionServices.finishWorkoutSession(tx, sessionId)
  );

const read = async (sessionId: string) =>
  await as(
    async (tx) => await sessionServices.getWorkoutSession(tx, sessionId)
  );

const log = async (setId: string) =>
  await as(
    async (tx) =>
      await sessionServices.logSet(tx, {
        repsCompleted: 8,
        setId,
        weightCompleted: 60,
      })
  );

/** Moves a Workout Session's start far enough back to be forgotten. */
const forget = async (sessionId: string) =>
  await withService(
    async (tx) =>
      await tx
        .update(workouts)
        .set({ startedAt: "2026-10-01T10:00:00Z" })
        .where(eq(workouts.id, sessionId))
  );

/** Every edit of a Workout Session by its old name, on one of its Exercises. */
const edits = {
  addExercise: async (tx: Transaction, sessionId: string) =>
    await sessionServices.addExerciseToWorkoutSession(tx, owner, {
      exerciseSlug: squatSlug,
      sessionId,
    }),
  addSet: async (tx: Transaction, sessionExerciseId: string) =>
    await sessionServices.addSetToWorkoutSessionExercise(tx, owner, {
      repsCompleted: 6,
      sessionExerciseId,
      weightCompleted: 62.5,
    }),
  removeExercise: async (tx: Transaction, sessionExerciseId: string) =>
    await sessionServices.removeExerciseFromWorkoutSession(
      tx,
      owner,
      sessionExerciseId
    ),
  removeSet: async (tx: Transaction, setId: string) =>
    await sessionServices.removeSetFromWorkoutSession(tx, owner, setId),
  replaceExercise: async (tx: Transaction, sessionExerciseId: string) =>
    await sessionServices.replaceExerciseInWorkoutSession(tx, owner, {
      exerciseSlug: squatSlug,
      sessionExerciseId,
    }),
};

describe("the Workout Session names", () => {
  beforeEach(async () => {
    owner = `user_svcWrapOwner${runId}${users.length}`;
    users.push(owner);

    const exercises = [
      {
        exercise_slug: benchSlug,
        sets: [
          {
            reps_recommended: 8,
            rest_recommended: 90,
            weight_recommended: 60,
          },
        ],
      },
    ];

    const plan = await as(
      async (tx) =>
        await createPlan(tx, owner, {
          description: "",
          frequency: 3,
          name: "Wrapped plan",
          routines: [
            { description: "", exercises, name: "Day A" },
            { description: "", exercises, name: "Day B" },
          ],
        })
    );

    [routineA, routineB] = plan.routines.map(({ id }) => id);
  });

  afterAll(async () => {
    await deleteTestUsers(users);
  });

  it("keeps every name the module had", () => {
    expect(Object.keys(sessionServices).toSorted()).toStrictEqual([
      "MAX_PREVIOUS_SET_NUMBER",
      "addExerciseToWorkoutSession",
      "addSetToWorkoutSessionExercise",
      "closeForgottenWorkoutSession",
      "deleteWorkoutSession",
      "finishForgottenWorkoutSession",
      "finishWorkoutSession",
      "getPreviousSets",
      "getWorkoutSession",
      "listForgottenWorkoutSessions",
      "listWorkoutHistory",
      "listWorkoutSessions",
      "logSet",
      "removeExerciseFromWorkoutSession",
      "removeSetFromWorkoutSession",
      "replaceExerciseInWorkoutSession",
      "setWorkoutSessionSetNote",
      "startWorkoutSession",
      "withPersonalRecords",
      "withPreviousSets",
    ]);
  });

  it("starts, resumes and refuses with `session` and `session_in_progress`", async () => {
    const session = await start();
    const { startWorkoutSession } = sessionServices;

    await expect(
      as(async (tx) => await startWorkoutSession(tx, routineA))
    ).resolves.toStrictEqual({ resumed: true, session, status: "started" });
    await expect(
      as(async (tx) => await startWorkoutSession(tx, routineB))
    ).resolves.toStrictEqual({
      routineName: "Day A",
      sessionId: session.id,
      status: "session_in_progress",
    });
    await expect(
      as(async (tx) => await startWorkoutSession(tx, randomUUID()))
    ).resolves.toStrictEqual(NOT_FOUND);
  });

  it("finishes with `session`", async () => {
    const { id } = await start();

    const finished = await finish(id);
    const session = await read(id);

    expect(session).toMatchObject({ id, status: "finished" });
    expect(finished).toStrictEqual({
      alreadyFinished: false,
      rotated: true,
      session,
      status: "finished",
    });
    await expect(finish(randomUUID())).resolves.toStrictEqual(NOT_FOUND);
  });

  it("lists sessions under `sessions`, and deletes one", async () => {
    const { id } = await start();
    await finish(id);
    const session = await read(id);

    await expect(
      as(
        async (tx) =>
          await sessionServices.listWorkoutSessions(tx, {
            limit: 20,
            offset: 0,
            status: "finished",
          })
      )
    ).resolves.toStrictEqual({
      sessions: [expect.objectContaining({ id, set_count: 1 })],
      total: 1,
    });
    await expect(
      as(
        async (tx) => await sessionServices.listWorkoutHistory(tx, { limit: 5 })
      )
    ).resolves.toStrictEqual([session]);

    const deleted = await as(async (tx) => [
      await sessionServices.deleteWorkoutSession(tx, id),
      await sessionServices.deleteWorkoutSession(tx, id),
    ]);

    expect(deleted).toStrictEqual([true, false]);
    await expect(read(id)).resolves.toBeNull();
  });

  it("adds Previous sets and Personal records to a session", async () => {
    const first = await start();
    await log(first.exercises[0].sets[0].id);
    await finish(first.id);
    const session = await start();

    const previousSets = [
      { number: 1, reps_completed: 8, weight_completed: 60 },
    ];

    const answers = await as(async (tx) => ({
      map: await sessionServices.getPreviousSets(tx, owner, session.id, [
        benchSlug,
      ]),
      previous: await sessionServices.withPreviousSets(tx, owner, session),
      records: await sessionServices.withPersonalRecords(tx, owner, session),
    }));

    expect(answers).toStrictEqual({
      map: new Map([[benchSlug, previousSets]]),
      previous: {
        ...session,
        exercises: [{ ...session.exercises[0], previous_sets: previousSets }],
      },
      records: { ...session, personal_records: [] },
    });
  });

  it("answers an Exercise's history flat, by `session_id` and `session_exercise_id`", async () => {
    const { exercises, id, plan, routine, started_at } = await start();
    const [bench] = exercises;
    await log(bench.sets[0].id);

    const page = await as(
      async (tx) =>
        await getExerciseHistory(tx, owner, {
          exerciseSlug: benchSlug,
          limit: 5,
          offset: 0,
        })
    );

    const set = {
      id: bench.sets[0].id,
      logged_at: anyString,
      note: null,
      order: 1,
      reps_completed: 8,
      reps_recommended: 8,
      weight_completed: 60,
      weight_recommended: 60,
    };

    const entry = {
      finished_at: null,
      session_exercise_id: bench.id,
      session_id: id,
      started_at,
      plan,
      routine,
      sets: [set],
    };

    expect(page).toStrictEqual({ entries: [entry], total: 1 });
    // MCP serialises the entries as they are: the same keys, in the same order
    expect(Object.keys(page.entries[0])).toStrictEqual(Object.keys(entry));
    expect(Object.keys(page.entries[0].sets[0])).toStrictEqual(
      Object.keys(set)
    );
  });

  it("logs a set and sets its note", async () => {
    const { exercises } = await start();
    const [set] = exercises[0].sets;

    await expect(log(set.id)).resolves.toStrictEqual({
      set: {
        ...set,
        logged_at: anyString,
        reps_completed: 8,
        weight_completed: 60,
      },
      status: "logged",
    });
    await expect(
      as(
        async (tx) =>
          await sessionServices.setWorkoutSessionSetNote(tx, owner, {
            expectedNote: null,
            note: "Slow",
            setId: set.id,
          })
      )
    ).resolves.toMatchObject({
      set: { id: set.id, note: "Slow" },
      status: "saved",
    });
  });

  it("edits an open session by `sessionId` and `sessionExerciseId`", async () => {
    const { exercises, id } = await start();
    const [bench] = exercises;

    await expect(
      as(async (tx) => await edits.addExercise(tx, id))
    ).resolves.toStrictEqual({
      exercise: {
        exercise_slug: squatSlug,
        id: anyString,
        order: 2,
        sets: [],
      },
      status: "added",
    });
    await expect(
      as(async (tx) => await edits.addSet(tx, bench.id))
    ).resolves.toMatchObject({
      set: { order: 2, reps_completed: 6, weight_completed: 62.5 },
      status: "added",
    });
    await expect(
      as(async (tx) => await edits.replaceExercise(tx, bench.id))
    ).resolves.toMatchObject({
      exercise: { exercise_slug: squatSlug, id: bench.id },
      status: "replaced",
    });
    await expect(
      as(async (tx) => await edits.removeSet(tx, bench.sets[0].id))
    ).resolves.toStrictEqual({ status: "removed" });
    await expect(
      as(async (tx) => await edits.removeExercise(tx, bench.id))
    ).resolves.toStrictEqual({ status: "removed" });
  });

  it("refuses edits of a finished session with `session_finished`", async () => {
    const { exercises, id } = await start();
    const [bench] = exercises;
    await finish(id);
    const session = await read(id);

    const refusal = {
      finishedAt: session?.finished_at,
      status: "session_finished",
    };

    await expect(log(bench.sets[0].id)).resolves.toStrictEqual({
      ...refusal,
      sessionId: id,
    });
    // The one refusal that never named the session
    await expect(
      as(async (tx) => await edits.addExercise(tx, id))
    ).resolves.toStrictEqual(refusal);

    const refused = await as(async (tx) => [
      await edits.addSet(tx, bench.id),
      await edits.replaceExercise(tx, bench.id),
      await edits.removeSet(tx, bench.sets[0].id),
      await edits.removeExercise(tx, bench.id),
    ]);

    expect(refused).toStrictEqual(
      refused.map(() => ({ ...refusal, sessionId: id }))
    );
  });

  it("finds no session for an unknown id", async () => {
    const unknown = randomUUID();

    await expect(log(unknown)).resolves.toStrictEqual(NOT_FOUND);

    const answers = await as(async (tx) => [
      await edits.addExercise(tx, unknown),
      await edits.addSet(tx, unknown),
      await edits.replaceExercise(tx, unknown),
      await edits.removeSet(tx, unknown),
      await edits.removeExercise(tx, unknown),
    ]);

    expect(answers).toStrictEqual(answers.map(() => NOT_FOUND));
  });

  it("lists and closes Forgotten Workout Sessions", async () => {
    const { id } = await start();
    await forget(id);

    const answers = await withService(async (tx) => ({
      finished: await sessionServices.finishForgottenWorkoutSession(tx, id),
      listed: await sessionServices.listForgottenWorkoutSessions(tx, {
        userIds: [owner],
      }),
      // After the two reads: nothing is logged, so closing it discards it
      closed: await sessionServices.closeForgottenWorkoutSession(tx, id),
    }));

    expect(answers).toStrictEqual({
      closed: { status: "discarded" },
      finished: { status: "left_alone" },
      listed: [id],
    });
  });
});
