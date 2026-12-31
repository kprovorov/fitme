import { randomUUID } from "node:crypto";

import { cleanNote } from "@fitme/core/notes";
import type { NoteRefusal } from "@fitme/core/notes";
import {
  personalRecords,
  plans,
  routineExerciseSets,
  routineExercises,
  workoutExerciseSets,
  workoutExercises,
  workouts,
  routines,
} from "@fitme/db";
import type { Transaction } from "@fitme/db";
import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  max,
  sql,
} from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";

import { expectedNoteText } from "./expected-note";
import {
  awardPersonalRecords,
  lockPersonalRecordHistory,
  personalRecordsOfWorkout,
} from "./personal-records";
import type { WorkoutPersonalRecord } from "./personal-records";
import { lockProfileUnits } from "./profile";
import {
  readStored,
  readStoredOrNull,
  roundedForRead,
} from "./stored-decimals";
import { recordWeeklyGoal } from "./weekly-goals";

/**
 * A timestamp as PostgREST rendered it (`2026-10-01T10:00:00.123456+00:00`),
 * so outputs don't change shape: `pg` would return `2026-10-01 10:00:00+00`.
 */
const timestampText = <T extends string | null = string>(column: AnyPgColumn) =>
  sql<T>`to_json(${column}) #>> '{}'`;

export type WorkoutStatus = "finished" | "in_progress";

const statusOf = (finishedAt: string | null): WorkoutStatus =>
  finishedAt !== null && finishedAt !== "" ? "finished" : "in_progress";

/** The Routine a Workout was started from (ADR 0029). */
export interface RoutineRef {
  id: string;
  name: string;
}

/** A Plan reference whose name may be unset. */
interface PlanRef {
  id: string;
  name: string | null;
}

/** One set of a Workout; weights are in the User's unit. */
export interface WorkoutSet {
  id: string;
  logged_at: string | null;
  /** The User's note on the set (`GLOSSARY.md`, Note), `null` for none. */
  note: string | null;
  order: number;
  reps_completed: number | null;
  reps_recommended: number | null;
  rest_recommended: number | null;
  weight_completed: number | null;
  weight_recommended: number | null;
}

export interface WorkoutExercise {
  /**
   * The Exercise, by its Exercise slug: details come from the Library (the
   * Public API's `/v1/exercises`, or the in-memory Library in MCP and Arnold).
   */
  exercise_slug: string;
  id: string;
  order: number;
  sets: WorkoutSet[];
}

/** A Workout with its exercises and sets, each in order. */
export interface WorkoutDetail {
  exercises: WorkoutExercise[];
  finished_at: string | null;
  id: string;
  plan: PlanRef | null;
  /** Its Routine, `null` once that Routine is gone. */
  routine: RoutineRef | null;
  started_at: string;
  status: WorkoutStatus;
}

export interface WorkoutSummary {
  /** Reps completed across its logged sets; above zero once a set has reps. */
  completed_rep_count: number;
  exercise_count: number;
  finished_at: string | null;
  id: string;
  logged_set_count: number;
  /**
   * The Personal records it earned when it was finished, by Exercise slug,
   * weights in the User's unit; empty for none.
   */
  personal_records: WorkoutPersonalRecord[];
  plan: PlanRef | null;
  /** Its Routine, `null` once that Routine is gone. */
  routine: RoutineRef | null;
  set_count: number;
  started_at: string;
  status: WorkoutStatus;
  /**
   * The Exercises it has with a set with positive reps, each slug once (as
   * stored, unchecked: ADR 0010) with its count of such sets, an Exercise in
   * it twice adding up; most sets first, ties by slug. Empty for none.
   */
  trained_exercises: TrainedExercise[];
  /**
   * Weight × reps over its logged sets, in the User's unit; a set without a
   * weight adds nothing.
   */
  volume: number;
}

export interface TrainedExercise {
  exercise_slug: string;
  /** Its sets with positive reps in the Workout. */
  set_count: number;
}

export type WorkoutStatusFilter = "all" | WorkoutStatus;

export interface ListWorkoutsOptions {
  limit: number;
  offset: number;
  status: WorkoutStatusFilter;
}

export interface WorkoutPage {
  workouts: WorkoutSummary[];
  total: number;
}

interface JoinedRefs {
  planId: string | null;
  planName: string | null;
  routineId: string | null;
  routineName: string | null;
}

/**
 * The left-joined Routine and Plan, or `null` where the join found none. A
 * Plan's name may be unset; a Routine's never is, so a null one means no
 * match.
 */
const refsOf = ({ planId, planName, routineId, routineName }: JoinedRefs) => ({
  plan: planId === null ? null : { id: planId, name: planName },
  routine:
    routineId === null || routineName === null
      ? null
      : { id: routineId, name: routineName },
});

const workoutColumns = {
  finishedAt: timestampText<string | null>(workouts.finishedAt),
  id: workouts.id,
  planId: plans.id,
  planName: plans.name,
  routineId: routines.id,
  routineName: routines.name,
  startedAt: timestampText(workouts.startedAt),
};

const setColumns = {
  id: workoutExerciseSets.id,
  loggedAt: timestampText<string | null>(workoutExerciseSets.loggedAt),
  note: workoutExerciseSets.note,
  order: workoutExerciseSets.order,
  repsCompleted: workoutExerciseSets.repsCompleted,
  repsRecommended: workoutExerciseSets.repsRecommended,
  restRecommended: workoutExerciseSets.restRecommended,
  weightCompleted: workoutExerciseSets.weightCompleted,
  weightRecommended: workoutExerciseSets.weightRecommended,
};

interface SetRow {
  id: string;
  loggedAt: string | null;
  note: string | null;
  order: number;
  repsCompleted: number | null;
  repsRecommended: number | null;
  restRecommended: number | null;
  weightCompleted: string | null;
  weightRecommended: string | null;
}

const toSet = (row: SetRow): WorkoutSet => ({
  id: row.id,
  logged_at: row.loggedAt,
  note: row.note,
  order: row.order,
  reps_completed: row.repsCompleted,
  reps_recommended: row.repsRecommended,
  rest_recommended: row.restRecommended,
  weight_completed: readStoredOrNull(row.weightCompleted),
  weight_recommended: readStoredOrNull(row.weightRecommended),
});

const statusCondition = (status: WorkoutStatusFilter) => {
  if (status === "in_progress") {
    return isNull(workouts.finishedAt);
  }

  return status === "finished" ? isNotNull(workouts.finishedAt) : undefined;
};

/**
 * A Workout's trained Exercises (`WorkoutSummary`'s `trained_exercises`),
 * correlated to the outer `workouts` row so the page's own statement works it
 * out. Ties by slug in byte order ("C"), so the order never depends on the
 * database's locale.
 */
const trainedExercisesOfWorkout = sql<TrainedExercise[]>`(
  select coalesce(
    json_agg(
      json_build_object('exercise_slug', trained.slug, 'set_count', trained.set_count)
      order by trained.set_count desc, trained.slug collate "C"
    ),
    '[]'::json
  )
  from (
    select ${workoutExercises.exerciseSlug} as slug, count(*)::int as set_count
    from ${workoutExercises}
    join ${workoutExerciseSets}
      on ${workoutExerciseSets.workoutExerciseId} = ${workoutExercises.id}
    where ${workoutExercises.workoutId} = ${workouts.id}
      and ${workoutExerciseSets.repsCompleted} > 0
    group by ${workoutExercises.exerciseSlug}
  ) as trained
)`;

