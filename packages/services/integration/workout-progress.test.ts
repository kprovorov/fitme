import { randomUUID } from "node:crypto";

import {
  asUser,
  withService,
  workoutExerciseSets,
  workoutExercises,
  workoutProgress,
  workouts,
} from "@fitme/db";
import { eq, sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

import { deleteTestUsers } from "./delete-test-users";

const users: string[] = [];

const seed = async () => {
  const user = `user_progress${randomUUID().replaceAll("-", "")}`;
  users.push(user);

  return await withService(async (tx) => {
    const seededWorkouts = await tx
      .insert(workouts)
      .values(
        [0, 1].map(() => ({
          finishedAt: "2026-10-31T11:00:00Z",
          startedAt: "2026-10-31T10:00:00Z",
          userId: user,
        }))
      )
      .returning();

    const exercises = await tx
      .insert(workoutExercises)
      .values(
        seededWorkouts.map((workout) => ({
          exerciseSlug: "progress-fixture",
          order: 1,
          workoutId: workout.id,
        }))
      )
      .returning();

    return { exercises, seededWorkouts, user };
  });
};

const progress = async (user: string) =>
  await asUser(user, (tx) => tx.select().from(workoutProgress));

const addSet = async (user: string, exercise: string, reps: number | null) =>
  await asUser(user, async (tx) => {
    const [set] = await tx
      .insert(workoutExerciseSets)
      .values({
        order: 1,
        repsCompleted: reps,
        workoutExerciseId: exercise,
      })
      .returning();

    return set;
  });

const counts = async (user: string) => {
  const rows = await progress(user);

  return Object.fromEntries(
    rows.map((row) => [row.workoutId, row.completedSetCount])
  );
};

describe("server-maintained Workout qualification", () => {
  afterAll(async () => {
    await deleteTestUsers(users);
  });

  it("tracks positive Set transitions, repeated edits, moves and deletes exactly once", async () => {
    const { user, seededWorkouts, exercises } = await seed();
    const [first, second] = seededWorkouts;
    const [exercise, destination] = exercises;
    await expect(counts(user)).resolves.toStrictEqual({
      [first.id]: 0,
      [second.id]: 0,
    });
    const empty = await addSet(user, exercise.id, null);
    await addSet(user, exercise.id, 0);
    const positive = await addSet(user, exercise.id, 8);
    await expect(counts(user)).resolves.toStrictEqual({
      [first.id]: 1,
      [second.id]: 0,
    });
    await asUser(user, async (tx) => {
      await tx
        .update(workoutExerciseSets)
        .set({ repsCompleted: 12 })
        .where(eq(workoutExerciseSets.id, positive.id));
      await tx
        .update(workoutExerciseSets)
        .set({ repsCompleted: 4 })
        .where(eq(workoutExerciseSets.id, empty.id));
    });
    await expect(counts(user)).resolves.toStrictEqual({
      [first.id]: 2,
      [second.id]: 0,
    });
    await asUser(user, (tx) =>
      tx
        .update(workoutExerciseSets)
        .set({
          workoutExerciseId: destination.id,
        })
        .where(eq(workoutExerciseSets.id, positive.id))
    );
    await expect(counts(user)).resolves.toStrictEqual({
      [first.id]: 1,
      [second.id]: 1,
    });
    await asUser(user, (tx) =>
      tx
        .update(workoutExerciseSets)
        .set({ repsCompleted: 0 })
        .where(eq(workoutExerciseSets.id, empty.id))
    );
    await asUser(user, (tx) =>
      tx
        .delete(workoutExerciseSets)
        .where(eq(workoutExerciseSets.id, positive.id))
    );
    await expect(counts(user)).resolves.toStrictEqual({
      [first.id]: 0,
      [second.id]: 0,
    });
  });

  it("moves an Exercise's cached count and handles both cascade levels", async () => {
    const { user, seededWorkouts, exercises } = await seed();
    const [first, second] = seededWorkouts;
    const [exercise] = exercises;
    await addSet(user, exercise.id, 8);
    await addSet(user, exercise.id, 5);
    await asUser(user, (tx) =>
      tx
        .update(workoutExercises)
        .set({
          workoutId: second.id,
        })
        .where(eq(workoutExercises.id, exercise.id))
    );
    await expect(counts(user)).resolves.toStrictEqual({
      [first.id]: 0,
      [second.id]: 2,
    });
    await asUser(user, (tx) =>
      tx.delete(workoutExercises).where(eq(workoutExercises.id, exercise.id))
    );
    await expect(counts(user)).resolves.toStrictEqual({
      [first.id]: 0,
      [second.id]: 0,
    });
    await addSet(user, exercises[1].id, 3);
    await asUser(user, (tx) =>
      tx.delete(workouts).where(eq(workouts.id, second.id))
    );
    await expect(counts(user)).resolves.toStrictEqual({ [first.id]: 0 });
  });

  it("follows Workout metadata and keeps qualification User-owned", async () => {
    const { user, seededWorkouts, exercises } = await seed();
    const intruder = `user_progress${randomUUID().replaceAll("-", "")}`;
    users.push(intruder);
    await addSet(user, exercises[0].id, 8);
    await asUser(user, (tx) =>
      tx
        .update(workouts)
        .set({ finishedAt: null, startedAt: "2026-10-30T10:00:00Z" })
        .where(eq(workouts.id, seededWorkouts[0].id))
    );
    const userProgress = await progress(user);
    expect(
      userProgress.find((row) => row.workoutId === seededWorkouts[0].id)
    ).toMatchObject({
      completedSetCount: 1,
      finishedAt: null,
      startedAt: "2026-10-30 10:00:00+00",
    });
    await expect(progress(intruder)).resolves.toStrictEqual([]);
    await withService((tx) =>
      tx
        .update(workouts)
        .set({ userId: intruder })
        .where(eq(workouts.id, seededWorkouts[0].id))
    );
    const intruderProgress = await progress(intruder);
    expect(intruderProgress.map((row) => row.completedSetCount)).toStrictEqual([
      1,
    ]);
    const remainingProgress = await progress(user);
    expect(remainingProgress.map((row) => row.workoutId)).toStrictEqual([
      seededWorkouts[1].id,
    ]);
  });

  it("rolls counters back with a rejected source transaction", async () => {
    const { user, seededWorkouts, exercises } = await seed();
    await expect(
      asUser(user, async (tx) => {
        await tx.insert(workoutExerciseSets).values({
          order: 1,
          repsCompleted: 8,
          workoutExerciseId: exercises[0].id,
        });
        throw new Error("roll back fixture");
      })
    ).rejects.toThrow("roll back fixture");
    await expect(counts(user)).resolves.toStrictEqual({
      [seededWorkouts[0].id]: 0,
      [seededWorkouts[1].id]: 0,
    });
  });

  it("serializes concurrent Set increments and an Exercise move without losing counts", async () => {
    const { user, seededWorkouts, exercises } = await seed();
    await Promise.all(
      Array.from(
        { length: 8 },
        async () => await addSet(user, exercises[0].id, 8)
      )
    );
    await expect(counts(user)).resolves.toStrictEqual({
      [seededWorkouts[0].id]: 8,
      [seededWorkouts[1].id]: 0,
    });
    await Promise.all([
      addSet(user, exercises[0].id, 8),
      asUser(user, (tx) =>
        tx
          .update(workoutExercises)
          .set({ workoutId: seededWorkouts[1].id })
          .where(eq(workoutExercises.id, exercises[0].id))
      ),
    ]);
    await expect(counts(user)).resolves.toStrictEqual({
      [seededWorkouts[0].id]: 0,
      [seededWorkouts[1].id]: 9,
    });
  });

  it("exposes no counter write or trigger-call permission to authenticated callers", async () => {
    const { user, seededWorkouts } = await seed();
    await expect(
      asUser(user, (tx) =>
        tx
          .update(workoutProgress)
          .set({ completedSetCount: 999 })
          .where(eq(workoutProgress.workoutId, seededWorkouts[0].id))
      )
    ).rejects.toMatchObject({ cause: { code: "42501" } });
    await expect(
      asUser(user, (tx) =>
        tx
          .delete(workoutProgress)
          .where(eq(workoutProgress.workoutId, seededWorkouts[0].id))
      )
    ).rejects.toMatchObject({ cause: { code: "42501" } });

    const result = await asUser(
      user,
      async (tx) =>
        await tx.execute<{ allowed: boolean }>(
          sql`select has_function_privilege(current_user, p.oid, 'execute') as allowed
          from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'private' and p.proname = 'count_workout_progress'`
        )
    );

    expect(result.rows[0].allowed).toBeFalsy();
  });
});
