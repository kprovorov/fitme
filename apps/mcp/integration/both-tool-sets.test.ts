import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { beforeEach, describe, expect, it } from "vitest";

import {
  callError,
  callOk,
  connectAs,
  createTestUser,
  pickExercises,
  planInput,
} from "./setup.js";
import type {
  PlanDetail,
  SessionDetail,
  SessionPage,
  WorkoutPage,
} from "./setup.js";

const NOTE = "Grip slipped";

/**
 * The Workout tools and the old session tools are the same tools under two
 * names until the old ones go (ADR 0036): a Workout started with one set is
 * logged, read and finished with the other.
 */
describe("both sets of workout tools against the local stack", () => {
  let client: Client;
  let plan: PlanDetail;

  const startNew = async () => {
    const { workout } = await callOk<{ workout: SessionDetail }>(
      client,
      "start_workout",
      { routineId: plan.routines[0]?.id }
    );

    return workout;
  };

  const startOld = async () => {
    const { session } = await callOk<{ session: SessionDetail }>(
      client,
      "start_workout_session",
      { routineId: plan.routines[0]?.id }
    );

    return session;
  };

  /**
   * Logs and notes the first Exercise's first set and removes its second, with
   * the note and removal tools given; answers the sets it should be left with.
   */
  const editSets = async (
    { exercises }: SessionDetail,
    tools: { note: string; remove: string }
  ) => {
    const [first, second] = exercises[0]?.sets ?? [];

    await callOk(client, "log_set", {
      repsCompleted: 8,
      setId: first?.id,
      weightCompleted: 60,
    });
    await callOk(client, tools.note, {
      expectedNote: "",
      note: NOTE,
      setId: first?.id,
    });
    await callOk(client, tools.remove, { setId: second?.id });

    return [
      expect.objectContaining({
        id: first?.id,
        note: NOTE,
        reps_completed: 8,
        weight_completed: 60,
      }),
    ];
  };

  beforeEach(async () => {
    client = await connectAs(createTestUser("both"));
    plan = await callOk<PlanDetail>(
      client,
      "create_plan",
      planInput(await pickExercises(client))
    );
  });

  it("logs, finishes and reads with the old tools a workout started with the new ones", async () => {
    const workout = await startNew();

    const sets = await editSets(workout, {
      note: "set_workout_session_set_note",
      remove: "remove_set_from_workout_session",
    });

    const finished = await callOk<{ session: SessionDetail }>(
      client,
      "finish_workout_session",
      { sessionId: workout.id }
    );

    expect(finished).toMatchObject({
      alreadyFinished: false,
      rotated: true,
      session: { id: workout.id, status: "finished" },
    });
    expect(finished.session.exercises[0]?.sets).toStrictEqual(sets);
    await expect(
      callOk(client, "get_workout_session", { sessionId: workout.id })
    ).resolves.toStrictEqual(finished.session);
  });

  it("logs, finishes and reads with the new tools a workout started with the old ones", async () => {
    const session = await startOld();

    const sets = await editSets(session, {
      note: "set_workout_set_note",
      remove: "remove_set_from_workout",
    });

    const finished = await callOk<{ workout: SessionDetail }>(
      client,
      "finish_workout",
      { workoutId: session.id }
    );

    expect(finished).toMatchObject({
      alreadyFinished: false,
      rotated: true,
      workout: { id: session.id, status: "finished" },
    });
    expect(finished.workout.exercises[0]?.sets).toStrictEqual(sets);
    await expect(
      callOk(client, "get_workout", { workoutId: session.id })
    ).resolves.toStrictEqual(finished.workout);
  });

  it("starts and finishes one workout however many names ask", async () => {
    const workout = await startNew();

    await expect(startOld()).resolves.toStrictEqual(workout);
    await expect(
      callError(client, "start_workout", { routineId: plan.routines[1]?.id })
    ).resolves.toContain('A workout of routine "Day A" is already in progress');

    const { session } = await callOk<{ session: SessionDetail }>(
      client,
      "finish_workout_session",
      { sessionId: workout.id }
    );

    await expect(
      callOk(client, "finish_workout", { workoutId: workout.id })
    ).resolves.toStrictEqual({
      alreadyFinished: true,
      rotated: false,
      workout: session,
    });
  });

  it("lists the same workouts under either name", async () => {
    const workout = await startNew();

    const { workouts, ...page } = await callOk<WorkoutPage>(
      client,
      "list_workouts",
      { status: "in_progress" }
    );

    expect(workouts).toStrictEqual([
      expect.objectContaining({ id: workout.id, status: "in_progress" }),
    ]);
    await expect(
      callOk<SessionPage>(client, "list_workout_sessions", {
        status: "in_progress",
      })
    ).resolves.toStrictEqual({ ...page, sessions: workouts });
  });

  it("deletes a workout for both names", async () => {
    const workout = await startOld();

    await expect(
      callOk(client, "delete_workout", { workoutId: workout.id })
    ).resolves.toStrictEqual({ deleted: true, workoutId: workout.id });
    await expect(
      callError(client, "get_workout_session", { sessionId: workout.id })
    ).resolves.toContain("not found");
    await expect(
      callError(client, "delete_workout_session", { sessionId: workout.id })
    ).resolves.toContain("not found");
  });
});