const countOf = (subquery: SQL) =>
  sql<number>`(${subquery})::int`.mapWith(Number);

const countWorkouts = async (tx: Transaction, where: SQL | undefined) => {
  const [{ total }] = await tx
    .select({ total: count() })
    .from(workouts)
    .where(where);

  return total;
};

/**
 * The User's Workouts, newest first, with their Routine and Plan and how many
 * sets were logged, in `tx` (from `asUser`; RLS hides every other User's). An
 * offset past the end is an empty page.
 */
export const listWorkouts = async (
  tx: Transaction,
  { limit, offset, status }: ListWorkoutsOptions
): Promise<WorkoutPage> => {
  const where = statusCondition(status);
  const workoutExerciseIds = sql`select ${workoutExercises.id} from ${workoutExercises} where ${workoutExercises.workoutId} = ${workouts.id}`;

  const rows = await tx
    .select({
      ...workoutColumns,
      // An unlogged set has no reps, so it adds to neither.
      completedRepCount: countOf(
        sql`select coalesce(sum(${workoutExerciseSets.repsCompleted}), 0) from ${workoutExerciseSets} where ${workoutExerciseSets.workoutExerciseId} in (${workoutExerciseIds})`
      ),
      exerciseCount: countOf(
        sql`select count(*) from ${workoutExercises} where ${workoutExercises.workoutId} = ${workouts.id}`
      ),
      loggedSetCount: countOf(
        sql`select count(*) from ${workoutExerciseSets} where ${workoutExerciseSets.workoutExerciseId} in (${workoutExerciseIds}) and ${workoutExerciseSets.loggedAt} is not null`
      ),
      personalRecords: personalRecordsOfWorkout,
      setCount: countOf(
        sql`select count(*) from ${workoutExerciseSets} where ${workoutExerciseSets.workoutExerciseId} in (${workoutExerciseIds})`
      ),
      trainedExercises: trainedExercisesOfWorkout,
      // counted in the page's own statement, so it matches the rows
      total: sql<number>`(count(*) over ())::int`.mapWith(Number),
      // Off the weights as they're read, so it's what the shown sets add up to
      volume:
        sql<number>`(select coalesce(sum(coalesce(${roundedForRead(workoutExerciseSets.weightCompleted)}, 0) * ${workoutExerciseSets.repsCompleted}), 0) from ${workoutExerciseSets} where ${workoutExerciseSets.workoutExerciseId} in (${workoutExerciseIds}))::float8`.mapWith(
          Number
        ),
    })
    .from(workouts)
    .leftJoin(routines, eq(routines.id, workouts.routineId))
    .leftJoin(plans, eq(plans.id, workouts.planId))
    .where(where)
    .orderBy(desc(workouts.startedAt), asc(workouts.id))
    .limit(limit)
    .offset(offset);

  const [first] = rows;

  // An empty page has no row to carry the total: count on its own (no rows
  // to disagree with).
  const total =
    first === undefined ? await countWorkouts(tx, where) : first.total;

  return {
    workouts: rows.map((row) => ({
      completed_rep_count: row.completedRepCount,
      exercise_count: row.exerciseCount,
      finished_at: row.finishedAt,
      id: row.id,
      logged_set_count: row.loggedSetCount,
      personal_records: row.personalRecords,
      set_count: row.setCount,
      started_at: row.startedAt,
      status: statusOf(row.finishedAt),
      trained_exercises: row.trainedExercises,
      volume: row.volume,
      ...refsOf(row),
    })),
    total,
  };
};

/**
 * The Workouts matching `where`, in `orderBy` order, each with its Routine and
 * Plan, and its exercises and their sets in order. One statement, so a
 * concurrent delete can't leave a half-read workout (READ COMMITTED gives each
 * statement its own snapshot).
 */
const findWorkoutDetails = async (
  tx: Transaction,
  where: SQL,
  orderBy: SQL[] = []
): Promise<WorkoutDetail[]> => {
  const rows = await tx
    .select({
      ...workoutColumns,
      exerciseSlug: workoutExercises.exerciseSlug,
      workoutExerciseId: workoutExercises.id,
      workoutExerciseOrder: workoutExercises.order,
      ...setColumns,
      id: workouts.id,
      setId: workoutExerciseSets.id,
      setOrder: workoutExerciseSets.order,
    })
    .from(workouts)
    .leftJoin(routines, eq(routines.id, workouts.routineId))
    .leftJoin(plans, eq(plans.id, workouts.planId))
    .leftJoin(workoutExercises, eq(workoutExercises.workoutId, workouts.id))
    .leftJoin(
      workoutExerciseSets,
      eq(workoutExerciseSets.workoutExerciseId, workoutExercises.id)
    )
    .where(where)
    .orderBy(
      ...orderBy,
      asc(workouts.id),
      asc(workoutExercises.order),
      asc(workoutExercises.id),
      asc(workoutExerciseSets.order),
      asc(workoutExerciseSets.id)
    );

  const details = new Map<string, WorkoutDetail>();
  const exercisesById = new Map<string, WorkoutExercise>();

  for (const row of rows) {
    let workout = details.get(row.id);

    if (!workout) {
      workout = {
        exercises: [],
        finished_at: row.finishedAt,
        id: row.id,
        started_at: row.startedAt,
        status: statusOf(row.finishedAt),
        ...refsOf(row),
      };
      details.set(row.id, workout);
    }

    const {
      exerciseSlug,
      workoutExerciseId,
      workoutExerciseOrder,
      setId,
      setOrder,
    } = row;

    if (
      workoutExerciseId === null ||
      workoutExerciseOrder === null ||
      exerciseSlug === null
    ) {
      continue;
    }

    let exercise = exercisesById.get(workoutExerciseId);

    if (!exercise) {
      exercise = {
        exercise_slug: exerciseSlug,
        id: workoutExerciseId,
        order: workoutExerciseOrder,
        sets: [],
      };
      exercisesById.set(workoutExerciseId, exercise);
      workout.exercises.push(exercise);
    }

    if (setId !== null && setOrder !== null) {
      exercise.sets.push(toSet({ ...row, id: setId, order: setOrder }));
    }
  }

  return [...details.values()];
};

/**
 * One of the User's Workouts with its Routine and Plan, and its exercises and
 * their sets in order, in `tx` (from `asUser`), or `null` when there is none
 * with that id the User can see.
 */
export const getWorkout = async (
  tx: Transaction,
  workoutId: string
): Promise<WorkoutDetail | null> => {
  const [workout] = await findWorkoutDetails(tx, eq(workouts.id, workoutId));

  return workout ?? null;
};

/**
 * A Previous set (`GLOSSARY.md`, ADR 0025): what the User did in the set with
 * this number the last time they logged the Exercise.
 */
export interface PreviousSet {
  /** The set's 1-based position among its Workout Exercise's sets. */
  number: number;
  /** Always positive: a set with 0 reps is no Previous set. */
  reps_completed: number;
  /** `null` for bodyweight; in the User's unit, like every other weight. */
  weight_completed: number | null;
}

