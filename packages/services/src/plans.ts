import {
  plans,
  routineExerciseSets as routineExerciseSetsTable,
  routineExercises as routineExercisesTable,
  routines as routinesTable,
} from "@fitme/db";
import type { Transaction } from "@fitme/db";
import {
  and,
  eq,
  inArray,
  isNotNull,
  isNull,
  notInArray,
  or,
  sql,
} from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { jsonTimestamp } from "./json-timestamp";
import { withTwin } from "./routine-names";
import { recordWeeklyGoal } from "./weekly-goals";

/** A Plan's own columns, without its Routines. */
export interface PlanRow {
  created_at: string | null;
  description: string | null;
  /** Unset on a Plan built by hand (ADR 0017). */
  experience_level: string | null;
  frequency: number;
  /** Unset on a Plan built by hand (ADR 0017). */
  goal: string | null;
  id: string;
  is_active: boolean;
  name: string | null;
  note: string | null;
  /** Unset on a Plan built by hand (ADR 0017). */
  place: string | null;
  updated_at: string | null;
  /** Minutes, unset on a Plan built by hand (ADR 0017). */
  workout_duration: number | null;
}

/**
 * A Routine's Cover: the id of a Library photo (ADR 0014), `null` until one
 * is assigned. Stored as given, never checked.
 */
type Cover = string | null;

/** A Routine in a Plan summary: its Exercises are only counted. */
export interface RoutineSummary {
  cover: Cover;
  exercise_count: number;
  id: string;
  name: string;
  order: number;
}

/** Deprecated: the old name of `RoutineSummary` (ADR 0029). */
export type WorkoutSummary = RoutineSummary;

/**
 * A Plan with its Routines in rotation order under `workouts`, their old name
 * (ADR 0029); the services answer `PlanSummaryWithRoutines`, which adds them
 * under `routines`.
 */
export interface PlanSummary extends PlanRow {
  workouts: RoutineSummary[];
}

/**
 * A Plan with its Routines in rotation order (the first is up next), under
 * `routines` and, until the contract of ADR 0029, under `workouts` too: the
 * same list. The services always answer both, `routines` as a twin no spread
 * or JSON sees (`routine-names.ts`); it's typed optional only so a caller's
 * own `PlanSummary` values keep standing in for an answer until it switches.
 */
export interface PlanSummaryWithRoutines extends PlanSummary {
  routines?: RoutineSummary[];
}

export interface PlanSet {
  id: string;
  order: number;
  reps_recommended: number;
  rest_recommended: number;
  /** In the User's unit (kg for metric, lbs for us/uk), never converted. */
  weight_recommended: number;
}

export interface PlanExercise {
  /**
   * The Exercise, by its Exercise slug: details come from the Exercise
   * Library API.
   */
  exercise_slug: string;
  id: string;
  order: number;
  sets: PlanSet[];
}

export interface PlanRoutine {
  cover: Cover;
  description: string;
  exercises: PlanExercise[];
  id: string;
  name: string;
  order: number;
}

/** Deprecated: the old name of `PlanRoutine` (ADR 0029). */
export type PlanWorkout = PlanRoutine;

/**
 * A Plan in full with its Routines under `workouts`, their old name (ADR
 * 0029); the services answer `PlanDetailWithRoutines`, which adds them under
 * `routines`.
 */
export interface PlanDetail extends PlanRow {
  workouts: PlanRoutine[];
}

/**
 * A Plan in full: Routines, their Exercises and sets, each in order. The
 * Routines are under `routines` and, until the contract of ADR 0029, under
 * `workouts` too: the same list. The services always answer both, `routines`
 * as a twin no spread or JSON sees (`routine-names.ts`); it's typed optional
 * only so a caller's own `PlanDetail` values keep standing in for an answer
 * until it switches.
 */
export interface PlanDetailWithRoutines extends PlanDetail {
  routines?: PlanRoutine[];
}

/** The Plan columns of a relational query, timestamps in PostgREST's format. */
const planQuery = {
  columns: {
    description: true,
    experienceLevel: true,
    frequency: true,
    goal: true,
    id: true,
    isActive: true,
    name: true,
    note: true,
    place: true,
    workoutDuration: true,
  },
  extras: {
    createdAtJson: jsonTimestamp(plans.createdAt).as("created_at_json"),
    updatedAtJson: jsonTimestamp(plans.updatedAt).as("updated_at_json"),
  },
} as const;

interface PlanQueryRow {
  createdAtJson: string | null;
  description: string | null;
  experienceLevel: string | null;
  frequency: number;
  goal: string | null;
  id: string;
  isActive: boolean;
  name: string | null;
  note: string | null;
  place: string | null;
  updatedAtJson: string | null;
  workoutDuration: number | null;
}

const toPlanRow = (plan: PlanQueryRow): PlanRow => ({
  created_at: plan.createdAtJson,
  description: plan.description,
  experience_level: plan.experienceLevel,
  frequency: plan.frequency,
  goal: plan.goal,
  id: plan.id,
  is_active: plan.isActive,
  name: plan.name,
  note: plan.note,
  place: plan.place,
  updated_at: plan.updatedAtJson,
  workout_duration: plan.workoutDuration,
});

const livePlansOf = (userId: string) =>
  and(eq(plans.userId, userId), isNull(plans.deletedAt));

