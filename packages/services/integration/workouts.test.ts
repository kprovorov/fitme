import { randomUUID } from "node:crypto";

import {
  asUser,
  plans,
  withService,
  routineExerciseSets,
  routineExercises,
  workoutExerciseSets,
  workoutExercises,
  workouts,
  routines,
} from "@fitme/db";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  deleteWorkout,
  getWorkout,
  listWorkouts,
  logSet,
} from "../src/workouts";
import { deleteTestUsers } from "./delete-test-users";

/**
 * The Workout services through asUser, against a local Supabase stack via the
 * Supavisor pooler as the fitme login. Made-up Clerk-style User ids, unique per
 * run.
 */

const runId = randomUUID().replaceAll("-", "").slice(0, 12);
const owner = `user_svcSessOwner${runId}`;
const intruder = `user_svcSessIntruder${runId}`;
const lifter = `user_svcSessLifter${runId}`;
const trainer = `user_svcSessTrainer${runId}`;

/** How PostgREST rendered timestamps, e.g. 2026-10-01T10:00:00.123+00:00. */
const POSTGREST_TIMESTAMP =
  /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?\+00:00$/u;

const timestampMatcher: unknown = expect.stringMatching(POSTGREST_TIMESTAMP);
const stringMatcher: unknown = expect.any(String);

const benchSlug = `test-sess-bench-${runId}`;
const squatSlug = `test-sess-squat-${runId}`;

interface Seeded {
  finishedWorkoutId: string;
  finishedSetId: string;
  openWorkoutId: string;
  /** The open workout's sets: bench 1, bench 2, squat 1. */
  openSetIds: [string, string, string];
  planId: string;
  planSetId: string;
  routineId: string;
}

let seeded: Seeded;
let intruderWorkoutId: string;

const seedOwner = async (): Promise<Seeded> =>
  await withService(async (tx) => {
    const [plan] = await tx
      .insert(plans)
      .values({
        frequency: 3,
        goal: "general",
        name: "Workouts plan",
        place: "gym",
        userId: owner,
      })
      .returning({ id: plans.id });

    const [routine] = await tx
      .insert(routines)
      .values({ description: "A", name: "Day A", order: 1, planId: plan.id })
      .returning({ id: routines.id });

    const [planExercise] = await tx
      .insert(routineExercises)
      .values({ exerciseSlug: benchSlug, order: 1, routineId: routine.id })
      .returning({ id: routineExercises.id });

    const [planSet] = await tx
      .insert(routineExerciseSets)
      .values({
        order: 1,
        repsRecommended: 8,
        restRecommended: 90,
        weightRecommended: "60",
        routineExerciseId: planExercise.id,
      })
      .returning({ id: routineExerciseSets.id });

    const [finished, open] = await tx
      .insert(workouts)
      .values([
        {
          finishedAt: "2026-10-01T11:00:00Z",
          planId: plan.id,
          startedAt: "2026-10-01T10:00:00Z",
          userId: owner,
          routineId: routine.id,
        },
        {
          planId: plan.id,
          startedAt: "2026-10-02T10:00:00.123456Z",
          userId: owner,
          routineId: routine.id,
        },
      ])
      .returning({ id: workouts.id });

    // Inserted out of order, so reads must sort by `order`.
    const [openSquat, openBench, finishedBench] = await tx
      .insert(workoutExercises)
      .values([
        { exerciseSlug: squatSlug, order: 2, workoutId: open.id },
        { exerciseSlug: benchSlug, order: 1, workoutId: open.id },
        { exerciseSlug: benchSlug, order: 1, workoutId: finished.id },
      ])
      .returning({ id: workoutExercises.id });

    const [squatSet, benchSet2, benchSet1, finishedSet] = await tx
      .insert(workoutExerciseSets)
      .values([
        {
          order: 1,
          repsRecommended: 5,
          restRecommended: 120,
          weightRecommended: "100.00",
          workoutExerciseId: openSquat.id,
        },
        {
          order: 2,
          repsRecommended: 8,
          restRecommended: 90,
          weightRecommended: "62.50",
          workoutExerciseId: openBench.id,
        },
        {
          order: 1,
          repsRecommended: 8,
          restRecommended: 90,
          weightRecommended: "62.50",
          workoutExerciseId: openBench.id,
        },
        {
          loggedAt: "2026-10-01T10:30:00Z",
          order: 1,
          repsCompleted: 8,
          repsRecommended: 8,
          weightCompleted: "60.00",
          weightRecommended: "60.00",
          workoutExerciseId: finishedBench.id,
        },
      ])
      .returning({ id: workoutExerciseSets.id });

    return {
      finishedWorkoutId: finished.id,
      finishedSetId: finishedSet.id,
      openWorkoutId: open.id,
      openSetIds: [benchSet1.id, benchSet2.id, squatSet.id],
      planId: plan.id,
      planSetId: planSet.id,
      routineId: routine.id,
    };
  });