/**
 * The highest set number a Previous set can have. A Workout's sets have no cap,
 * and every Exercise of a workout with the same slug answers the same list, so
 * without one a read's size would grow with the product of the two (the Plan
 * Update's own cap on a Workout Exercise's sets is the same).
 */
export const MAX_PREVIOUS_SET_NUMBER = 100;

/** A Workout Exercise with its Previous sets. */
export interface WorkoutExerciseWithPreviousSets extends WorkoutExercise {
  /** In set order; empty without an earlier Workout with the Exercise. */
  previous_sets: PreviousSet[];
}

/** A Workout whose every Exercise carries its Previous sets. */
export interface WorkoutWithPreviousSets extends Omit<
  WorkoutDetail,
  "exercises"
> {
  exercises: WorkoutExerciseWithPreviousSets[];
}

interface PreviousSetRow extends Record<string, unknown> {
  exercise_slug: string;
  number: number;
  reps_completed: number;
  weight_completed: string | null;
}

/**
 * The Previous sets for each of `exerciseSlugs` in one of the User's Workouts,
 * by Exercise slug, in `tx` (from `asUser`; the User id is filtered on as well
 * as RLS). The slugs are the caller's, the ones it read the workout with, so an
 * Exercise replaced meanwhile never gets another slug's sets (READ COMMITTED
 * gives each statement its own snapshot). For each slug it takes the User's
 * most recent Workout that started before this one (ties by id, as Exercise
 * history orders them) holding a Workout Exercise with that exact slug and a
 * set with positive reps, and the first such Workout Exercise in it by `order`;
 * its sets are numbered by position, and only the ones with positive reps up to
 * number `MAX_PREVIOUS_SET_NUMBER` are answered. Plans and Routines don't
 * matter, and the workout itself never counts. One statement, so one snapshot;
 * a slug with nothing earlier is absent, and a workout the User hasn't got
 * answers an empty map. The earlier workouts are walked newest first through
 * `workouts_user_id_started_at_idx`, stopping at the first match, so keep the
 * lateral's `order by` on `started_at`, `id` (FIT-851).
 */
export const getPreviousSets = async (
  tx: Transaction,
  userId: string,
  workoutId: string,
  exerciseSlugs: readonly string[]
): Promise<Map<string, PreviousSet[]>> => {
  const previous = new Map<string, PreviousSet[]>();

  if (exerciseSlugs.length === 0) {
    return previous;
  }

  const slugList = sql.join(
    [...new Set(exerciseSlugs)].map((slug) => sql`(${slug})`),
    sql`, `
  );

  const { rows } = await tx.execute<PreviousSetRow>(sql`
    with answered as (
      select s.id, s.started_at
      from ${workouts} s
      where s.id = ${workoutId} and s.user_id = ${userId}
    ),
    earlier as (
      select slugs.exercise_slug, found.id
      from (values ${slugList}) as slugs (exercise_slug)
      cross join answered
      cross join lateral (
        select pe.id
        from ${workoutExercises} pe
        join ${workouts} ps on ps.id = pe.workout_id
        where pe.exercise_slug = slugs.exercise_slug
          and ps.user_id = ${userId}
          and (ps.started_at, ps.id) < (answered.started_at, answered.id)
          and exists (
            select 1
            from ${workoutExerciseSets} x
            where x.workout_exercise_id = pe.id
              and x.reps_completed > 0
          )
        order by ps.started_at desc, ps.id desc, pe."order" asc, pe.id asc
        limit 1
      ) found
    ),
    numbered as (
      select
        earlier.exercise_slug,
        (row_number() over (
          partition by x.workout_exercise_id
          order by x."order", x.id
        ))::int as number,
        x.reps_completed,
        x.weight_completed
      from earlier
      join ${workoutExerciseSets} x
        on x.workout_exercise_id = earlier.id
    )
    select
      numbered.exercise_slug,
      numbered.number,
      numbered.reps_completed,
      numbered.weight_completed
    from numbered
    where numbered.reps_completed > 0
      and numbered.number <= ${MAX_PREVIOUS_SET_NUMBER}
    order by numbered.exercise_slug, numbered.number
  `);

  for (const row of rows) {
    const sets = previous.get(row.exercise_slug) ?? [];

    sets.push({
      number: row.number,
      reps_completed: row.reps_completed,
      weight_completed: readStoredOrNull(row.weight_completed),
    });
    previous.set(row.exercise_slug, sets);
  }

  return previous;
};

/**
 * `workout` with its Previous sets (`getPreviousSets`, in the same `tx`, for
 * the slugs `workout` was read with): an Exercise with nothing earlier gets an
 * empty list.
 */
export const withPreviousSets = async (
  tx: Transaction,
  userId: string,
  workout: WorkoutDetail
): Promise<WorkoutWithPreviousSets> => {
  const previous = await getPreviousSets(
    tx,
    userId,
    workout.id,
    workout.exercises.map(({ exercise_slug }) => exercise_slug)
  );

  return {
    ...workout,
    exercises: workout.exercises.map((exercise) => ({
      ...exercise,
      previous_sets: previous.get(exercise.exercise_slug) ?? [],
    })),
  };
};

/** A Workout carrying the Personal records it earned. */
export type WithPersonalRecords<T> = T & {
  /**
   * By Exercise slug, one per slug at most, weights in the User's unit (0 for
   * bodyweight); empty for none, and always for an open Workout.
   */
  personal_records: WorkoutPersonalRecord[];
};

/**
 * `workout` with the Personal records it earned (ADR 0015), read in the same
 * `tx` (from `asUser`; the User id is filtered on as well as RLS), so a
 * finish's own records are there once the finish has awarded them. The rows are
 * the ones the workout summaries read (`personalRecordsOfWorkout`), so the two
 * agree. It takes no lock: the caller has already locked the Profile units, so
 * the weights are in the unit it answers with. An open workout has none and
 * isn't read.
 */
export const withPersonalRecords = async <
  T extends Pick<WorkoutDetail, "id" | "status">,
>(
  tx: Transaction,
  userId: string,
  workout: T
): Promise<WithPersonalRecords<T>> => {
  if (workout.status === "in_progress") {
    return { ...workout, personal_records: [] };
  }

  const rows = await tx
    .select({
      exerciseSlug: personalRecords.exerciseSlug,
      // The table's own check holds it to these kinds.
      kind: sql<WorkoutPersonalRecord["kind"]>`${personalRecords.kind}`,
      reps: personalRecords.reps,
      weight: personalRecords.weight,
    })
    .from(personalRecords)
    .where(
      and(
        eq(personalRecords.workoutId, workout.id),
        eq(personalRecords.userId, userId)
      )
    )
    .orderBy(asc(personalRecords.exerciseSlug));

  return {
    ...workout,
    personal_records: rows.map((row) => ({
      exercise_slug: row.exerciseSlug,
      kind: row.kind,
      reps: row.reps,
      weight: readStored(row.weight),
    })),
  };
};

export interface WorkoutHistoryOptions {
  limit: number;
}

/**
 * The User's last `limit` finished Workouts, last finished first, each in full
 * like `getWorkout` (the reps and weights logged per set), in `tx` (from
 * `asUser`; RLS hides every other User's). One statement, so one snapshot.
 */