const livePlanOf = (userId: string, planId: string) =>
  and(livePlansOf(userId), eq(plans.id, planId));

/**
 * A Plan answering its Routines under both names until the contract of ADR
 * 0029: `workouts` and its `routines` twin hold the same list.
 */
const withRoutines = <R>(plan: PlanRow, routines: R[]) =>
  withTwin({ ...plan, workouts: routines }, "routines", routines);

/**
 * Summaries of the User's live Plans (only `planId` when given), newest
 * first, in one statement.
 */
const findPlanSummaries = async (
  tx: Transaction,
  userId: string,
  planId?: string
): Promise<PlanSummaryWithRoutines[]> => {
  const rows = await tx.query.plans.findMany({
    ...planQuery,
    orderBy: (plan, { asc, desc }) => [desc(plan.createdAt), asc(plan.id)],
    where:
      planId !== undefined && planId !== ""
        ? livePlanOf(userId, planId)
        : livePlansOf(userId),
    with: {
      routines: {
        columns: { cover: true, id: true, name: true, order: true },
        orderBy: (routine, { asc }) => [asc(routine.order), asc(routine.id)],
        with: { routineExercises: { columns: { id: true } } },
      },
    },
  });

  return rows.map(({ routines, ...plan }) =>
    withRoutines(
      toPlanRow(plan),
      routines.map(({ routineExercises, ...routine }) => ({
        exercise_count: routineExercises.length,
        ...routine,
      }))
    )
  );
};

/**
 * The User's live (not soft-deleted) Plans, newest first, each with its
 * Routines in rotation order and their Exercise counts. One statement, so one
 * snapshot: a concurrent update never mixes old and new rows. Runs in `tx`
 * from `asUser`; RLS hides every other User's Plans as well.
 */
export const listPlans = async (
  tx: Transaction,
  userId: string
): Promise<PlanSummaryWithRoutines[]> => await findPlanSummaries(tx, userId);

/** The first Plan matching `where` in full, in one statement. */
const findPlanDetail = async (
  tx: Transaction,
  where: SQL | undefined
): Promise<PlanDetailWithRoutines | null> => {
  const row = await tx.query.plans.findFirst({
    ...planQuery,
    where,
    with: {
      routines: {
        columns: {
          cover: true,
          description: true,
          id: true,
          name: true,
          order: true,
        },
        orderBy: (routine, { asc }) => [asc(routine.order), asc(routine.id)],
        with: {
          routineExercises: {
            columns: { exerciseSlug: true, id: true, order: true },
            orderBy: (exercise, { asc }) => [
              asc(exercise.order),
              asc(exercise.id),
            ],
            with: {
              routineExerciseSets: {
                columns: {
                  id: true,
                  order: true,
                  repsRecommended: true,
                  restRecommended: true,
                  weightRecommended: true,
                },
                orderBy: (set, { asc }) => [asc(set.order), asc(set.id)],
              },
            },
          },
        },
      },
    },
  });

  if (!row) {
    return null;
  }

  const { routines, ...plan } = row;

  return withRoutines(
    toPlanRow(plan),
    routines.map(({ routineExercises, ...routine }) => ({
      ...routine,
      exercises: routineExercises.map(
        ({ exerciseSlug, routineExerciseSets, ...routineExercise }) => ({
          exercise_slug: exerciseSlug,
          ...routineExercise,
          sets: routineExerciseSets.map((set) => ({
            id: set.id,
            order: set.order,
            reps_recommended: set.repsRecommended,
            rest_recommended: set.restRecommended,
            // numeric columns arrive as strings; PostgREST returned numbers
            weight_recommended: Number(set.weightRecommended),
          })),
        })
      ),
    }))
  );
};

/**
 * One of the User's live Plans in full, or `null` when it doesn't exist, was
 * soft-deleted or belongs to another User. One statement, so one snapshot.
 * Runs in `tx` from `asUser`.
 */
export const getPlan = async (
  tx: Transaction,
  userId: string,
  planId: string
): Promise<PlanDetailWithRoutines | null> =>
  await findPlanDetail(tx, livePlanOf(userId, planId));

/**
 * The User's active Plan in full, or `null` when none is active. A
 * soft-deleted Plan is never active (`deactivate_deleted_plan`), but it is
 * filtered out too. One statement, so one snapshot. Runs in `tx` from
 * `asUser`; RLS hides every other User's Plans as well.
 */
export const getActivePlan = async (
  tx: Transaction,
  userId: string
): Promise<PlanDetailWithRoutines | null> =>
  await findPlanDetail(tx, and(livePlansOf(userId), eq(plans.isActive, true)));

export interface DeletedPlan {
  /** True when the Plan was already soft-deleted, so nothing changed. */
  alreadyDeleted: boolean;
  deleted: true;
  plan: { id: string; name: string | null };
}

/**
 * Soft-deletes one of the User's Plans (the app's delete): it disappears from
 * `listPlans` and `getPlan`, and the `deactivate_deleted_plan` trigger clears
 * its active flag. Logged Workout Sessions are kept. Deleting a Plan that is
 * already soft-deleted changes nothing; `null` means the User has no such Plan.
 * Runs in `tx` from `asUser`.
 */