const setRow = async (setId: string) =>
  await withService(async (tx) => {
    const [row] = await tx
      .select()
      .from(workoutExerciseSets)
      .where(eq(workoutExerciseSets.id, setId));

    return row;
  });

const workoutExists = async (workoutId: string) =>
  await withService(async (tx) => {
    const rows = await tx
      .select({ id: workouts.id })
      .from(workouts)
      .where(eq(workouts.id, workoutId));

    return rows.length > 0;
  });

describe("Workout services", () => {
  beforeAll(async () => {
    seeded = await seedOwner();
    [{ id: intruderWorkoutId }] = await withService((tx) =>
      tx
        .insert(workouts)
        .values({ startedAt: "2026-10-03T10:00:00Z", userId: intruder })
        .returning({ id: workouts.id })
    );
  });

  afterAll(async () => {
    await deleteTestUsers([owner, intruder, lifter, trainer]);
  });

  describe("listing workouts", () => {
    it("lists the User's workouts newest first with set counts", async () => {
      const page = await asUser(
        owner,
        async (tx) =>
          await listWorkouts(tx, { limit: 20, offset: 0, status: "all" })
      );

      expect(page.total).toBe(2);
      expect(page.workouts).toStrictEqual([
        {
          completed_rep_count: 0,
          exercise_count: 2,
          finished_at: null,
          id: seeded.openWorkoutId,
          logged_set_count: 0,
          personal_records: [],
          plan: { id: seeded.planId, name: "Workouts plan" },
          set_count: 3,
          started_at: timestampMatcher,
          status: "in_progress",
          trained_exercises: [],
          volume: 0,
          routine: { id: seeded.routineId, name: "Day A" },
        },
        {
          completed_rep_count: 8,
          exercise_count: 1,
          finished_at: "2026-10-01T11:00:00+00:00",
          id: seeded.finishedWorkoutId,
          logged_set_count: 1,
          personal_records: [],
          plan: { id: seeded.planId, name: "Workouts plan" },
          set_count: 1,
          started_at: "2026-10-01T10:00:00+00:00",
          status: "finished",
          trained_exercises: [{ exercise_slug: benchSlug, set_count: 1 }],
          volume: 480,
          routine: { id: seeded.routineId, name: "Day A" },
        },
      ]);
    });

    it("filters by status", async () => {
      const [open, finished] = await asUser(owner, async (tx) => [
        await listWorkouts(tx, {
          limit: 20,
          offset: 0,
          status: "in_progress",
        }),
        await listWorkouts(tx, {
          limit: 20,
          offset: 0,
          status: "finished",
        }),
      ]);

      expect(open.workouts.map((workout) => workout.id)).toStrictEqual([
        seeded.openWorkoutId,
      ]);
      expect(open.total).toBe(1);
      expect(finished.workouts.map((workout) => workout.id)).toStrictEqual([
        seeded.finishedWorkoutId,
      ]);
      expect(finished.total).toBe(1);
    });

    it("pages, and returns an empty page past the end with the total", async () => {
      const [second, pastEnd] = await asUser(owner, async (tx) => [
        await listWorkouts(tx, { limit: 1, offset: 1, status: "all" }),
        await listWorkouts(tx, { limit: 10, offset: 5, status: "all" }),
      ]);

      expect(second.workouts.map((workout) => workout.id)).toStrictEqual([
        seeded.finishedWorkoutId,
      ]);
      expect(second.total).toBe(2);
      expect(pastEnd).toStrictEqual({ workouts: [], total: 2 });
    });

    it("totals each workout's logged reps and weight × reps", async () => {
      const [lifted, empty] = await withService(async (tx) => {
        const inserted = await tx
          .insert(workouts)
          .values([
            {
              finishedAt: "2026-10-05T11:00:00Z",
              startedAt: "2026-10-05T10:00:00Z",
              userId: lifter,
            },
            {
              finishedAt: "2026-10-04T10:05:00Z",
              startedAt: "2026-10-04T10:00:00Z",
              userId: lifter,
            },
          ])
          .returning({ id: workouts.id });

        const exercises = await tx
          .insert(workoutExercises)
          .values(
            inserted.map(({ id }) => ({
              exerciseSlug: benchSlug,
              order: 1,
              workoutId: id,
            }))
          )
          .returning({ id: workoutExercises.id });

        const logged = "2026-10-05T10:30:00Z";
        await tx.insert(workoutExerciseSets).values([
          // No weight: reps count, volume doesn't.
          {
            loggedAt: logged,
            order: 1,
            repsCompleted: 10,
            workoutExerciseId: exercises[0].id,
          },
          // Zero reps at a weight: no volume.
          {
            loggedAt: logged,
            order: 2,
            repsCompleted: 0,
            weightCompleted: "50.00",
            workoutExerciseId: exercises[0].id,
          },
          {
            loggedAt: logged,
            order: 3,
            repsCompleted: 5,
            weightCompleted: "20.50",
            workoutExerciseId: exercises[0].id,
          },
          // Never logged: a target only.
          {
            order: 4,
            repsRecommended: 8,
            weightRecommended: "60.00",
            workoutExerciseId: exercises[0].id,
          },
          // An empty completion: its one set logged at zero reps.
          {
            loggedAt: logged,
            order: 1,
            repsCompleted: 0,
            weightCompleted: "40.00",
            workoutExerciseId: exercises[1].id,
          },
        ]);

        return inserted;
      });

      const page = await asUser(
        lifter,
        async (tx) =>
          await listWorkouts(tx, {
            limit: 20,
            offset: 0,
            status: "finished",
          })
      );

      expect(page.workouts).toStrictEqual([
        expect.objectContaining({
          completed_rep_count: 15,
          id: lifted.id,
          logged_set_count: 3,
          volume: 102.5,
        }),
        expect.objectContaining({
          completed_rep_count: 0,
          id: empty.id,
          logged_set_count: 1,
          volume: 0,
        }),
      ]);
    });

    it("lists each workout's trained Exercises with their positive-rep set counts", async () => {
      const curlSlug = `test-sess-curl-${runId}`;
      const rowSlug = `test-sess-row-${runId}`;
      const logged = "2026-10-07T10:30:00Z";

      const [trained, untrained] = await withService(async (tx) => {
        const inserted = await tx
          .insert(workouts)
          .values([
            {
              finishedAt: "2026-10-07T11:00:00Z",
              startedAt: "2026-10-07T10:00:00Z",
              userId: trainer,
            },
            {
              finishedAt: "2026-10-06T11:00:00Z",
              startedAt: "2026-10-06T10:00:00Z",
              userId: trainer,
            },
          ])
          .returning({ id: workouts.id });

        const [squatFirst, curl, squatAgain, row, bench, emptyBench] = await tx
          .insert(workoutExercises)
          .values([
            // The same Exercise twice in one workout: its sets add up.
            {
              exerciseSlug: squatSlug,
              order: 1,
              workoutId: inserted[0].id,
            },
            {
              exerciseSlug: curlSlug,
              order: 2,
              workoutId: inserted[0].id,
            },
            {
              exerciseSlug: squatSlug,
              order: 3,
              workoutId: inserted[0].id,
            },
            // Ties curl's count: ties go by slug.
            {
              exerciseSlug: rowSlug,
              order: 4,
              workoutId: inserted[0].id,
            },
            // No positive-rep set: left out.
            {
              exerciseSlug: benchSlug,
              order: 5,
              workoutId: inserted[0].id,
            },
            {
              exerciseSlug: benchSlug,
              order: 1,
              workoutId: inserted[1].id,
            },
          ])
          .returning({ id: workoutExercises.id });

        const positive = (workoutExerciseId: string, order: number) => ({
          loggedAt: logged,
          order,
          repsCompleted: 8,
          weightCompleted: "40.00",
          workoutExerciseId,
        });

        await tx.insert(workoutExerciseSets).values([
          positive(squatFirst.id, 1),
          positive(squatFirst.id, 2),
          // Zero reps and never logged: neither counts.
          {
            loggedAt: logged,
            order: 3,
            repsCompleted: 0,
            workoutExerciseId: squatFirst.id,
          },
          {
            order: 4,
            repsRecommended: 8,
            workoutExerciseId: squatFirst.id,
          },
          positive(squatAgain.id, 1),
          positive(curl.id, 1),
          positive(row.id, 1),
          // Bodyweight counts: reps, no weight.
          {
            loggedAt: logged,
            order: 2,
            repsCompleted: 12,
            workoutExerciseId: row.id,
          },
          positive(curl.id, 2),
          {
            loggedAt: logged,
            order: 1,
            repsCompleted: 0,
            weightCompleted: "60.00",
            workoutExerciseId: bench.id,
          },
          {
            order: 1,
            repsRecommended: 8,
            workoutExerciseId: emptyBench.id,
          },
        ]);

        return inserted;
      });

      const page = await asUser(
        trainer,
        async (tx) =>
          await listWorkouts(tx, { limit: 20, offset: 0, status: "all" })
      );

      expect(
        page.workouts.map(({ id, trained_exercises }) => ({
          id,
          trained_exercises,
        }))
      ).toStrictEqual([
        {
          id: trained.id,
          trained_exercises: [
            { exercise_slug: squatSlug, set_count: 3 },
            { exercise_slug: curlSlug, set_count: 2 },
            { exercise_slug: rowSlug, set_count: 2 },
          ],
        },
        { id: untrained.id, trained_exercises: [] },
      ]);
    });

    it("never lists another User's workouts", async () => {
      const page = await asUser(
        intruder,
        async (tx) =>
          await listWorkouts(tx, { limit: 20, offset: 0, status: "all" })
      );

      expect(page).toStrictEqual({
        workouts: [
          expect.objectContaining({
            id: intruderWorkoutId,
            plan: null,
            trained_exercises: [],
            routine: null,
          }),
        ],
        total: 1,
      });
    });
  });

  describe("reading a workout", () => {
    it("returns the workout with its exercises and sets in order", async () => {
      const workout = await asUser(
        owner,
        async (tx) => await getWorkout(tx, seeded.openWorkoutId)
      );

      expect(workout).toStrictEqual({
        exercises: [
          {
            exercise_slug: benchSlug,
            id: stringMatcher,
            order: 1,
            sets: [
              {
                id: seeded.openSetIds[0],
                logged_at: null,
                note: null,
                order: 1,
                reps_completed: null,
                reps_recommended: 8,
                rest_recommended: 90,
                weight_completed: null,
                weight_recommended: 62.5,
              },
              expect.objectContaining({ id: seeded.openSetIds[1], order: 2 }),
            ],
          },
          {
            exercise_slug: squatSlug,
            id: stringMatcher,
            order: 2,
            sets: [
              expect.objectContaining({
                id: seeded.openSetIds[2],
                weight_recommended: 100,
              }),
            ],
          },
        ],
        finished_at: null,
        id: seeded.openWorkoutId,
        plan: { id: seeded.planId, name: "Workouts plan" },
        started_at: "2026-10-02T10:00:00.123456+00:00",
        status: "in_progress",
        routine: { id: seeded.routineId, name: "Day A" },
      });
    });

    it("returns a finished workout with its logged sets", async () => {
      const workout = await asUser(
        owner,
        async (tx) => await getWorkout(tx, seeded.finishedWorkoutId)
      );

      expect(workout).toMatchObject({
        finished_at: "2026-10-01T11:00:00+00:00",
        status: "finished",
      });
      expect(workout?.exercises[0]?.sets).toStrictEqual([
        expect.objectContaining({
          logged_at: "2026-10-01T10:30:00+00:00",
          note: null,
          reps_completed: 8,
          weight_completed: 60,
        }),
      ]);
    });

    it("returns null for another User's workout or an unknown id", async () => {
      const [foreign, unknown] = await asUser(intruder, async (tx) => [
        await getWorkout(tx, seeded.openWorkoutId),
        await getWorkout(tx, randomUUID()),
      ]);

      expect(foreign).toBeNull();
      expect(unknown).toBeNull();
    });
  });

  describe("logging a set", () => {
    it("logs a set in the User's open workout and overwrites it when logged again", async () => {
      const [setId] = seeded.openSetIds;
      await asUser(
        owner,
        async (tx) =>
          await logSet(tx, { repsCompleted: 5, setId, weightCompleted: 50 })
      );

      const result = await asUser(
        owner,
        async (tx) =>
          await logSet(tx, { repsCompleted: 7, setId, weightCompleted: 62.5 })
      );

      expect(result).toStrictEqual({
        set: {
          id: setId,
          logged_at: timestampMatcher,
          note: null,
          order: 1,
          reps_completed: 7,
          reps_recommended: 8,
          rest_recommended: 90,
          weight_completed: 62.5,
          weight_recommended: 62.5,
        },
        status: "logged",
      });
      await expect(setRow(setId)).resolves.toMatchObject({
        repsCompleted: 7,
        weightCompleted: "62.500000",
      });
    });

    it("leaves a set of a finished workout as it was", async () => {
      const result = await asUser(
        owner,
        async (tx) =>
          await logSet(tx, {
            repsCompleted: 1,
            setId: seeded.finishedSetId,
            weightCompleted: 1,
          })
      );

      expect(result).toStrictEqual({
        finishedAt: "2026-10-01T11:00:00+00:00",
        workoutId: seeded.finishedWorkoutId,
        status: "workout_finished",
      });
      await expect(setRow(seeded.finishedSetId)).resolves.toMatchObject({
        repsCompleted: 8,
        weightCompleted: "60.000000",
      });
    });

    it("finds no set for a plan set id or an unknown id", async () => {
      const [planSet, unknown] = await asUser(owner, async (tx) => [
        await logSet(tx, {
          repsCompleted: 1,
          setId: seeded.planSetId,
          weightCompleted: 1,
        }),
        await logSet(tx, {
          repsCompleted: 1,
          setId: randomUUID(),
          weightCompleted: 1,
        }),
      ]);

      expect(planSet).toStrictEqual({ status: "not_found" });
      expect(unknown).toStrictEqual({ status: "not_found" });
    });

    it("never writes another User's set", async () => {
      const [, setId] = seeded.openSetIds;

      const result = await asUser(
        intruder,
        async (tx) =>
          await logSet(tx, { repsCompleted: 99, setId, weightCompleted: 999 })
      );

      expect(result).toStrictEqual({ status: "not_found" });
      await expect(setRow(setId)).resolves.toMatchObject({
        loggedAt: null,
        repsCompleted: null,
        weightCompleted: null,
      });
    });
  });

  describe("deleting a workout", () => {
    it("never deletes another User's workout", async () => {
      await expect(
        asUser(
          intruder,
          async (tx) => await deleteWorkout(tx, seeded.finishedWorkoutId)
        )
      ).resolves.toBeFalsy();
      await expect(
        workoutExists(seeded.finishedWorkoutId)
      ).resolves.toBeTruthy();
    });

    it("deletes the User's workout with its sets, then finds nothing", async () => {
      await expect(
        asUser(
          owner,
          async (tx) => await deleteWorkout(tx, seeded.finishedWorkoutId)
        )
      ).resolves.toBeTruthy();
      await expect(
        workoutExists(seeded.finishedWorkoutId)
      ).resolves.toBeFalsy();
      await expect(setRow(seeded.finishedSetId)).resolves.toBeUndefined();

      await expect(
        asUser(
          owner,
          async (tx) => await deleteWorkout(tx, seeded.finishedWorkoutId)
        )
      ).resolves.toBeFalsy();
    });
  });
});