export const listWorkoutHistory = async (
  tx: Transaction,
  { limit }: WorkoutHistoryOptions
): Promise<WorkoutDetail[]> => {
  const latestFinished = tx
    .select({ id: workouts.id })
    .from(workouts)
    .where(isNotNull(workouts.finishedAt))
    .orderBy(desc(workouts.finishedAt), asc(workouts.id))
    .limit(limit);

  return await findWorkoutDetails(tx, inArray(workouts.id, latestFinished), [
    desc(workouts.finishedAt),
  ]);
};

/**
 * ROW EXCLUSIVE on the tables a workout edit writes, in `deleteUserData`'s
 * order, so an edit queues behind an account deletion before it holds any row
 * the deletion's cascade needs; taken later, the two deadlock.
 */
const lockWorkoutTables = (tx: Transaction) =>
  tx.execute(sql`
    lock table ${workouts}, ${workoutExercises}, ${workoutExerciseSets}
    in row exclusive mode
  `);

export interface LogSetInput {
  repsCompleted: number;
  setId: string;
  /** In the User's unit (kg or lbs), stored as given. */
  weightCompleted: number;
}

export type LogSetResult =
  | { set: WorkoutSet; status: "logged" }
  | { finishedAt: string; workoutId: string; status: "workout_finished" }
  | { status: "not_found" };

/**
 * Records reps, weight and `logged_at` (now) on one set of the User's open
 * Workout, in `tx` (from `asUser`), overwriting an earlier log. A set the User
 * can't see is `not_found`; a set of a finished Workout is left as it was.
 *
 * Lock the workout before writing, like structural edits do. A concurrent
 * finish either includes this log or commits first and rejects the edit.
 */
export const logSet = async (
  tx: Transaction,
  { repsCompleted, setId, weightCompleted }: LogSetInput
): Promise<LogSetResult> => {
  await lockWorkoutTables(tx);

  const [workout] = await tx
    .select({
      finishedAt: timestampText<string | null>(workouts.finishedAt),
      workoutId: workouts.id,
    })
    .from(workouts)
    .innerJoin(workoutExercises, eq(workouts.id, workoutExercises.workoutId))
    .innerJoin(
      workoutExerciseSets,
      eq(workoutExercises.id, workoutExerciseSets.workoutExerciseId)
    )
    .where(eq(workoutExerciseSets.id, setId))
    .for("no key update", { of: workouts });

  if (workout === undefined) {
    return { status: "not_found" };
  }

  if (workout.finishedAt !== null && workout.finishedAt !== "") {
    return {
      ...workout,
      finishedAt: workout.finishedAt,
      status: "workout_finished",
    };
  }

  const [set] = await tx
    .update(workoutExerciseSets)
    .set({
      loggedAt: sql`now()`,
      repsCompleted,
      weightCompleted: String(weightCompleted),
    })
    // Set rows carry no User id; RLS scopes the update to the User.
    .where(eq(workoutExerciseSets.id, setId))
    .returning(setColumns);

  if (set !== undefined) {
    return { set: toSet(set), status: "logged" };
  }

  return { status: "not_found" };
};

export interface SetWorkoutSetNoteInput {
  /** The note's new text, cleaned with `cleanNote`: blank clears it. */
  note: string;
  setId: string;
  /**
   * The note the caller last read (`null` for none; blank text counts as
   * none). Given, the write lands only while the note is still that, or is
   * already the new text. Left out, the last save wins.
   */
  expectedNote?: string | null;
}

/**
 * What setting a set's note answers:
 *
 * - `saved`: the set as it now is, also when its note was already the new
 *   text, so a repeat is harmless;
 * - `conflict`: the note differs from the expected one, so nothing was
 *   written; the note as it is now (`null` for none);
 * - `not_logged`: the set has no reps logged, so it can't carry a note;
 * - `not_found`: no set of the User's has that id;
 * - `invalid`: the text can't be a note (`cleanNote`'s refusal), so nothing
 *   reached the database.
 */
export type SetWorkoutSetNoteResult =
  | { set: WorkoutSet; status: "saved" }
  | { note: string | null; status: "conflict" }
  | { status: "not_logged" }
  | { status: "not_found" }
  | { reason: NoteRefusal; status: "invalid" };

/**
 * Sets or clears the User's note on one logged set (`reps_completed` set, a
 * bodyweight set included), in `tx` (from `asUser`), whether its Workout is
 * open or finished: unlike every other set write, a finished one is allowed.
 * Only the note changes.
 *
 * It takes the workout tables' ROW EXCLUSIVE locks in `deleteUserData`'s order,
 * then row-locks the set's Workout (`FOR NO KEY UPDATE`, as `logSet` does), so
 * it queues behind a finish, a removal or an account deletion instead of
 * deadlocking with one, and the expected note is compared under that lock, so
 * of two saves expecting the same note one wins.
 */
export const setWorkoutSetNote = async (
  tx: Transaction,
  userId: string,
  { expectedNote, note, setId }: SetWorkoutSetNoteInput
): Promise<SetWorkoutSetNoteResult> => {
  const cleaned = cleanNote(note);

  if (!cleaned.ok) {
    return { reason: cleaned.reason, status: "invalid" };
  }

  const text = cleaned.note;

  const expected =
    expectedNote === undefined ? undefined : expectedNoteText(expectedNote);

  await lockWorkoutTables(tx);

  const [locked] = await tx
    .select({ id: workouts.id })
    .from(workoutExerciseSets)
    .innerJoin(
      workoutExercises,
      eq(workoutExercises.id, workoutExerciseSets.workoutExerciseId)
    )
    .innerJoin(workouts, eq(workouts.id, workoutExercises.workoutId))
    .where(and(eq(workoutExerciseSets.id, setId), eq(workouts.userId, userId)))
    .for("no key update", { of: workouts });

  if (locked === undefined) {
    return { status: "not_found" };
  }

  // Read the set in a statement of its own, once the lock is held: under READ
  // COMMITTED a statement that waited on a lock rechecks only the row it
  // locked, so the note above could predate a save that just committed.
  const [current] = await tx
    .select(setColumns)
    .from(workoutExerciseSets)
    .where(eq(workoutExerciseSets.id, setId));

  if (current === undefined) {
    return { status: "not_found" };
  }

  if (current.repsCompleted === null) {
    return { status: "not_logged" };
  }

  if (current.note === text) {
    return { set: toSet(current), status: "saved" };
  }

  if (expected !== undefined && current.note !== expected) {
    return { note: current.note, status: "conflict" };
  }

  const [updated] = await tx
    .update(workoutExerciseSets)
    .set({ note: text })
    // Set rows carry no User id: the read above checked it, RLS scopes it too.
    .where(eq(workoutExerciseSets.id, setId))
    .returning(setColumns);

  // The Workout's row lock keeps the set from going meanwhile.
  return updated === undefined
    ? { status: "not_found" }
    : { set: toSet(updated), status: "saved" };
};

type OpenWorkout =
  | { status: "open" }
  | { finishedAt: string; status: "workout_finished" }
  | { status: "not_found" };

/**
 * Row-locks one of the User's Workouts (`FOR NO KEY UPDATE`), so concurrent
 * edits of it queue up and a concurrent finish either waits for the edit or is
 * seen here once it has committed.
 */