export const deletePlan = async (
  tx: Transaction,
  userId: string,
  planId: string
): Promise<DeletedPlan | null> => {
  const [deleted] = await tx
    .update(plans)
    .set({ deletedAt: sql`now()`, updatedAt: sql`now()` })
    .where(livePlanOf(userId, planId))
    .returning({ id: plans.id, name: plans.name });

  if (deleted !== undefined) {
    // The active Plan gone, the Weekly goal is too
    await recordWeeklyGoal(tx, userId);

    return { alreadyDeleted: false, deleted: true, plan: deleted };
  }

  const [existing] = await tx
    .select({ id: plans.id, name: plans.name })
    .from(plans)
    .where(
      and(
        eq(plans.userId, userId),
        eq(plans.id, planId),
        isNotNull(plans.deletedAt)
      )
    );

  return existing === undefined
    ? null
    : { alreadyDeleted: true, deleted: true, plan: existing };
};

/**
 * Makes one of the User's live Plans the active one and deactivates every
 * other Plan of the User, so at most one Plan is active. Returns the
 * activated Plan's summary, or `null` without changing anything when the User
 * has no such live Plan (missing, soft-deleted or another User's).
 * Runs in `tx` from `asUser`.
 *
 * Concurrent activations for the same User serialize on the first statement,
 * which row-locks every Plan of the User (taking the same table lock as an
 * UPDATE, so it queues cleanly behind `deleteUserData`). Nothing is
 * written until the target is known to be live. The statements after it see
 * everything those activations committed, including a Plan one of them
 * created and activated, so the last activation wins.
 */
export const activatePlan = async (
  tx: Transaction,
  userId: string,
  planId: string
): Promise<PlanSummaryWithRoutines | null> => {
  // A no-op UPDATE, so the table lock is ROW EXCLUSIVE before any row is
  // locked; its subquery row-locks the Plans in id order, so two of these
  // never deadlock on each other.
  await tx
    .update(plans)
    .set({ isActive: sql`${plans.isActive}` })
    .where(
      inArray(
        plans.id,
        tx
          .select({ id: plans.id })
          .from(plans)
          .where(eq(plans.userId, userId))
          .orderBy(plans.id)
          .for("update")
      )
    );

  const [target] = await tx
    .select({ id: plans.id })
    .from(plans)
    .where(livePlanOf(userId, planId));

  if (target === undefined) {
    return null;
  }

  await tx
    .update(plans)
    .set({ isActive: sql`(${plans.id} = ${planId})` })
    .where(
      and(
        eq(plans.userId, userId),
        or(eq(plans.isActive, true), eq(plans.id, planId))
      )
    );
  await recordWeeklyGoal(tx, userId);
  const [activated] = await findPlanSummaries(tx, userId, planId);

  return activated ?? null;
};

/** A set to perform, as a Plan write takes it. */
export interface PlanSetInput {
  reps_recommended: number;
  rest_recommended: number;
  /** In the User's unit (kg for metric, lbs for us/uk), never converted. */
  weight_recommended: number;
}

/**
 * An Exercise as a write names it, by its Exercise slug. The slug isn't
 * checked here: that's the tool layer's job (ADR 0010).
 */
export interface PlanExerciseInput {
  exercise_slug: string;
  /** In the order they are performed. */
  sets: PlanSetInput[];
}

export interface PlanRoutineInput {
  /**
   * The Routine's Cover id, chosen by the caller (services never choose one);
   * none stores `null`.
   */
  cover?: string | null;
  description: string;
  /** In the order they are performed. */
  exercises: PlanExerciseInput[];
  name: string;
}

/** Deprecated: the old name of `PlanRoutineInput` (ADR 0029). */
export type PlanWorkoutInput = PlanRoutineInput;

/**
 * A Plan's own columns, as a Plan write takes them. Only the name and the
 * frequency are required: the four details are optional (ADR 0017), and left
 * out or `null` the Plan has none of them.
 */
export interface PlanMetadata {
  description: string;
  experience_level?: string | null;
  frequency: number;
  goal?: string | null;
  name: string;
  note?: string | null;
  place?: string | null;
  workout_duration?: number | null;
}

/**
 * A Plan to create, its Routines under `routines`; every `order` comes from
 * the array positions (1-based).
 */
export interface NewPlanWithRoutines extends PlanMetadata {
  /** In rotation order. */
  routines: PlanRoutineInput[];
  workouts?: never;
}

/**
 * Deprecated: a Plan to create with its Routines under their old name,
 * `workouts` (ADR 0029); `createPlan` takes either.
 */
export interface NewPlan extends PlanMetadata {
  routines?: never;
  /** In rotation order. */
  workouts: PlanRoutineInput[];
}

/** The Routines a write sends, under one name or the other, never both. */
interface RoutinesUnderEitherName<R> {
  routines?: R[] | undefined;
  workouts?: R[] | undefined;
}

/**
 * The Routines a write sent, whichever name it used (ADR 0029): `undefined`
 * for neither. Both is a caller's mistake the Public API refuses before it
 * gets here, so it throws rather than guess.
 */
const sentRoutines = <R>({
  routines,
  workouts,
}: RoutinesUnderEitherName<R>): R[] | undefined => {
  if (routines !== undefined && workouts !== undefined) {
    throw new Error(
      "A Plan write takes its Routines under `routines` or `workouts`, not both"
    );
  }

  return routines ?? workouts;
};

