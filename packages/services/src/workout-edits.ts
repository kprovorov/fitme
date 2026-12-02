import { MAX_SETS_PER_EXERCISE } from "@fitme/core/limits";
import {
  plans,
  routineExerciseSets,
  routineExercises,
  routines,
} from "@fitme/db";
import type { Transaction } from "@fitme/db";
import { and, asc, count, eq, inArray, max, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import type { PlanSet, PlanSetInput } from "./plans";

/**
 * Arnold's edits to one Workout of a Plan. Each runs in `tx` from `asUser`,
 * so it commits fully or not at all, and filters on the User id as well as
 * RLS: another User's rows are `null` (not found), never edited. A Workout of
 * a soft-deleted Plan is still edited, as the `ai-agent` tools did (RLS
 * doesn't look at `deleted_at`).
 *
 * Every edit that appends, removes or replaces first takes ROW EXCLUSIVE on
 * the Plan's child tables, in `deleteUserData`'s order, then row-locks the
 * parent whose children it appends to or renumbers (the Workout for its
 * Exercises, the Workout Exercise for its sets). The table locks come first so
 * an edit queues behind an account deletion before it holds any row the
 * deletion's cascade needs; taken later, the two deadlock. The row lock makes
 * concurrent edits of the same parent queue up, so `order` stays contiguous
 * from 1. `FOR NO KEY UPDATE` still lets other transactions insert rows
 * referencing the parent, and no edit locks anything above it, so they can't
 * deadlock with `updatePlan` or `finishWorkoutSession`, which lock the Plan
 * first.
 *
 * A durable Arnold step can re-run after its tool committed. Removing,
 * replacing and updating are safe to repeat; the two appends take a
 * `requestKey`, stored on the row they add, and a repeated call with the same
 * key returns that row instead of adding another.
 */

/** Thrown, before writing anything, by an append past `MAX_SETS_PER_EXERCISE`. */
export class TooManySetsError extends Error {
  readonly maxSets: number;

  constructor(maxSets: number) {
    super(`An exercise can have at most ${maxSets} sets`);
    this.name = "TooManySetsError";
    this.maxSets = maxSets;
  }
}

/** ROW EXCLUSIVE on the tables an edit writes, in `deleteUserData`'s order. */
const lockEditedTables = (tx: Transaction) =>
  tx.execute(sql`
    lock table ${routines}, ${routineExercises}, ${routineExerciseSets}
    in row exclusive mode
  `);

/** Locks one of the User's Workouts; its id, or `undefined`. */
const lockWorkout = async (
  tx: Transaction,
  userId: string,
  workoutId: string
) => {
  const [row] = await tx
    .select({ id: routines.id })
    .from(routines)
    .innerJoin(plans, eq(plans.id, routines.planId))
    .where(and(eq(routines.id, workoutId), eq(plans.userId, userId)))
    .for("no key update", { of: routines });

  return row?.id;
};

/**
 * Locks the Workout of one of the User's Workout Exercises; the Workout's id,
 * or `undefined`.
 */
const lockWorkoutByExercise = async (
  tx: Transaction,
  userId: string,
  workoutExerciseId: string
) => {
  const [row] = await tx
    .select({ id: routines.id })
    .from(routineExercises)
    .innerJoin(routines, eq(routines.id, routineExercises.routineId))
    .innerJoin(plans, eq(plans.id, routines.planId))
    .where(
      and(eq(routineExercises.id, workoutExerciseId), eq(plans.userId, userId))
    )
    .for("no key update", { of: routines });

  return row?.id;
};

/** Locks one of the User's Workout Exercises; its id, or `undefined`. */
const lockWorkoutExercise = async (
  tx: Transaction,
  userId: string,
  workoutExerciseId: string
) => {
  const [row] = await tx
    .select({ id: routineExercises.id })
    .from(routineExercises)
    .innerJoin(routines, eq(routines.id, routineExercises.routineId))
    .innerJoin(plans, eq(plans.id, routines.planId))
    .where(
      and(eq(routineExercises.id, workoutExerciseId), eq(plans.userId, userId))
    )
    .for("no key update", { of: routineExercises });

  return row?.id;
};

export interface AddedSet {
  id: string;
  order: number;
}

/**
 * Appends a set after the last set of one of the User's Workout Exercises.
 * Returns the set, or `null` without changing anything when the User has no
 * such Workout Exercise. Throws `TooManySetsError`, before writing anything,
 * when it already has `MAX_SETS_PER_EXERCISE` sets (a repeat of the call that
 * added the last one still returns that set).
 */
export const addSetToExercise = async (
  tx: Transaction,
  userId: string,
  {
    requestKey,
    set,
    workoutExerciseId,
  }: { requestKey?: string; set: PlanSetInput; workoutExerciseId: string }
): Promise<AddedSet | null> => {
  await lockEditedTables(tx);

  if (!(await lockWorkoutExercise(tx, userId, workoutExerciseId))) {
    return null;
  }

  const inExercise = eq(
    routineExerciseSets.routineExerciseId,
    workoutExerciseId
  );

  if (requestKey !== undefined && requestKey !== "") {
    const [repeated] = await tx
      .select({ id: routineExerciseSets.id, order: routineExerciseSets.order })
      .from(routineExerciseSets)
      .where(and(inExercise, eq(routineExerciseSets.requestKey, requestKey)));

    if (repeated !== undefined) {
      return repeated;
    }
  }

  const [{ last, sets }] = await tx
    .select({
      last: max(routineExerciseSets.order),
      sets: count(routineExerciseSets.id),
    })
    .from(routineExerciseSets)
    .where(inExercise);

  if (sets >= MAX_SETS_PER_EXERCISE) {
    throw new TooManySetsError(MAX_SETS_PER_EXERCISE);
  }

  const [added] = await tx
    .insert(routineExerciseSets)
    .values({
      order: (last ?? 0) + 1,
      repsRecommended: set.reps_recommended,
      requestKey,
      restRecommended: set.rest_recommended,
      routineExerciseId: workoutExerciseId,
      weightRecommended: String(set.weight_recommended),
    })
    .returning({
      id: routineExerciseSets.id,
      order: routineExerciseSets.order,
    });

  return added;
};

/** Inserts sets for a Workout Exercise, `order` from their position. */
const insertSets = async (
  tx: Transaction,
  workoutExerciseId: string,
  sets: PlanSetInput[]
) => {
  if (sets.length === 0) {
    return;
  }

  await tx.insert(routineExerciseSets).values(
    sets.map((set, index) => ({
      order: index + 1,
      repsRecommended: set.reps_recommended,
      restRecommended: set.rest_recommended,
      routineExerciseId: workoutExerciseId,
      weightRecommended: String(set.weight_recommended),
    }))
  );
};

export interface AddedExercise {
  /** The Workout Exercise (routine_exercises.id). */
  id: string;
  order: number;
  setsAdded: number;
}

/**
 * Appends a library Exercise, given by its Exercise slug (unchecked: that's
 * the tool layer's job, ADR 0010), after the last Exercise of one of the
 * User's Workouts, with its sets in array order. Returns the new Workout
 * Exercise, or `null` without changing anything when the User has no such
 * Workout.
 */
export const addExerciseToWorkout = async (
  tx: Transaction,
  userId: string,
  {
    exerciseSlug,
    requestKey,
    sets,
    workoutId,
  }: {
    exerciseSlug: string;
    requestKey?: string;
    sets: PlanSetInput[];
    workoutId: string;
  }
): Promise<AddedExercise | null> => {
  await lockEditedTables(tx);

  if (!(await lockWorkout(tx, userId, workoutId))) {
    return null;
  }

  const inWorkout = eq(routineExercises.routineId, workoutId);

  if (requestKey !== undefined && requestKey !== "") {
    const [repeated] = await tx
      .select({
        id: routineExercises.id,
        order: routineExercises.order,
        setsAdded: count(routineExerciseSets.id),
      })
      .from(routineExercises)
      .leftJoin(
        routineExerciseSets,
        eq(routineExerciseSets.routineExerciseId, routineExercises.id)
      )
      .where(and(inWorkout, eq(routineExercises.requestKey, requestKey)))
      // `order` too: over a view (the Routine rename's compatibility views,
      // ADR 0029) Postgres can't infer it from the id, which has no key there
      .groupBy(routineExercises.id, routineExercises.order);

    if (repeated !== undefined) {
      return repeated;
    }
  }

  const [{ last }] = await tx
    .select({ last: max(routineExercises.order) })
    .from(routineExercises)
    .where(inWorkout);

  const [added] = await tx
    .insert(routineExercises)
    .values({
      exerciseSlug,
      order: (last ?? 0) + 1,
      requestKey,
      routineId: workoutId,
    })
    .returning({ id: routineExercises.id, order: routineExercises.order });

  await insertSets(tx, added.id, sets);

  return { ...added, setsAdded: sets.length };
};

/**
 * Renumbers a parent's children contiguously from 1, keeping their order (ties
 * broken by id, as the reads do).
 */
const renumber = (
  tx: Transaction,
  table: typeof routineExercises | typeof routineExerciseSets,
  parent: SQL
) =>
  tx.execute(sql`
    update ${table} as t set "order" = r.position
    from (
      select id, row_number() over (order by "order", id) as position
      from ${table} where ${parent}
    ) as r
    where t.id = r.id and t."order" <> r.position
  `);

/**
 * Removes one of the User's Workout Exercises with its sets, then renumbers
 * the Workout's remaining Exercises from 1. Returns `false`, changing nothing,
 * when the User has no such Workout Exercise (already removed, or never
 * theirs).
 */
export const removeExerciseFromWorkout = async (
  tx: Transaction,
  userId: string,
  workoutExerciseId: string
): Promise<boolean> => {
  await lockEditedTables(tx);
  const workoutId = await lockWorkoutByExercise(tx, userId, workoutExerciseId);

  if (!workoutId) {
    return false;
  }

  // Its sets go with it (ON DELETE CASCADE)
  const removed = await tx
    .delete(routineExercises)
    .where(eq(routineExercises.id, workoutExerciseId))
    .returning({ id: routineExercises.id });

  if (removed.length === 0) {
    return false;
  }

  await renumber(
    tx,
    routineExercises,
    eq(routineExercises.routineId, workoutId)
  );

  return true;
};

/**
 * Whether a Workout Exercise already is the Exercise `exerciseSlug` with
 * exactly `sets`, in order: what `replaceExerciseInWorkout` would leave behind.
 */
const isAlreadyReplaced = async (
  tx: Transaction,
  workoutExerciseId: string,
  exerciseSlug: string,
  sets: PlanSetInput[]
) => {
  const [current] = await tx
    .select({ exerciseSlug: routineExercises.exerciseSlug })
    .from(routineExercises)
    .where(eq(routineExercises.id, workoutExerciseId));

  if (current?.exerciseSlug !== exerciseSlug) {
    return false;
  }

  // The weights as numeric(8,2) stores them, rounded by Postgres, not JS
  const {
    rows: [{ weights }],
  } = await tx.execute<{ weights: string[] }>(sql`
    select array[${sql.join(
      sets.map((set) => sql`${String(set.weight_recommended)}::numeric(8,2)`),
      sql`, `
    )}]::text[] as weights
  `);

  const currentSets = await tx
    .select({
      order: routineExerciseSets.order,
      repsRecommended: routineExerciseSets.repsRecommended,
      restRecommended: routineExerciseSets.restRecommended,
      weightRecommended: routineExerciseSets.weightRecommended,
    })
    .from(routineExerciseSets)
    .where(eq(routineExerciseSets.routineExerciseId, workoutExerciseId))
    .orderBy(asc(routineExerciseSets.order), asc(routineExerciseSets.id));

  return (
    currentSets.length === sets.length &&
    currentSets.every(
      (set, index) =>
        set.order === index + 1 &&
        set.repsRecommended === sets[index].reps_recommended &&
        set.restRecommended === sets[index].rest_recommended &&
        set.weightRecommended === weights[index]
    )
  );
};

/**
 * Swaps the library Exercise of one of the User's Workout Exercises for the
 * one with Exercise slug `newExerciseSlug` (unchecked, ADR 0010), keeping its
 * id and place in the Workout, and replaces all its sets with `sets`, in array
 * order. Returns `false`, changing nothing, when the User has no such Workout
 * Exercise. When the Workout Exercise already is that Exercise with exactly
 * those sets (a repeated call), nothing is rewritten, so the set ids a read in
 * between handed out stay valid.
 */
export const replaceExerciseInWorkout = async (
  tx: Transaction,
  userId: string,
  {
    newExerciseSlug,
    sets,
    workoutExerciseId,
  }: {
    newExerciseSlug: string;
    sets: PlanSetInput[];
    workoutExerciseId: string;
  }
): Promise<boolean> => {
  await lockEditedTables(tx);

  if (!(await lockWorkoutExercise(tx, userId, workoutExerciseId))) {
    return false;
  }

  if (await isAlreadyReplaced(tx, workoutExerciseId, newExerciseSlug, sets)) {
    return true;
  }

  await tx
    .update(routineExercises)
    .set({
      exerciseSlug: newExerciseSlug,
      updatedAt: sql`now()`,
    })
    .where(eq(routineExercises.id, workoutExerciseId));
  await tx
    .delete(routineExerciseSets)
    .where(eq(routineExerciseSets.routineExerciseId, workoutExerciseId));
  await insertSets(tx, workoutExerciseId, sets);

  return true;
};

/**
 * Locks the Workout Exercise of one of the User's sets; the Workout
 * Exercise's id, or `undefined`.
 */
const lockWorkoutExerciseBySet = async (
  tx: Transaction,
  userId: string,
  setId: string
) => {
  const [row] = await tx
    .select({ id: routineExercises.id })
    .from(routineExerciseSets)
    .innerJoin(
      routineExercises,
      eq(routineExercises.id, routineExerciseSets.routineExerciseId)
    )
    .innerJoin(routines, eq(routines.id, routineExercises.routineId))
    .innerJoin(plans, eq(plans.id, routines.planId))
    .where(and(eq(routineExerciseSets.id, setId), eq(plans.userId, userId)))
    .for("no key update", { of: routineExercises });

  return row?.id;
};

/**
 * Removes one of the User's sets, then renumbers its Workout Exercise's
 * remaining sets from 1. Returns `false`, changing nothing, when the User has
 * no such set (already removed, or never theirs). Removing an Exercise's last
 * set is allowed, as it was in `ai-agent`.
 */
export const removeSetFromExercise = async (
  tx: Transaction,
  userId: string,
  setId: string
): Promise<boolean> => {
  await lockEditedTables(tx);
  const workoutExerciseId = await lockWorkoutExerciseBySet(tx, userId, setId);

  if (!workoutExerciseId) {
    return false;
  }

  const removed = await tx
    .delete(routineExerciseSets)
    .where(eq(routineExerciseSets.id, setId))
    .returning({ id: routineExerciseSets.id });

  if (removed.length === 0) {
    return false;
  }

  await renumber(
    tx,
    routineExerciseSets,
    eq(routineExerciseSets.routineExerciseId, workoutExerciseId)
  );

  return true;
};

/**
 * Changes only the given targets of one of the User's sets. Returns the set,
 * or `null`, changing nothing, when the User has no such set. One UPDATE, so
 * it needs no lock of its own.
 */
export const updateSetRecommendations = async (
  tx: Transaction,
  userId: string,
  setId: string,
  changes: Partial<PlanSetInput>
): Promise<PlanSet | null> => {
  const [updated] = await tx
    .update(routineExerciseSets)
    .set({
      repsRecommended: changes.reps_recommended,
      restRecommended: changes.rest_recommended,
      updatedAt: sql`now()`,
      weightRecommended:
        changes.weight_recommended === undefined
          ? undefined
          : String(changes.weight_recommended),
    })
    .where(
      and(
        eq(routineExerciseSets.id, setId),
        inArray(
          routineExerciseSets.routineExerciseId,
          tx
            .select({ id: routineExercises.id })
            .from(routineExercises)
            .innerJoin(routines, eq(routines.id, routineExercises.routineId))
            .innerJoin(plans, eq(plans.id, routines.planId))
            .where(eq(plans.userId, userId))
        )
      )
    )
    .returning({
      id: routineExerciseSets.id,
      order: routineExerciseSets.order,
      repsRecommended: routineExerciseSets.repsRecommended,
      restRecommended: routineExerciseSets.restRecommended,
      weightRecommended: routineExerciseSets.weightRecommended,
    });

  if (updated === undefined) {
    return null;
  }

  return {
    id: updated.id,
    order: updated.order,
    reps_recommended: updated.repsRecommended,
    rest_recommended: updated.restRecommended,
    // numeric columns arrive as strings
    weight_recommended: Number(updated.weightRecommended),
  };
};