const lockWorkoutForEdit = async (
  tx: Transaction,
  userId: string,
  workoutId: string
): Promise<OpenWorkout> => {
  const [workout] = await tx
    .select({
      finishedAt: timestampText<string | null>(workouts.finishedAt),
    })
    .from(workouts)
    .where(and(eq(workouts.id, workoutId), eq(workouts.userId, userId)))
    .for("no key update");

  if (workout === undefined) {
    return { status: "not_found" };
  }

  return workout.finishedAt !== null && workout.finishedAt !== ""
    ? { finishedAt: workout.finishedAt, status: "workout_finished" }
    : { status: "open" };
};

export interface AddExerciseToWorkoutInput {
  /** Stored as given: the caller checks it against the Library (ADR 0010). */
  exerciseSlug: string;
  workoutId: string;
}

export type AddExerciseToWorkoutResult =
  | { exercise: WorkoutExercise; status: "added" }
  | { finishedAt: string; status: "workout_finished" }
  | { status: "not_found" };

/**
 * Appends an Exercise, with no sets, after the last one of the User's open
 * Workout, in `tx` (from `asUser`). A finished Workout is left as it was
 * (`workout_finished`); one the User can't see is `not_found`.
 *
 * The workout row is locked before the next `order` (the highest + 1, so a
 * remove's gap stays) is read, so concurrent adds never share one.
 */
export const addExerciseToWorkout = async (
  tx: Transaction,
  userId: string,
  { exerciseSlug, workoutId }: AddExerciseToWorkoutInput
): Promise<AddExerciseToWorkoutResult> => {
  await lockWorkoutTables(tx);
  const workout = await lockWorkoutForEdit(tx, userId, workoutId);

  if (workout.status !== "open") {
    return workout;
  }

  const [{ last }] = await tx
    .select({ last: max(workoutExercises.order) })
    .from(workoutExercises)
    .where(eq(workoutExercises.workoutId, workoutId));

  const [added] = await tx
    .insert(workoutExercises)
    .values({
      exerciseSlug,
      order: (last ?? 0) + 1,
      workoutId,
    })
    .returning({
      exercise_slug: workoutExercises.exerciseSlug,
      id: workoutExercises.id,
      order: workoutExercises.order,
    });

  return { exercise: { ...added, sets: [] }, status: "added" };
};

type WorkoutExerciseForEdit =
  | { workoutId: string; status: "open" }
  | { finishedAt: string; workoutId: string; status: "workout_finished" }
  | { status: "not_found" };

/**
 * Finds the Workout of one of the User's Workout Exercises and row-locks it
 * (`lockWorkoutForEdit`), after the workout tables' locks.
 */
const lockWorkoutOfExercise = async (
  tx: Transaction,
  userId: string,
  workoutExerciseId: string
): Promise<WorkoutExerciseForEdit> => {
  await lockWorkoutTables(tx);

  const [found] = await tx
    .select({ workoutId: workoutExercises.workoutId })
    .from(workoutExercises)
    .innerJoin(workouts, eq(workouts.id, workoutExercises.workoutId))
    .where(
      and(
        eq(workoutExercises.id, workoutExerciseId),
        eq(workouts.userId, userId)
      )
    );

  if (found === undefined) {
    return { status: "not_found" };
  }

  const workout = await lockWorkoutForEdit(tx, userId, found.workoutId);

  return workout.status === "not_found"
    ? workout
    : { ...workout, workoutId: found.workoutId };
};

export type RemoveExerciseFromWorkoutResult =
  | { status: "removed" }
  | { finishedAt: string; workoutId: string; status: "workout_finished" }
  | { status: "not_found" };

/**
 * Deletes one Exercise, and by cascade its sets, from the User's open Workout,
 * in `tx` (from `asUser`). The remaining Exercises keep their `order`: the Plan
 * Update matches by `order`, so the gap records which Exercise was removed. A
 * finished Workout is left as it was (`workout_finished`); an Exercise the User
 * can't see, or already removed, is `not_found`.
 */
export const removeExerciseFromWorkout = async (
  tx: Transaction,
  userId: string,
  workoutExerciseId: string
): Promise<RemoveExerciseFromWorkoutResult> => {
  const workout = await lockWorkoutOfExercise(tx, userId, workoutExerciseId);

  if (workout.status !== "open") {
    return workout;
  }

  const removed = await tx
    .delete(workoutExercises)
    .where(
      and(
        eq(workoutExercises.id, workoutExerciseId),
        eq(workoutExercises.workoutId, workout.workoutId)
      )
    )
    .returning({ id: workoutExercises.id });

  return removed.length > 0 ? { status: "removed" } : { status: "not_found" };
};

export interface ReplaceExerciseInWorkoutInput {
  /** Stored as given: the caller checks it against the Library (ADR 0010). */
  exerciseSlug: string;
  workoutExerciseId: string;
}

export type ReplaceExerciseInWorkoutResult =
  | { exercise: WorkoutExercise; status: "replaced" }
  | { finishedAt: string; workoutId: string; status: "workout_finished" }
  | { status: "not_found" };

/**
 * Replaces the Exercise of a Workout Exercise in the User's open Workout, in
 * `tx` (from `asUser`): the row keeps its id, its `order` and its sets with
 * their logged values, and every set's targets (`reps_recommended`,
 * `weight_recommended`) become 0, as the app did, never `null`, which a set
 * added during the Workout has. The Plan Update reads none of them: a replaced
 * Exercise takes its targets from the logged sets. A finished Workout is left
 * as it was (`workout_finished`); an Exercise the User can't see is
 * `not_found`.
 */
export const replaceExerciseInWorkout = async (
  tx: Transaction,
  userId: string,
  { exerciseSlug, workoutExerciseId }: ReplaceExerciseInWorkoutInput
): Promise<ReplaceExerciseInWorkoutResult> => {
  const workout = await lockWorkoutOfExercise(tx, userId, workoutExerciseId);

  if (workout.status !== "open") {
    return workout;
  }

  const [replaced] = await tx
    .update(workoutExercises)
    .set({ exerciseSlug })
    .where(
      and(
        eq(workoutExercises.id, workoutExerciseId),
        eq(workoutExercises.workoutId, workout.workoutId)
      )
    )
    .returning({
      exercise_slug: workoutExercises.exerciseSlug,
      id: workoutExercises.id,
      order: workoutExercises.order,
    });

  if (replaced === undefined) {
    return { status: "not_found" };
  }

  const sets = await tx
    .update(workoutExerciseSets)
    .set({ repsRecommended: 0, weightRecommended: "0" })
    .where(eq(workoutExerciseSets.workoutExerciseId, workoutExerciseId))
    .returning(setColumns);

  return {
    exercise: {
      ...replaced,
      sets: sets
        .map(toSet)
        .toSorted((a, b) => a.order - b.order || a.id.localeCompare(b.id)),
    },
    status: "replaced",
  };
};

export interface AddSetToWorkoutExerciseInput {
  repsCompleted: number;
  workoutExerciseId: string;
  /** In the User's unit (kg or lbs), stored as given. */
  weightCompleted: number;
}

export type AddSetToWorkoutExerciseResult =
  | { set: WorkoutSet; status: "added" }
  | { finishedAt: string; workoutId: string; status: "workout_finished" }
  | { status: "not_found" };

/**
 * Appends a set, logged now (`logged_at` is the server's) and without targets,
 * after the last one of a Workout Exercise in the User's open Workout, in `tx`
 * (from `asUser`). A finished Workout is left as it was
 * (`workout_finished`); an Exercise the User can't see is `not_found`.
 *
 * The Workout Exercise row is locked, after its workout's, before the next
 * `order` (the highest + 1) is read, so concurrent adds never share one.
 */