/** The Routines a write must send, whichever name it used. */
const requiredRoutines = <R>(plan: RoutinesUnderEitherName<R>): R[] => {
  const routines = sentRoutines(plan);

  if (routines === undefined) {
    throw new Error("A Plan write sends its Routines under `routines`");
  }

  return routines;
};

interface PlanMetadataColumns<M extends Partial<PlanMetadata>> {
  description: M["description"];
  experienceLevel: M["experience_level"];
  frequency: M["frequency"];
  goal: M["goal"];
  name: M["name"];
  note: M["note"];
  place: M["place"];
  workoutDuration: M["workout_duration"];
}

/**
 * The plans columns for the metadata fields given. Drizzle leaves a column
 * whose value is `undefined` out of an UPDATE's SET (and an INSERT gives it
 * its default), so a field not given stays unchanged.
 */
const metadataColumns = <M extends Partial<PlanMetadata>>(
  metadata: M
): PlanMetadataColumns<M> => ({
  description: metadata.description,
  experienceLevel: metadata.experience_level,
  frequency: metadata.frequency,
  goal: metadata.goal,
  name: metadata.name,
  note: metadata.note,
  place: metadata.place,
  workoutDuration: metadata.workout_duration,
});

/** A row id the statement before just returned, by its key. */
const insertedId = <K>(ids: Map<K, string>, key: K) => {
  const id = ids.get(key);

  if (id === undefined) {
    throw new Error(`No inserted row for ${String(key)}`);
  }

  return id;
};

/** Keys a Routine Exercise by its Routine and its position in it. */
const exerciseKey = (routineId: string, order: number) =>
  `${routineId}:${order}`;

/**
 * Inserts a Plan's Routines, their Exercises and sets, each `order` from its
 * array position (1-based): one statement per table. Rows are matched to
 * their parents by `order`, never by the order RETURNING lists them in.
 */
const insertRoutines = async (
  tx: Transaction,
  planId: string,
  planRoutines: PlanRoutineInput[]
) => {
  if (planRoutines.length === 0) {
    return;
  }

  const insertedRoutines = await tx
    .insert(routinesTable)
    .values(
      planRoutines.map((routine, index) => ({
        cover: routine.cover ?? null,
        description: routine.description,
        name: routine.name,
        order: index + 1,
        planId,
      }))
    )
    .returning({ id: routinesTable.id, order: routinesTable.order });

  const routineIds = new Map(
    insertedRoutines.map((routine) => [routine.order, routine.id])
  );

  const exerciseRows = planRoutines.flatMap((routine, routineIndex) =>
    routine.exercises.map((exercise, index) => ({
      exerciseSlug: exercise.exercise_slug,
      order: index + 1,
      routineId: insertedId(routineIds, routineIndex + 1),
    }))
  );

  if (exerciseRows.length === 0) {
    return;
  }

  const insertedExercises = await tx
    .insert(routineExercisesTable)
    .values(exerciseRows)
    .returning({
      id: routineExercisesTable.id,
      order: routineExercisesTable.order,
      routineId: routineExercisesTable.routineId,
    });

  const exerciseIds = new Map(
    insertedExercises.map((exercise) => [
      exerciseKey(exercise.routineId, exercise.order),
      exercise.id,
    ])
  );

  const setRows = planRoutines.flatMap((routine, routineIndex) =>
    routine.exercises.flatMap((exercise, exerciseIndex) => {
      const routineExerciseId = insertedId(
        exerciseIds,
        exerciseKey(insertedId(routineIds, routineIndex + 1), exerciseIndex + 1)
      );

      return exercise.sets.map((set, index) => ({
        order: index + 1,
        repsRecommended: set.reps_recommended,
        restRecommended: set.rest_recommended,
        routineExerciseId,
        weightRecommended: String(set.weight_recommended),
      }));
    })
  );

  if (setRows.length > 0) {
    await tx.insert(routineExerciseSetsTable).values(setRows);
  }
};

/** How a Plan is created. */
export interface CreatePlanOptions {
  /**
   * Make it the User's active Plan, every other one inactive (default
   * `true`). With `false` it's created inactive and the active Plan stays.
   */
  activate?: boolean;
  /**
   * The caller's key for this create (a re-run eve step passes the same one,
   * ADR 0027): stored on the Plan, and a repeat with the same key by the same
   * User answers the Plan the first call made and writes nothing. None, or
   * empty, creates a Plan every time.
   */
  requestKey?: string;
}

/**
 * The Plan an earlier create with this request key made. Throws when it has
 * been deleted since: the key is spent, and answering no Plan would let the
 * caller believe nothing was saved.
 */
const repeatedPlan = async (
  tx: Transaction,
  userId: string,
  requestKey: string | undefined
): Promise<PlanDetailWithRoutines> => {
  if (requestKey === undefined) {
    throw new Error("A Plan insert without a request key was skipped");
  }

  const [first] = await tx
    .select({ id: plans.id })
    .from(plans)
    .where(and(eq(plans.userId, userId), eq(plans.requestKey, requestKey)));

  const detail =
    first === undefined ? null : await getPlan(tx, userId, first.id);

  if (!detail) {
    throw new Error("The Plan created with this request key is gone");
  }

  return detail;
};

