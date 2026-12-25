import type * as Db from "@fitme/db";
import type * as WorkoutServices from "@fitme/services/workouts";
import type { RemoveSetFromWorkoutResult } from "@fitme/services/workouts";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { contextFor, inputSchemaOf, userIdFields } from "./tool-context";

const tx = { fake: "transaction" };

const db = vi.hoisted(() => ({
  asUser:
    vi.fn<
      (
        userId: string,
        edit: (transaction: typeof tx) => Promise<RemoveSetFromWorkoutResult>
      ) => Promise<RemoveSetFromWorkoutResult>
    >(),
}));

const workouts = vi.hoisted(() => ({
  removeSetFromWorkout:
    vi.fn<
      (
        transaction: typeof tx,
        userId: string,
        setId: string
      ) => Promise<RemoveSetFromWorkoutResult>
    >(),
}));

vi.mock<typeof Db | typeof db>(import("@fitme/db"), () => db);

vi.mock<typeof WorkoutServices | typeof workouts>(
  import("@fitme/services/workouts"),
  () => workouts
);

const { tool: newTool } =
  await import("../agent/tools/remove_set_from_workout");

const { tool: oldTool } =
  await import("../agent/tools/remove_set_from_workout_session");

const setId = "d0000000-0000-4000-8000-000000000001";
const input = { set_id: setId };
const alice = contextFor("user_alice");

describe.each([
  {
    finished: "The workout is already finished; nothing was removed",
    name: "remove_set_from_workout",
    tool: newTool,
  },
  {
    finished: "The workout session is already finished; nothing was removed",
    name: "remove_set_from_workout_session",
    tool: oldTool,
  },
])("$name", ({ finished, tool }) => {
  beforeEach(() => {
    db.asUser.mockImplementation(async (_userId, fn) => await fn(tx));
    workouts.removeSetFromWorkout.mockResolvedValue({
      status: "removed",
    });
  });

  it("removes the set as the Conversation's owner, in one asUser transaction", async () => {
    await expect(tool.execute(input, alice)).resolves.toStrictEqual({
      set_id: setId,
      success: true,
    });
    expect(db.asUser).toHaveBeenCalledExactlyOnceWith(
      "user_alice",
      expect.any(Function)
    );
    expect(workouts.removeSetFromWorkout).toHaveBeenCalledExactlyOnceWith(
      tx,
      "user_alice",
      setId
    );
  });

  it("acts as the owner, never the turn's caller", async () => {
    await tool.execute(input, contextFor("user_alice", "user_mallory"));

    expect(db.asUser).toHaveBeenCalledWith("user_alice", expect.any(Function));
    expect(workouts.removeSetFromWorkout).toHaveBeenCalledWith(
      tx,
      "user_alice",
      setId
    );
  });

  it("refuses to run without a Clerk User owning the Conversation", async () => {
    await expect(tool.execute(input, contextFor(null))).rejects.toThrow(
      "This Conversation has no signed-in owner"
    );
    expect(db.asUser).not.toHaveBeenCalled();
  });

  it("takes a set's uuid and nothing else", () => {
    const schema = inputSchemaOf(tool);

    expect(schema.parse({ ...input, ...userIdFields })).toStrictEqual(input);
    expect(schema.safeParse({ set_id: "latest" }).success).toBeFalsy();
  });

  it("tells the model when the Workout is finished", async () => {
    workouts.removeSetFromWorkout.mockResolvedValue({
      finishedAt: "2026-10-14T19:00:00+00:00",
      status: "workout_finished",
      workoutId: "workout_1",
    });

    await expect(tool.execute(input, alice)).resolves.toStrictEqual({
      error: finished,
    });
  });

  it("tells the model the set is gone, even when a re-run removed it", async () => {
    workouts.removeSetFromWorkout.mockResolvedValue({
      status: "not_found",
    });

    await expect(tool.execute(input, alice)).resolves.toStrictEqual({
      error: "Set not found: it doesn't exist or was already removed",
    });
  });
});