export const addSetToWorkoutExercise = async (
  tx: Transaction,
  userId: string,
  {
    repsCompleted,
    workoutExerciseId,
    weightCompleted,
  }: AddSetToWorkoutExerciseInput
): Promise<AddSetToWorkoutExerciseResult> => {
  const workout = await lockWorkoutOfExercise(tx, userId, workoutExerciseId);

  if (workout.status !== "open") {
    return workout;
  }

  const [exercise] = await tx
    .select({ id: workoutExercises.id })
    .from(workoutExercises)
    .where(
      and(
        eq(workoutExercises.id, workoutExerciseId),
        eq(workoutExercises.workoutId, workout.workoutId)
      )
    )
    .for("no key update");

  if (exercise === undefined) {
    return { status: "not_found" };
  }

  const [{ last }] = await tx
    .select({ last: max(workoutExerciseSets.order) })
    .from(workoutExerciseSets)
    .where(eq(workoutExerciseSets.workoutExerciseId, workoutExerciseId));

  const [added] = await tx
    .insert(workoutExerciseSets)
    .values({
      loggedAt: sql`now()`,
      order: (last ?? 0) + 1,
      repsCompleted,
      weightCompleted: String(weightCompleted),
      workoutExerciseId,
    })
    .returning(setColumns);

  return { set: toSet(added), status: "added" };
};

export type RemoveSetFromWorkoutResult =
  | { status: "removed" }
  | { finishedAt: string; workoutId: string; status: "workout_finished" }
  | { status: "not_found" };

/**
 * Deletes one set, planned, logged or added, from the User's open Workout, in
 * `tx` (from `asUser`). The remaining sets keep their `order` (ADR 0023: the
 * app numbers them by position), and an Exercise whose last set goes stays with
 * none, which the Plan Update offers as removing it. A finished Workout is left
 * as it was (`workout_finished`); a set the User can't see, or already removed,
 * is `not_found`.
 */
export const removeSetFromWorkout = async (
  tx: Transaction,
  userId: string,
  setId: string
): Promise<RemoveSetFromWorkoutResult> => {
  // A plain read, so the locks still come first; `lockWorkoutOfExercise`
  // filters on the User
  const [found] = await tx
    .select({
      workoutExerciseId: workoutExerciseSets.workoutExerciseId,
    })
    .from(workoutExerciseSets)
    .where(eq(workoutExerciseSets.id, setId));

  if (found === undefined) {
    return { status: "not_found" };
  }

  const workout = await lockWorkoutOfExercise(
    tx,
    userId,
    found.workoutExerciseId
  );

  if (workout.status !== "open") {
    return workout;
  }

  const removed = await tx
    .delete(workoutExerciseSets)
    .where(
      and(
        eq(workoutExerciseSets.id, setId),
        eq(workoutExerciseSets.workoutExerciseId, found.workoutExerciseId)
      )
    )
    .returning({ id: workoutExerciseSets.id });

  return removed.length > 0 ? { status: "removed" } : { status: "not_found" };
};

/**
 * Deletes one of the User's Workouts and, by cascade, its exercises and sets,
 * in `tx` (from `asUser`). False when there was none to delete.
 */
export const deleteWorkout = async (
  tx: Transaction,
  workoutId: string
): Promise<boolean> => {
  const deleted = await tx
    .delete(workouts)
    .where(eq(workouts.id, workoutId))
    .returning({ id: workouts.id });

  return deleted.length > 0;
};

export type StartWorkoutResult =
  | { resumed: boolean; workout: WorkoutDetail; status: "started" }
  | {
      /** The User's open Workout, on another Routine. */
      workoutId: string;
      status: "workout_in_progress";
      /** Its Routine's name, `null` when that Routine is gone. */
      routineName: string | null;
    }
  | { status: "not_found" };

/**
 * A lost race for the User's one open workout is retried this often: the
 * winner's workout is resumed (same Routine) or refused (another Routine), or,
 * if it was finished or deleted meanwhile, a fresh one is inserted. The start
 * can't loop until it wins, so after the last attempt it is `not_found`.
 */
const START_ATTEMPTS = 3;

/** The User's one open Workout (RLS only shows their own), if any. */
const findOpenWorkout = async (tx: Transaction) => {
  const [open] = await tx
    .select({
      id: workouts.id,
      routineId: workouts.routineId,
      routineName: routines.name,
    })
    .from(workouts)
    .leftJoin(routines, eq(routines.id, workouts.routineId))
    .where(
      and(
        eq(workouts.userId, sql`public.current_user_id()`),
        isNull(workouts.finishedAt)
      )
    );

  return open ?? null;
};

/** A Postgres uuid[] literal; uuids need no quoting. */
const uuidArray = (ids: string[]) => `{${ids.join(",")}}`;

/**
 * Copies the Routine's exercises (their Exercise slugs) and their sets into the
 * workout.
 */
const copyRoutineTemplate = async (
  tx: Transaction,
  routineId: string,
  workoutId: string
) => {
  const templateExercises = await tx
    .select({
      exerciseSlug: routineExercises.exerciseSlug,
      id: routineExercises.id,
      order: routineExercises.order,
    })
    .from(routineExercises)
    .where(eq(routineExercises.routineId, routineId))
    .orderBy(asc(routineExercises.order), asc(routineExercises.id));

  if (templateExercises.length === 0) {
    return;
  }

  // Ids chosen up front, so the sets can be copied in one statement
  const copies = templateExercises.map((template) => ({
    id: randomUUID(),
    template,
  }));

  await tx.insert(workoutExercises).values(
    copies.map(({ id, template }) => ({
      exerciseSlug: template.exerciseSlug,
      id,
      order: template.order,
      workoutId,
    }))
  );
  await tx.execute(sql`
    insert into ${workoutExerciseSets}
      (workout_exercise_id, "order", reps_recommended, weight_recommended, rest_recommended)
    select copy.id, ${routineExerciseSets.order}, ${routineExerciseSets.repsRecommended}, ${routineExerciseSets.weightRecommended}, ${routineExerciseSets.restRecommended}
    from ${routineExerciseSets}
    join unnest(
      ${uuidArray(copies.map(({ template }) => template.id))}::uuid[],
      ${uuidArray(copies.map(({ id }) => id))}::uuid[]
    ) as copy (template_id, id)
      on copy.template_id = ${routineExerciseSets.routineExerciseId}
  `);
};

/**
 * The workout this transaction just inserted; no one else can delete it yet.
 */
const readWrittenWorkout = async (tx: Transaction, workoutId: string) => {
  const workout = await getWorkout(tx, workoutId);

  if (!workout) {
    throw new Error(`Workout ${workoutId} vanished after its write.`);
  }

  return workout;
};

/**
 * Resumes the User's open workout when it's the Routine's, refuses when it's
 * another Routine's, or inserts one and copies the Routine into it.
 */