/**
 * Creates a Plan for the User with its Routines, Exercises and sets, in array
 * order, and by default makes it the User's active Plan. Returns the Plan in
 * full. The Routines come under `routines` or, by their old name, `workouts`
 * (ADR 0029); both throws.
 * Runs in `tx` from `asUser`, so it commits fully or not at all; RLS and the
 * retired-id triggers refuse a `userId` other than the caller's own.
 * Exercise slugs aren't checked.
 * With a `requestKey` the Plan row goes in `ON CONFLICT DO NOTHING` against
 * the per-User unique key: a repeat finds the Plan the first call made, and a
 * concurrent one waits for it to commit, then finds it; either way it answers
 * that Plan as it is now and writes nothing (no activation, no Weekly goal).
 */
export const createPlan = async (
  tx: Transaction,
  userId: string,
  plan: NewPlan | NewPlanWithRoutines,
  { activate = true, requestKey }: CreatePlanOptions = {}
): Promise<PlanDetailWithRoutines> => {
  const key = requestKey === "" ? undefined : requestKey;
  const routines = requiredRoutines<PlanRoutineInput>(plan);

  const [created] = await tx
    .insert(plans)
    .values({ ...metadataColumns(plan), requestKey: key, userId })
    .onConflictDoNothing({
      target: [plans.userId, plans.requestKey],
      where: sql`request_key is not null`,
    })
    .returning({ id: plans.id });

  if (created === undefined) {
    return await repeatedPlan(tx, userId, key);
  }

  await insertRoutines(tx, created.id, routines);

  if (activate) {
    await activatePlan(tx, userId, created.id);
  }

  const detail = await getPlan(tx, userId, created.id);

  if (!detail) {
    throw new Error(`Plan ${created.id} vanished after it was created`);
  }

  return detail;
};

/**
 * Changes to a Plan: only the metadata fields given (`note: null` clears the
 * note) and, with `routines` (or by their old name `workouts`, never both),
 * the complete new list of Routines.
 */
export interface PlanChanges extends Partial<PlanMetadata> {
  /** Replaces every Routine, in rotation order. */
  routines?: PlanRoutineInput[];
  /** Deprecated: `routines` under its old name (ADR 0029). */
  workouts?: PlanRoutineInput[];
}

/**
 * Updates one of the User's live Plans and returns it in full, or `null`
 * without changing anything when the User has no such live Plan (missing,
 * soft-deleted or another User's). Only the given metadata fields change,
 * plus `updated_at`. Without `routines` (or `workouts`) the Routines and their
 * ids stay; with them every Routine is deleted and recreated from the list, in
 * array order (new ids; past Workout Sessions keep their logged sets but lose
 * the link to their Routine). Both names at once throws, before anything is
 * written. Does not change which Plan is active.
 * Runs in `tx` from `asUser`, so it commits fully or not at all.
 *
 * The Plan row is locked first, by its UPDATE, before any Routine, the order
 * `finishWorkoutSession` takes its locks in. Exercise slugs
 * aren't checked.
 */
export const updatePlan = async (
  tx: Transaction,
  userId: string,
  planId: string,
  { routines, workouts, ...metadata }: PlanChanges
): Promise<PlanDetailWithRoutines | null> => {
  const newRoutines = sentRoutines({ routines, workouts });

  const [updated] = await tx
    .update(plans)
    .set({ ...metadataColumns(metadata), updatedAt: sql`now()` })
    .where(livePlanOf(userId, planId))
    .returning({ id: plans.id });

  if (updated === undefined) {
    return null;
  }

  if (metadata.frequency !== undefined) {
    // A no-op unless it's the active Plan's frequency that changed
    await recordWeeklyGoal(tx, userId);
  }

  if (newRoutines) {
    await tx.delete(routinesTable).where(eq(routinesTable.planId, planId));
    await insertRoutines(tx, planId, newRoutines);
  }

  return await getPlan(tx, userId, planId);
};

/** A set as a whole-Plan save takes it: with its id when it's kept. */
export interface SavedPlanSet extends PlanSetInput {
  id?: string;
}

/** A Routine Exercise as a whole-Plan save takes it: with its id when it's kept. */
export interface SavedPlanExercise {
  exercise_slug: string;
  id?: string;
  /** In the order they are performed. */
  sets: SavedPlanSet[];
}

/** A Routine as a whole-Plan save takes it: with its id when it's kept. */
export interface SavedPlanRoutine {
  /** None clears it (stored as an empty description). */
  description?: string;
  /** In the order they are performed. */
  exercises: SavedPlanExercise[];
  id?: string;
  name: string;
}

/** Deprecated: the old name of `SavedPlanRoutine` (ADR 0029). */
export type SavedPlanWorkout = SavedPlanRoutine;

/**
 * A whole Plan as the Plan builder saves it (ADR 0016): every detail (an
 * optional one left out is cleared) and every Routine, Routine Exercise and
 * set it keeps, each with the id it was read with, plus new ones without.
 */
export interface SavedPlanWithRoutines extends Omit<
  PlanMetadata,
  "description"
> {
  description?: string;
  /** In rotation order. */
  routines: SavedPlanRoutine[];
  workouts?: never;
}

/**
 * Deprecated: a whole Plan with its Routines under their old name, `workouts`
 * (ADR 0029); `savePlan` takes either.
 */
export interface SavedPlan extends Omit<PlanMetadata, "description"> {
  description?: string;
  routines?: never;
  /** In rotation order. */
  workouts: SavedPlanRoutine[];
}