const insertOrResume = async (
  tx: Transaction,
  routineId: string,
  planId: string,
  attemptsLeft: number
): Promise<StartWorkoutResult> => {
  if (attemptsLeft === 0) {
    return { status: "not_found" };
  }

  const open = await findOpenWorkout(tx);

  if (open !== null && open.routineId !== routineId) {
    return {
      routineName: open.routineName,
      workoutId: open.id,
      status: "workout_in_progress",
    };
  }

  if (open !== null) {
    const workout = await getWorkout(tx, open.id);

    if (workout) {
      return { resumed: true, workout, status: "started" };
    }

    // Deleted between the two reads (READ COMMITTED): start a fresh one
    return await insertOrResume(tx, routineId, planId, attemptsLeft - 1);
  }

  const [created] = await tx
    .insert(workouts)
    .values({
      planId,
      startedAt: sql`now()`,
      routineId,
      userId: sql`public.current_user_id()`,
    })
    .onConflictDoNothing({
      target: workouts.userId,
      where: isNull(workouts.finishedAt),
    })
    .returning({ id: workouts.id });

  if (created === undefined) {
    // Lost a race with a concurrent start: the next attempt resumes or refuses
    // on its workout (copied by that start, which has committed by now)
    return await insertOrResume(tx, routineId, planId, attemptsLeft - 1);
  }

  await copyRoutineTemplate(tx, routineId, created.id);

  return {
    resumed: false,
    workout: await readWrittenWorkout(tx, created.id),
    status: "started",
  };
};

/**
 * Starts a Workout from one of the User's Routines, in `tx` (from `asUser`),
 * copying its exercises and sets, and returns it. A User has at most one open
 * Workout (ADR 0013): if it's this Routine's, that one is returned (`resumed`)
 * and nothing is copied; if it's another Routine's (or one whose Routine is
 * gone), the start is refused with nothing written (`workout_in_progress`,
 * naming it). The one-open-workout-per-User index makes concurrent starts agree
 * on one workout. A Routine the User can't see, or of a soft-deleted Plan, is
 * `not_found`.
 */
export const startWorkout = async (
  tx: Transaction,
  routineId: string
): Promise<StartWorkoutResult> => {
  const [routine] = await tx
    .select({ planId: routines.planId })
    .from(routines)
    .innerJoin(plans, eq(plans.id, routines.planId))
    .where(and(eq(routines.id, routineId), isNull(plans.deletedAt)));

  if (routine === undefined) {
    return { status: "not_found" };
  }

  return await insertOrResume(tx, routineId, routine.planId, START_ATTEMPTS);
};

export type FinishWorkoutResult =
  | {
      alreadyFinished: boolean;
      rotated: boolean;
      workout: WorkoutDetail;
      status: "finished";
    }
  | { status: "not_found" };

/**
 * Moves the User's finished Routine to the end of its Plan and renumbers the
 * Plan's Routines from 1, keeping the others' relative order. False when the
 * Routine is gone.
 */
const rotateRoutine = async (
  tx: Transaction,
  userId: string,
  routineId: string
) => {
  const [routine] = await tx
    .select({ planId: routines.planId })
    .from(routines)
    .innerJoin(plans, eq(plans.id, routines.planId))
    .where(and(eq(routines.id, routineId), eq(plans.userId, userId)));

  if (routine === undefined) {
    return false;
  }

  // Lock the Plan's Routines so concurrent finishes of the same Plan
  // renumber one after another
  await tx
    .select({ id: routines.id })
    .from(routines)
    .where(eq(routines.planId, routine.planId))
    .orderBy(asc(routines.id))
    .for("update");

  await tx.execute(sql`
    with ranked as (
      select ${routines.id} as id, row_number() over (
        order by (${routines.id} = ${routineId}), ${routines.order}, ${routines.createdAt}, ${routines.id}
      ) as new_order
      from ${routines}
      where ${routines.planId} = ${routine.planId}
    )
    update ${routines} w
    set "order" = ranked.new_order
    from ranked
    where w.id = ranked.id
      and w."order" <> ranked.new_order
  `);

  return true;
};

interface ClaimedWorkout {
  routineId: string | null;
}

/**
 * Sets `finished_at` on the User's Workout, under the locks `finishWorkoutWith`
 * holds, if it may be finished; `undefined` when it isn't.
 */
type ClaimWorkout = (
  tx: Transaction,
  userId: string,
  workoutId: string
) => Promise<ClaimedWorkout | undefined>;

const openWorkoutOf = (userId: string, workoutId: string) =>
  and(
    eq(workouts.id, workoutId),
    eq(workouts.userId, userId),
    isNull(workouts.finishedAt)
  );

/** A finish as of now: only an open workout is finished, and only once. */
const claimNow: ClaimWorkout = async (tx, userId, workoutId) => {
  const [claimed] = await tx
    .update(workouts)
    .set({ finishedAt: sql`now()`, updatedAt: sql`now()` })
    .where(openWorkoutOf(userId, workoutId))
    .returning({ routineId: workouts.routineId });

  return claimed;
};

/**
 * With no set logged for this long, an open Workout is forgotten (ADR 0024).
 */
const FORGOTTEN_AFTER_HOURS = 3;

/** `now()` minus the time after which an open Workout is forgotten. */
const forgottenCutoff = sql`now() - make_interval(hours => ${FORGOTTEN_AFTER_HOURS}::int)`;

/** When the Workout's last set was logged; NULL when none is. */
const lastLoggedAt = (workoutId: string | AnyPgColumn) => sql`(
  select max(${workoutExerciseSets.loggedAt})
  from ${workoutExerciseSets}
  join ${workoutExercises}
    on ${workoutExercises.id} = ${workoutExerciseSets.workoutExerciseId}
  where ${workoutExercises.workoutId} = ${workoutId}
)`;

/** A finish as of the last logged set: only a workout that is forgotten now. */
const claimForgotten: ClaimWorkout = async (tx, userId, workoutId) => {
  // The lock logSet takes, in a statement of its own: the UPDATE below then
  // has a snapshot from after any log it waited for. The UPDATE alone would
  // wait on the same lock but keep its earlier snapshot of the sets.
  await tx
    .select({ id: workouts.id })
    .from(workouts)
    .where(openWorkoutOf(userId, workoutId))
    .for("no key update");

  const lastLog = lastLoggedAt(workoutId);

  const [claimed] = await tx
    .update(workouts)
    .set({ finishedAt: lastLog, updatedAt: sql`now()` })
    .where(
      and(
        openWorkoutOf(userId, workoutId),
        // NULL, so never true, without a logged set
        sql`${lastLog} <= ${forgottenCutoff}`
      )
    )
    .returning({ routineId: workouts.routineId });

  return claimed;
};

/**
 * The one finish, in `tx`: takes its locks, claims the Workout through `claim`,
 * and, only if that claimed it, awards its Personal records, rotates its
 * Routine and records the Weekly goal. `null` when there is no such Workout.
 * Every write is scoped to the User id of the Workout's own row, so it is safe
 * without RLS too (`withService`).
 */
const finishWorkoutWith = async (
  tx: Transaction,
  workoutId: string,
  claim: ClaimWorkout
): Promise<{ claimed: boolean; rotated: boolean } | null> => {
  // Take the workouts write lock before any row lock: it conflicts
  // with deleteUserData's table locks, so a finish racing it waits up front
  // instead of holding a Plan row lock it needs while waiting for a table
  // lock it holds
  await tx.execute(sql`lock table ${workouts} in row exclusive mode`);

  // Lock the Plan before the workout, the order update_plan takes its locks in
  // (Plan, then Routines, then workouts via ON DELETE SET NULL), so a finish
  // racing a Plan edit waits instead of deadlocking
  const [owned] = await tx
    .select({ planId: workouts.planId, userId: workouts.userId })
    .from(workouts)
    .where(eq(workouts.id, workoutId));

  if (owned === undefined) {
    return null;
  }

  const { planId, userId } = owned;

  // Share-lock the Profile before the Plan (the Plan Update's order): the
  // Personal records below copy weights, so no measurement-system conversion
  // may commit between reading them and writing the records
  await lockProfileUnits(tx, userId);
  await lockPersonalRecordHistory(tx, userId);

  if (planId !== null && planId !== "") {
    await tx
      .select({ id: plans.id })
      .from(plans)
      .where(and(eq(plans.id, planId), eq(plans.userId, userId)))
      .for("no key update");
  }

  const claimed = await claim(tx, userId, workoutId);

  // Only the finish that claimed the workout awards its records, so a repeated
  // or concurrent finish never awards twice
  if (claimed === undefined) {
    return { claimed: false, rotated: false };
  }

  await awardPersonalRecords(tx, userId, workoutId);

  const rotated =
    claimed.routineId !== null && claimed.routineId !== ""
      ? await rotateRoutine(tx, userId, claimed.routineId)
      : false;

  // Starts tracking the Weekly goal for a User whose Plan no service
  // write has recorded yet; a no-op otherwise
  await recordWeeklyGoal(tx, userId);

  return { claimed: true, rotated };
};

/**
 * Finishes one of the User's Workouts, in `tx` (from `asUser`), and moves its
 * Routine to the end of its Plan (`rotated`). A workout whose Routine was
 * removed (e.g. `updatePlan` replaced the Routines) is only finished. The
 * finish that claims the workout awards the Personal records it earned
 * (`awardPersonalRecords`), retained from then on. Finishing an already
 * finished workout changes nothing (`alreadyFinished`); one the User can't see
 * is `not_found`.
 */
export const finishWorkout = async (
  tx: Transaction,
  workoutId: string
): Promise<FinishWorkoutResult> => {
  const finish = await finishWorkoutWith(tx, workoutId, claimNow);

  if (finish === null) {
    return { status: "not_found" };
  }

  // An already finished workout isn't locked, so it may have been deleted since
  // the claim (READ COMMITTED)
  const workout = await getWorkout(tx, workoutId);

  if (!workout) {
    return { status: "not_found" };
  }

  return {
    alreadyFinished: !finish.claimed,
    rotated: finish.rotated,
    workout,
    status: "finished",
  };
};

export type FinishForgottenWorkoutResult =
  | { rotated: boolean; status: "finished" }
  | { status: "left_alone" };

/**
 * Finishes a Forgotten Workout with a logged set (ADR 0024), in `tx` from
 * `withService`: the same finish as `finishWorkout`, as finished when its last
 * set was logged. One that isn't forgotten, is already finished, has no logged
 * set or doesn't exist is `left_alone`, with nothing written.
 *
 * Forgotten is checked under the row lock `logSet` takes, so a set logged after
 * the caller picked the Workout wins and it stays open.
 */
export const finishForgottenWorkout = async (
  tx: Transaction,
  workoutId: string
): Promise<FinishForgottenWorkoutResult> => {
  const finish = await finishWorkoutWith(tx, workoutId, claimForgotten);

  return finish?.claimed
    ? { rotated: finish.rotated, status: "finished" }
    : { status: "left_alone" };
};

export interface ListForgottenWorkoutsInput {
  /** Only these Users' Workouts; everyone's when left out. */
  userIds?: readonly string[];
}

/**
 * The ids of every Forgotten Workout (ADR 0024), the earliest started first,
 * with or without a logged set, in `tx` from `withService`. Only open Workouts
 * are read, through `workouts_one_open_per_user_idx`. Nothing is locked:
 * `closeForgottenWorkout` checks again.
 */
export const listForgottenWorkouts = async (
  tx: Transaction,
  { userIds }: ListForgottenWorkoutsInput = {}
): Promise<string[]> => {
  const rows = await tx
    .select({ id: workouts.id })
    .from(workouts)
    .where(
      and(
        isNull(workouts.finishedAt),
        userIds && inArray(workouts.userId, [...userIds]),
        sql`coalesce(${lastLoggedAt(workouts.id)}, ${workouts.startedAt}) <= ${forgottenCutoff}`
      )
    )
    .orderBy(asc(workouts.startedAt), asc(workouts.id));

  return rows.map(({ id }) => id);
};

/**
 * Deletes a Forgotten Workout with no logged set, with its Exercises and sets,
 * and nothing else. False, with nothing written, when it isn't one (any more).
 */
const discardForgottenWorkout = async (
  tx: Transaction,
  workoutId: string
): Promise<boolean> => {
  // Before any row lock, so it queues behind an account deletion; the
  // cascade's own table locks come after these in deleteUserData's order
  await lockWorkoutTables(tx);

  const [owned] = await tx
    .select({ userId: workouts.userId })
    .from(workouts)
    .where(eq(workouts.id, workoutId));

  if (owned === undefined) {
    return false;
  }

  // Before the workout, as in finishWorkoutWith: a measurement-system
  // conversion updates the sets the cascade deletes, without locking their
  // workout, so the two could deadlock over them
  await lockProfileUnits(tx, owned.userId);

  // In a statement of its own, as in claimForgotten: the DELETE then sees
  // every log it waited for. FOR UPDATE, the lock a DELETE needs.
  await tx
    .select({ id: workouts.id })
    .from(workouts)
    .where(openWorkoutOf(owned.userId, workoutId))
    .for("update");

  const discarded = await tx
    .delete(workouts)
    .where(
      and(
        openWorkoutOf(owned.userId, workoutId),
        sql`${lastLoggedAt(workoutId)} is null`,
        sql`${workouts.startedAt} <= ${forgottenCutoff}`
      )
    )
    .returning({ id: workouts.id });

  return discarded.length > 0;
};

export interface CloseForgottenWorkoutResult {
  status: "discarded" | "finished" | "left_alone";
}

/**
 * Closes a Forgotten Workout (ADR 0024), in `tx` from `withService`: finished
 * at its last logged set (`finishForgottenWorkout`), or discarded when no set
 * is logged. One that isn't forgotten, is already finished or doesn't exist is
 * `left_alone`, with nothing written.
 *
 * Whether a set is logged is read without a lock, only to choose between the
 * two: each checks for itself under a row lock that blocks `logSet`, so one
 * that changed meanwhile is left alone for the next run.
 */
export const closeForgottenWorkout = async (
  tx: Transaction,
  workoutId: string
): Promise<CloseForgottenWorkoutResult> => {
  const [logged] = await tx
    .select({ id: workoutExerciseSets.id })
    .from(workoutExerciseSets)
    .innerJoin(
      workoutExercises,
      eq(workoutExercises.id, workoutExerciseSets.workoutExerciseId)
    )
    .where(
      and(
        eq(workoutExercises.workoutId, workoutId),
        isNotNull(workoutExerciseSets.loggedAt)
      )
    )
    .limit(1);

  if (logged !== undefined) {
    const { status } = await finishForgottenWorkout(tx, workoutId);

    return { status };
  }

  return {
    status: (await discardForgottenWorkout(tx, workoutId))
      ? "discarded"
      : "left_alone",
  };
};