/**
 * Picks the Covers of the Routines a save creates: given them, in the order
 * they're sent, and the Cover ids the kept Routines hold (read in the save's
 * own transaction), it answers one per new Routine, in that order.
 */
export type CoverNewRoutines = (
  newRoutines: SavedPlanRoutine[],
  usedCoverIds: string[]
) => (string | null)[];

export interface SavePlanOptions {
  /**
   * Picks the new Routines' Covers. Services never choose one (ADR 0014);
   * without it the new Routines get none.
   */
  coverNewRoutines?: CoverNewRoutines;
  /**
   * Deprecated: `coverNewRoutines` under its old name (ADR 0029); never both.
   */
  coverNewWorkouts?: CoverNewRoutines;
}

export type SavePlanResult =
  | { plan: PlanDetailWithRoutines; status: "saved" }
  /**
   * An id that isn't one of this Plan's rows, sits under another parent than
   * the one it was sent under, or is sent twice; nothing was written.
   */
  | { ids: string[]; status: "invalid_ids" }
  | { status: "not_found" };

/** The ids a Plan has, each with its parent's. */
interface PlanTree {
  exerciseRoutine: Map<string, string>;
  routineCover: Map<string, string | null>;
  setExercise: Map<string, string>;
}

/**
 * Row-locks the Plan's Routines and Routine Exercises (`FOR NO KEY UPDATE`,
 * in that order, the order Arnold's edits lock them in) and reads every id of
 * the Plan with its parent's.
 */
const lockPlanTree = async (
  tx: Transaction,
  planId: string
): Promise<PlanTree> => {
  const routineRows = await tx
    .select({ cover: routinesTable.cover, id: routinesTable.id })
    .from(routinesTable)
    .where(eq(routinesTable.planId, planId))
    .orderBy(routinesTable.id)
    .for("no key update");

  const routineIds = routineRows.map((routine) => routine.id);

  const exerciseRows =
    routineIds.length === 0
      ? []
      : await tx
          .select({
            id: routineExercisesTable.id,
            routineId: routineExercisesTable.routineId,
          })
          .from(routineExercisesTable)
          .where(inArray(routineExercisesTable.routineId, routineIds))
          .orderBy(routineExercisesTable.id)
          .for("no key update");

  const exerciseIds = exerciseRows.map((exercise) => exercise.id);

  const setRows =
    exerciseIds.length === 0
      ? []
      : await tx
          .select({
            id: routineExerciseSetsTable.id,
            routineExerciseId: routineExerciseSetsTable.routineExerciseId,
          })
          .from(routineExerciseSetsTable)
          .where(
            inArray(routineExerciseSetsTable.routineExerciseId, exerciseIds)
          );

  return {
    exerciseRoutine: new Map(
      exerciseRows.map((exercise) => [exercise.id, exercise.routineId])
    ),
    routineCover: new Map(
      routineRows.map((routine) => [routine.id, routine.cover])
    ),
    setExercise: new Map(setRows.map((set) => [set.id, set.routineExerciseId])),
  };
};

/**
 * The sent ids the save can't keep: one that isn't the Plan's, sits under
 * another parent than the one it's sent under (a kept row is never moved, and
 * a new row's children are new too), or is sent more than once.
 */
const invalidIds = (tree: PlanTree, routines: SavedPlanRoutine[]) => {
  const seen = new Set<string>();
  const invalid = new Set<string>();

  /** Accepts `id` when it's new to the body and `belongs`. */
  const check = (id: string, belongs: boolean) => {
    if (seen.has(id) || !belongs) {
      invalid.add(id);
    }

    seen.add(id);
  };

  for (const routine of routines) {
    if (routine.id !== undefined) {
      check(routine.id, tree.routineCover.has(routine.id));
    }

    for (const exercise of routine.exercises) {
      if (exercise.id !== undefined) {
        check(
          exercise.id,
          routine.id !== undefined &&
            tree.exerciseRoutine.get(exercise.id) === routine.id
        );
      }

      for (const set of exercise.sets) {
        if (set.id !== undefined) {
          check(
            set.id,
            exercise.id !== undefined &&
              tree.setExercise.get(set.id) === exercise.id
          );
        }
      }
    }
  }

  return [...invalid];
};

/** `id` as Postgres prints a uuid (lowercase), so it compares with the ones read. */
const lowercase = <T extends { id?: string }>(row: T): T =>
  row.id === undefined ? row : { ...row, id: row.id.toLowerCase() };

/** The Routines with every id as Postgres prints it. */
const withLowercaseIds = (routines: SavedPlanRoutine[]) =>
  routines.map((routine) => ({
    ...lowercase(routine),
    exercises: routine.exercises.map((exercise) => ({
      ...lowercase(exercise),
      sets: exercise.sets.map(lowercase),
    })),
  }));

/** The ids of the rows a list sends with one. */
const keptIds = (rows: readonly { id?: string }[]) =>
  rows.flatMap((row) => (row.id === undefined ? [] : [row.id]));

/**
 * Deletes the Plan's rows the save leaves out, parents first: a left-out
 * Routine takes its Routine Exercises and sets with it (a cascade), and its
 * Workout Sessions lose the link (`ON DELETE SET NULL`).
 */
const deleteLeftOut = async (
  tx: Transaction,
  planId: string,
  savedRoutines: SavedPlanRoutine[]
) => {
  const keptRoutineIds = keptIds(savedRoutines);
  const savedExercises = savedRoutines.flatMap((routine) => routine.exercises);
  const keptExerciseIds = keptIds(savedExercises);
  await tx
    .delete(routinesTable)
    .where(
      and(
        eq(routinesTable.planId, planId),
        notInArray(routinesTable.id, keptRoutineIds)
      )
    );
  await tx
    .delete(routineExercisesTable)
    .where(
      and(
        inArray(routineExercisesTable.routineId, keptRoutineIds),
        notInArray(routineExercisesTable.id, keptExerciseIds)
      )
    );
  await tx
    .delete(routineExerciseSetsTable)
    .where(
      and(
        inArray(routineExerciseSetsTable.routineExerciseId, keptExerciseIds),
        notInArray(
          routineExerciseSetsTable.id,
          keptIds(savedExercises.flatMap((exercise) => exercise.sets))
        )
      )
    );
};

/** `(id, …)` rows of a VALUES list, for one UPDATE … FROM of kept rows. */
const valuesList = (rows: SQL[]) => sql.join(rows, sql`, `);

/**
 * Updates the kept Routines in place (never their Cover) and inserts the new
 * ones with the Cover picked for each; answers every Routine's id, in the
 * order sent.
 */
const saveRoutines = async (
  tx: Transaction,
  planId: string,
  savedRoutines: SavedPlanRoutine[],
  newCovers: Map<SavedPlanRoutine, string | null>
): Promise<string[]> => {
  const kept = savedRoutines.flatMap((routine, index) =>
    routine.id === undefined
      ? []
      : [
          sql`(${routine.id}::uuid, ${index + 1}::integer, ${routine.name}::text, ${routine.description ?? ""}::text)`,
        ]
  );

  if (kept.length > 0) {
    await tx.execute(sql`
      update ${routinesTable} set
        "order" = v.position, name = v.name, description = v.description,
        updated_at = now()
      from (values ${valuesList(kept)}) as v(id, position, name, description)
      where ${routinesTable.id} = v.id`);
  }

  const added = savedRoutines.flatMap((routine, index) =>
    routine.id === undefined
      ? [
          {
            cover: newCovers.get(routine) ?? null,
            description: routine.description ?? "",
            name: routine.name,
            order: index + 1,
            planId,
          },
        ]
      : []
  );

  const inserted =
    added.length === 0
      ? []
      : await tx
          .insert(routinesTable)
          .values(added)
          .returning({ id: routinesTable.id, order: routinesTable.order });

  const insertedIds = new Map(inserted.map((row) => [row.order, row.id]));

  return savedRoutines.map(
    (routine, index) => routine.id ?? insertedId(insertedIds, index + 1)
  );
};

/**
 * Updates the kept Routine Exercises in place and inserts the new ones under
 * their Routine (`routineIds`, in the order sent); answers every Routine
 * Exercise's id, in the order of `savedRoutines`' Exercises flattened.
 */
const saveExercises = async (
  tx: Transaction,
  savedRoutines: SavedPlanRoutine[],
  routineIds: string[]
): Promise<string[]> => {
  const rows = savedRoutines.flatMap((routine, routineIndex) =>
    routine.exercises.map((exercise, index) => ({
      exercise,
      order: index + 1,
      routineId: routineIds[routineIndex],
    }))
  );

  const kept = rows.flatMap(({ exercise, order }) =>
    exercise.id === undefined
      ? []
      : [
          sql`(${exercise.id}::uuid, ${order}::integer, ${exercise.exercise_slug}::text)`,
        ]
  );

  if (kept.length > 0) {
    await tx.execute(sql`
      update ${routineExercisesTable} set
        "order" = v.position, exercise_slug = v.slug, updated_at = now()
      from (values ${valuesList(kept)}) as v(id, position, slug)
      where ${routineExercisesTable.id} = v.id`);
  }

  const added = rows.flatMap(({ exercise, order, routineId }) =>
    exercise.id === undefined
      ? [{ exerciseSlug: exercise.exercise_slug, order, routineId }]
      : []
  );

  const inserted =
    added.length === 0
      ? []
      : await tx.insert(routineExercisesTable).values(added).returning({
          id: routineExercisesTable.id,
          order: routineExercisesTable.order,
          routineId: routineExercisesTable.routineId,
        });

  const insertedIds = new Map(
    inserted.map((row) => [exerciseKey(row.routineId, row.order), row.id])
  );

  return rows.map(
    ({ exercise, order, routineId }) =>
      exercise.id ?? insertedId(insertedIds, exerciseKey(routineId, order))
  );
};

/**
 * Updates the kept sets in place and inserts the new ones under their Routine
 * Exercise (`exerciseIds`, in the order of `savedExercises`).
 */
const saveSets = async (
  tx: Transaction,
  savedExercises: SavedPlanExercise[],
  exerciseIds: string[]
) => {
  const rows = savedExercises.flatMap((exercise, exerciseIndex) =>
    exercise.sets.map((set, index) => ({
      order: index + 1,
      routineExerciseId: exerciseIds[exerciseIndex],
      set,
    }))
  );

  const kept = rows.flatMap(({ order, set }) =>
    set.id === undefined
      ? []
      : [
          sql`(${set.id}::uuid, ${order}::integer, ${set.reps_recommended}::integer, ${set.rest_recommended}::integer, ${String(set.weight_recommended)}::numeric)`,
        ]
  );

  if (kept.length > 0) {
    await tx.execute(sql`
      update ${routineExerciseSetsTable} set
        "order" = v.position, reps_recommended = v.reps,
        rest_recommended = v.rest, weight_recommended = v.weight,
        updated_at = now()
      from (values ${valuesList(kept)}) as v(id, position, reps, rest, weight)
      where ${routineExerciseSetsTable.id} = v.id`);
  }

  const added = rows.flatMap(({ order, routineExerciseId, set }) =>
    set.id === undefined
      ? [
          {
            order,
            repsRecommended: set.reps_recommended,
            restRecommended: set.rest_recommended,
            routineExerciseId,
            weightRecommended: String(set.weight_recommended),
          },
        ]
      : []
  );

  if (added.length > 0) {
    await tx.insert(routineExerciseSetsTable).values(added);
  }
};

/** The Cover picker a save was given, under whichever name it used. */
const coverPickerOf = ({
  coverNewRoutines,
  coverNewWorkouts,
}: SavePlanOptions): CoverNewRoutines | undefined => {
  if (coverNewRoutines !== undefined && coverNewWorkouts !== undefined) {
    throw new Error(
      "A Plan save takes `coverNewRoutines` or `coverNewWorkouts`, not both"
    );
  }

  return coverNewRoutines ?? coverNewWorkouts;
};

/**
 * Saves a whole Plan of the User (ADR 0016): its details, then each Routine,
 * Routine Exercise and set in the order sent. A row sent with its id is
 * updated in place (a Routine keeps its Cover), one sent without is created
 * (a Routine with the Cover `coverNewRoutines` picks), and a row of the Plan
 * the body leaves out is deleted, its Workout Sessions keeping their logged
 * sets but losing the link to a deleted Routine. Every `order` comes from the
 * array positions (1-based). An optional detail left out is cleared. Doesn't
 * change which Plan is active, and records the Weekly goal (a change only when
 * the active Plan's frequency changed). Returns the Plan in full.
 *
 * The Routines come under `routines` or, by their old name, `workouts`, and
 * the Cover picker as `coverNewRoutines` or `coverNewWorkouts` (ADR 0029);
 * both names at once throws, before anything is read or written.
 *
 * `not_found` (missing, soft-deleted or another User's Plan) and
 * `invalid_ids` change nothing. Runs in `tx` from `asUser`, so it commits
 * fully or not at all; the last save wins, with no version check.
 *
 * The Plan row is locked first, then its Routines, then its Routine
 * Exercises: the order `updatePlan`, `finishWorkoutSession` and Arnold's edits
 * take theirs in. Exercise slugs aren't checked.
 */
export const savePlan = async (
  tx: Transaction,
  userId: string,
  planId: string,
  plan: SavedPlan | SavedPlanWithRoutines,
  options: SavePlanOptions = {}
): Promise<SavePlanResult> => {
  const sentRoutineList = requiredRoutines<SavedPlanRoutine>(plan);
  const coverNewRoutines = coverPickerOf(options);

  const [locked] = await tx
    .select({ id: plans.id })
    .from(plans)
    .where(livePlanOf(userId, planId))
    .for("no key update");

  if (locked === undefined) {
    return { status: "not_found" };
  }

  const tree = await lockPlanTree(tx, planId);
  const savedRoutines = withLowercaseIds(sentRoutineList);
  const invalid = invalidIds(tree, savedRoutines);

  if (invalid.length > 0) {
    return { ids: invalid, status: "invalid_ids" };
  }

  await tx
    .update(plans)
    .set({
      ...metadataColumns(plan),
      // Left out clears them, rather than leaving them as they were
      description: plan.description ?? null,
      experienceLevel: plan.experience_level ?? null,
      goal: plan.goal ?? null,
      note: plan.note ?? null,
      place: plan.place ?? null,
      updatedAt: sql`now()`,
      workoutDuration: plan.workout_duration ?? null,
    })
    .where(eq(plans.id, planId));

  const keptRoutineIds = keptIds(savedRoutines);
  await deleteLeftOut(tx, planId, savedRoutines);

  const newRoutines = savedRoutines.filter((r) => r.id === undefined);

  const covers =
    coverNewRoutines?.(
      newRoutines,
      keptRoutineIds.flatMap((id) => {
        const cover = tree.routineCover.get(id);

        return cover !== undefined && cover !== null && cover !== ""
          ? [cover]
          : [];
      })
    ) ?? [];

  const routineIds = await saveRoutines(
    tx,
    planId,
    savedRoutines,
    new Map(newRoutines.map((routine, i) => [routine, covers[i] ?? null]))
  );

  const exerciseIds = await saveExercises(tx, savedRoutines, routineIds);
  await saveSets(
    tx,
    savedRoutines.flatMap((routine) => routine.exercises),
    exerciseIds
  );

  await recordWeeklyGoal(tx, userId);
  const saved = await getPlan(tx, userId, planId);

  if (!saved) {
    throw new Error(`Plan ${planId} vanished while it was saved`);
  }

  return { plan: saved, status: "saved" };
};
