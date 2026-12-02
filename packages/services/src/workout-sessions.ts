import { randomUUID } from "node:crypto";

import { cleanNote } from "@fitme/core/notes";
import type { NoteRefusal } from "@fitme/core/notes";
import {
  personalRecords,
  plans,
  routineExerciseSets,
  routineExercises,
  workoutSessionExerciseSets,
  workoutSessionExercises,
  workoutSessions,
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
  personalRecordsOfSession,
} from "./personal-records";
import type { WorkoutSessionPersonalRecord } from "./personal-records";
import { lockProfileUnits } from "./profile";
import { keepRoutine, withTwin } from "./routine-names";
import { recordWeeklyGoal } from "./weekly-goals";

/**
 * A timestamp as PostgREST rendered it (`2026-10-01T10:00:00.123456+00:00`),
 * so outputs don't change shape: `pg` would return `2026-10-01 10:00:00+00`.
 */
const timestampText = <T extends string | null = string>(column: AnyPgColumn) =>
  sql<T>`to_json(${column}) #>> '{}'`;

/** numeric columns arrive as strings; PostgREST returned numbers. */
const toNumber = (value: string | null) =>
  value === null ? null : Number(value);

export type WorkoutSessionStatus = "finished" | "in_progress";

const statusOf = (finishedAt: string | null): WorkoutSessionStatus =>
  finishedAt !== null && finishedAt !== "" ? "finished" : "in_progress";

/** The Routine a Workout Session was started from (ADR 0029). */
export interface RoutineRef {
  id: string;
  name: string;
}

/** A Plan reference whose name may be unset. */
interface PlanRef {
  id: string;
  name: string | null;
}

/** One set of a Workout Session; weights are in the User's unit. */
export interface WorkoutSessionSet {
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

export interface WorkoutSessionExercise {
  /**
   * The Exercise, by its Exercise slug: details come from the Exercise
   * Library API.
   */
  exercise_slug: string;
  id: string;
  order: number;
  sets: WorkoutSessionSet[];
}

/** A Workout Session with its exercises and sets, each in order. */
export interface WorkoutSessionDetail {
  exercises: WorkoutSessionExercise[];
  finished_at: string | null;
  id: string;
  plan: PlanRef | null;
  /**
   * Its Routine, `null` once that Routine is gone. Always answered, as a twin no spread or JSON sees (`routine-names.ts`); typed
   * optional only so a caller's own fixtures keep compiling until it switches
   * from `workout` (ADR 0029).
   */
  routine?: RoutineRef | null;
  started_at: string;
  status: WorkoutSessionStatus;
  /** Deprecated: the same as `routine` (ADR 0029). */
  workout: RoutineRef | null;
}

export interface WorkoutSessionSummary {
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
  personal_records: WorkoutSessionPersonalRecord[];
  plan: PlanRef | null;
  /**
   * Its Routine, `null` once that Routine is gone. Always answered, as a twin no spread or JSON sees (`routine-names.ts`); typed
   * optional only so a caller's own fixtures keep compiling until it switches
   * from `workout` (ADR 0029).
   */
  routine?: RoutineRef | null;
  set_count: number;
  started_at: string;
  status: WorkoutSessionStatus;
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
  /** Deprecated: the same as `routine` (ADR 0029). */
  workout: RoutineRef | null;
}

export interface TrainedExercise {
  exercise_slug: string;
  /** Its sets with positive reps in the Workout Session. */
  set_count: number;
}

export type WorkoutSessionStatusFilter = "all" | WorkoutSessionStatus;

export interface ListWorkoutSessionsOptions {
  limit: number;
  offset: number;
  status: WorkoutSessionStatusFilter;
}

export interface WorkoutSessionPage {
  sessions: WorkoutSessionSummary[];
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
 * match. The Routine goes under `workout`, its name until the contract of ADR
 * 0029; `withRoutine` adds its `routine` twin.
 */
const refsOf = ({ planId, planName, routineId, routineName }: JoinedRefs) => ({
  plan: planId === null ? null : { id: planId, name: planName },
  workout:
    routineId === null || routineName === null
      ? null
      : { id: routineId, name: routineName },
});

/** A Workout Session answer with the `routine` twin of its `workout`. */
const withRoutine = <T extends { workout: RoutineRef | null }>(session: T) =>
  withTwin(session, "routine", session.workout);

const sessionColumns = {
  finishedAt: timestampText<string | null>(workoutSessions.finishedAt),
  id: workoutSessions.id,
  planId: plans.id,
  planName: plans.name,
  routineId: routines.id,
  routineName: routines.name,
  startedAt: timestampText(workoutSessions.startedAt),
};

const setColumns = {
  id: workoutSessionExerciseSets.id,
  loggedAt: timestampText<string | null>(workoutSessionExerciseSets.loggedAt),
  note: workoutSessionExerciseSets.note,
  order: workoutSessionExerciseSets.order,
  repsCompleted: workoutSessionExerciseSets.repsCompleted,
  repsRecommended: workoutSessionExerciseSets.repsRecommended,
  restRecommended: workoutSessionExerciseSets.restRecommended,
  weightCompleted: workoutSessionExerciseSets.weightCompleted,
  weightRecommended: workoutSessionExerciseSets.weightRecommended,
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

const toSet = (row: SetRow): WorkoutSessionSet => ({
  id: row.id,
  logged_at: row.loggedAt,
  note: row.note,
  order: row.order,
  reps_completed: row.repsCompleted,
  reps_recommended: row.repsRecommended,
  rest_recommended: row.restRecommended,
  weight_completed: toNumber(row.weightCompleted),
  weight_recommended: toNumber(row.weightRecommended),
});

const statusCondition = (status: WorkoutSessionStatusFilter) => {
  if (status === "in_progress") {
    return isNull(workoutSessions.finishedAt);
  }

  return status === "finished"
    ? isNotNull(workoutSessions.finishedAt)
    : undefined;
};

/**
 * A Workout Session's trained Exercises (`WorkoutSessionSummary`'s
 * `trained_exercises`), correlated to the outer `workout_sessions` row so the
 * page's own statement works it out. Ties by slug in byte order ("C"), so the
 * order never depends on the database's locale.
 */
const trainedExercisesOfSession = sql<TrainedExercise[]>`(
  select coalesce(
    json_agg(
      json_build_object('exercise_slug', trained.slug, 'set_count', trained.set_count)
      order by trained.set_count desc, trained.slug collate "C"
    ),
    '[]'::json
  )
  from (
    select ${workoutSessionExercises.exerciseSlug} as slug, count(*)::int as set_count
    from ${workoutSessionExercises}
    join ${workoutSessionExerciseSets}
      on ${workoutSessionExerciseSets.workoutSessionExerciseId} = ${workoutSessionExercises.id}
    where ${workoutSessionExercises.workoutSessionId} = ${workoutSessions.id}
      and ${workoutSessionExerciseSets.repsCompleted} > 0
    group by ${workoutSessionExercises.exerciseSlug}
  ) as trained
)`;

const countOf = (subquery: SQL) =>
  sql<number>`(${subquery})::int`.mapWith(Number);

const countSessions = async (tx: Transaction, where: SQL | undefined) => {
  const [{ total }] = await tx
    .select({ total: count() })
    .from(workoutSessions)
    .where(where);

  return total;
};

/**
 * The User's Workout Sessions, newest first, with their Routine and Plan and
 * how many sets were logged, in `tx` (from `asUser`; RLS hides every other
 * User's). An offset past the end is an empty page.
 */
export const listWorkoutSessions = async (
  tx: Transaction,
  { limit, offset, status }: ListWorkoutSessionsOptions
): Promise<WorkoutSessionPage> => {
  const where = statusCondition(status);
  const sessionExerciseIds = sql`select ${workoutSessionExercises.id} from ${workoutSessionExercises} where ${workoutSessionExercises.workoutSessionId} = ${workoutSessions.id}`;

  const rows = await tx
    .select({
      ...sessionColumns,
      // An unlogged set has no reps, so it adds to neither.
      completedRepCount: countOf(
        sql`select coalesce(sum(${workoutSessionExerciseSets.repsCompleted}), 0) from ${workoutSessionExerciseSets} where ${workoutSessionExerciseSets.workoutSessionExerciseId} in (${sessionExerciseIds})`
      ),
      exerciseCount: countOf(
        sql`select count(*) from ${workoutSessionExercises} where ${workoutSessionExercises.workoutSessionId} = ${workoutSessions.id}`
      ),
      loggedSetCount: countOf(
        sql`select count(*) from ${workoutSessionExerciseSets} where ${workoutSessionExerciseSets.workoutSessionExerciseId} in (${sessionExerciseIds}) and ${workoutSessionExerciseSets.loggedAt} is not null`
      ),
      personalRecords: personalRecordsOfSession,
      setCount: countOf(
        sql`select count(*) from ${workoutSessionExerciseSets} where ${workoutSessionExerciseSets.workoutSessionExerciseId} in (${sessionExerciseIds})`
      ),
      trainedExercises: trainedExercisesOfSession,
      // counted in the page's own statement, so it matches the rows
      total: sql<number>`(count(*) over ())::int`.mapWith(Number),
      volume:
        sql<number>`(select coalesce(sum(coalesce(${workoutSessionExerciseSets.weightCompleted}, 0) * ${workoutSessionExerciseSets.repsCompleted}), 0) from ${workoutSessionExerciseSets} where ${workoutSessionExerciseSets.workoutSessionExerciseId} in (${sessionExerciseIds}))::float8`.mapWith(
          Number
        ),
    })
    .from(workoutSessions)
    .leftJoin(routines, eq(routines.id, workoutSessions.routineId))
    .leftJoin(plans, eq(plans.id, workoutSessions.planId))
    .where(where)
    .orderBy(desc(workoutSessions.startedAt), asc(workoutSessions.id))
    .limit(limit)
    .offset(offset);

  const [first] = rows;

  // An empty page has no row to carry the total: count on its own (no rows
  // to disagree with).
  const total =
    first === undefined ? await countSessions(tx, where) : first.total;

  return {
    sessions: rows.map((row) =>
      withRoutine({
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
      })
    ),
    total,
  };
};

/**
 * The Workout Sessions matching `where`, in `orderBy` order, each with its
 * Routine and Plan, and its exercises and their sets in order. One statement,
 * so a concurrent delete can't leave a half-read session (READ COMMITTED gives
 * each statement its own snapshot).
 */
const findSessionDetails = async (
  tx: Transaction,
  where: SQL,
  orderBy: SQL[] = []
): Promise<WorkoutSessionDetail[]> => {
  const rows = await tx
    .select({
      ...sessionColumns,
      exerciseSlug: workoutSessionExercises.exerciseSlug,
      sessionExerciseId: workoutSessionExercises.id,
      sessionExerciseOrder: workoutSessionExercises.order,
      ...setColumns,
      id: workoutSessions.id,
      setId: workoutSessionExerciseSets.id,
      setOrder: workoutSessionExerciseSets.order,
    })
    .from(workoutSessions)
    .leftJoin(routines, eq(routines.id, workoutSessions.routineId))
    .leftJoin(plans, eq(plans.id, workoutSessions.planId))
    .leftJoin(
      workoutSessionExercises,
      eq(workoutSessionExercises.workoutSessionId, workoutSessions.id)
    )
    .leftJoin(
      workoutSessionExerciseSets,
      eq(
        workoutSessionExerciseSets.workoutSessionExerciseId,
        workoutSessionExercises.id
      )
    )
    .where(where)
    .orderBy(
      ...orderBy,
      asc(workoutSessions.id),
      asc(workoutSessionExercises.order),
      asc(workoutSessionExercises.id),
      asc(workoutSessionExerciseSets.order),
      asc(workoutSessionExerciseSets.id)
    );

  const sessions = new Map<string, WorkoutSessionDetail>();
  const sessionExercises = new Map<string, WorkoutSessionExercise>();

  for (const row of rows) {
    let session = sessions.get(row.id);

    if (!session) {
      session = withRoutine({
        exercises: [],
        finished_at: row.finishedAt,
        id: row.id,
        started_at: row.startedAt,
        status: statusOf(row.finishedAt),
        ...refsOf(row),
      });
      sessions.set(row.id, session);
    }

    const {
      exerciseSlug,
      sessionExerciseId,
      sessionExerciseOrder,
      setId,
      setOrder,
    } = row;

    if (
      sessionExerciseId === null ||
      sessionExerciseOrder === null ||
      exerciseSlug === null
    ) {
      continue;
    }

    let exercise = sessionExercises.get(sessionExerciseId);

    if (!exercise) {
      exercise = {
        exercise_slug: exerciseSlug,
        id: sessionExerciseId,
        order: sessionExerciseOrder,
        sets: [],
      };
      sessionExercises.set(sessionExerciseId, exercise);
      session.exercises.push(exercise);
    }

    if (setId !== null && setOrder !== null) {
      exercise.sets.push(toSet({ ...row, id: setId, order: setOrder }));
    }
  }

  return [...sessions.values()];
};

/**
 * One of the User's Workout Sessions with its Routine and Plan, and its
 * exercises and their sets in order, in `tx` (from `asUser`), or `null` when
 * there is none with that id the User can see.
 */
export const getWorkoutSession = async (
  tx: Transaction,
  sessionId: string
): Promise<WorkoutSessionDetail | null> => {
  const [session] = await findSessionDetails(
    tx,
    eq(workoutSessions.id, sessionId)
  );

  return session ?? null;
};

/**
 * A Previous set (`GLOSSARY.md`, ADR 0025): what the User did in the set with
 * this number the last time they logged the Exercise.
 */
export interface PreviousSet {
  /** The set's 1-based position among its Workout Session Exercise's sets. */
  number: number;
  /** Always positive: a set with 0 reps is no Previous set. */
  reps_completed: number;
  /** `null` for bodyweight; in the User's unit, like every other weight. */
  weight_completed: number | null;
}

/**
 * The highest set number a Previous set can have. A Workout Session's sets
 * have no cap, and every Exercise of a session with the same slug answers the
 * same list, so without one a read's size would grow with the product of the
 * two (the Plan Update's own cap on a session Exercise's sets is the same).
 */
export const MAX_PREVIOUS_SET_NUMBER = 100;

/** A Workout Session Exercise with its Previous sets. */
export interface WorkoutSessionExerciseWithPreviousSets extends WorkoutSessionExercise {
  /** In set order; empty without an earlier Workout Session with the Exercise. */
  previous_sets: PreviousSet[];
}

/** A Workout Session whose every Exercise carries its Previous sets. */
export interface WorkoutSessionWithPreviousSets extends Omit<
  WorkoutSessionDetail,
  "exercises"
> {
  exercises: WorkoutSessionExerciseWithPreviousSets[];
}

interface PreviousSetRow extends Record<string, unknown> {
  exercise_slug: string;
  number: number;
  reps_completed: number;
  weight_completed: string | null;
}

/**
 * The Previous sets for each of `exerciseSlugs` in one of the User's Workout
 * Sessions, by Exercise slug, in `tx` (from `asUser`; the User id is filtered
 * on as well as RLS). The slugs are the caller's, the ones it read the session
 * with, so an Exercise replaced meanwhile never gets another slug's sets
 * (READ COMMITTED gives each statement its own snapshot). For each slug it takes
 * the User's most recent Workout Session that started before this one (ties
 * by id, as Exercise history orders them) holding a Workout Session Exercise
 * with that exact slug and a set with positive reps, and the first such
 * Workout Session Exercise in it by `order`; its sets are numbered by
 * position, and only the ones with positive reps up to number
 * `MAX_PREVIOUS_SET_NUMBER` are answered. Plans and
 * Routines don't matter, and the session itself never counts. One statement,
 * so one snapshot; a slug with nothing earlier is absent, and a session the
 * User hasn't got answers an empty map. The earlier sessions are walked
 * newest first through `workout_sessions_user_id_started_at_idx`, stopping
 * at the first match, so keep the lateral's `order by` on `started_at`, `id`
 * (FIT-851).
 */
export const getPreviousSets = async (
  tx: Transaction,
  userId: string,
  sessionId: string,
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
      from ${workoutSessions} s
      where s.id = ${sessionId} and s.user_id = ${userId}
    ),
    earlier as (
      select slugs.exercise_slug, found.id
      from (values ${slugList}) as slugs (exercise_slug)
      cross join answered
      cross join lateral (
        select pe.id
        from ${workoutSessionExercises} pe
        join ${workoutSessions} ps on ps.id = pe.workout_session_id
        where pe.exercise_slug = slugs.exercise_slug
          and ps.user_id = ${userId}
          and (ps.started_at, ps.id) < (answered.started_at, answered.id)
          and exists (
            select 1
            from ${workoutSessionExerciseSets} x
            where x.workout_session_exercise_id = pe.id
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
          partition by x.workout_session_exercise_id
          order by x."order", x.id
        ))::int as number,
        x.reps_completed,
        x.weight_completed
      from earlier
      join ${workoutSessionExerciseSets} x
        on x.workout_session_exercise_id = earlier.id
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
      weight_completed: toNumber(row.weight_completed),
    });
    previous.set(row.exercise_slug, sets);
  }

  return previous;
};

/**
 * `session` with its Previous sets (`getPreviousSets`, in the same `tx`, for
 * the slugs `session` was read with): an Exercise with nothing earlier gets an
 * empty list.
 */
export const withPreviousSets = async (
  tx: Transaction,
  userId: string,
  session: WorkoutSessionDetail
): Promise<WorkoutSessionWithPreviousSets> => {
  const previous = await getPreviousSets(
    tx,
    userId,
    session.id,
    session.exercises.map(({ exercise_slug }) => exercise_slug)
  );

  return keepRoutine(session, {
    ...session,
    exercises: session.exercises.map((exercise) => ({
      ...exercise,
      previous_sets: previous.get(exercise.exercise_slug) ?? [],
    })),
  });
};

/** A Workout Session carrying the Personal records it earned. */
export type WithPersonalRecords<T> = T & {
  /**
   * By Exercise slug, one per slug at most, weights in the User's unit (0 for
   * bodyweight); empty for none, and always for an open Workout Session.
   */
  personal_records: WorkoutSessionPersonalRecord[];
};

/**
 * `session` with the Personal records it earned (ADR 0015), read in the same
 * `tx` (from `asUser`; the User id is filtered on as well as RLS), so a
 * finish's own records are there once the finish has awarded them. The rows
 * are the ones the session summaries read (`personalRecordsOfSession`), so the
 * two agree. It takes no lock: the caller has already locked the Profile
 * units, so the weights are in the unit it answers with. An open session has
 * none and isn't read.
 */
export const withPersonalRecords = async <
  T extends Pick<WorkoutSessionDetail, "id" | "status">,
>(
  tx: Transaction,
  userId: string,
  session: T
): Promise<WithPersonalRecords<T>> => {
  if (session.status === "in_progress") {
    return keepRoutine(session, { ...session, personal_records: [] });
  }

  const rows = await tx
    .select({
      exerciseSlug: personalRecords.exerciseSlug,
      // The table's own check holds it to these kinds.
      kind: sql<WorkoutSessionPersonalRecord["kind"]>`${personalRecords.kind}`,
      reps: personalRecords.reps,
      weight: personalRecords.weight,
    })
    .from(personalRecords)
    .where(
      and(
        eq(personalRecords.workoutSessionId, session.id),
        eq(personalRecords.userId, userId)
      )
    )
    .orderBy(asc(personalRecords.exerciseSlug));

  return keepRoutine(session, {
    ...session,
    personal_records: rows.map((row) => ({
      exercise_slug: row.exerciseSlug,
      kind: row.kind,
      reps: row.reps,
      weight: Number(row.weight),
    })),
  });
};

export interface WorkoutHistoryOptions {
  limit: number;
}

/**
 * The User's last `limit` finished Workout Sessions, last finished first, each
 * in full like `getWorkoutSession` (the reps and weights logged per set), in
 * `tx` (from `asUser`; RLS hides every other User's). One statement, so one
 * snapshot.
 */
export const listWorkoutHistory = async (
  tx: Transaction,
  { limit }: WorkoutHistoryOptions
): Promise<WorkoutSessionDetail[]> => {
  const latestFinished = tx
    .select({ id: workoutSessions.id })
    .from(workoutSessions)
    .where(isNotNull(workoutSessions.finishedAt))
    .orderBy(desc(workoutSessions.finishedAt), asc(workoutSessions.id))
    .limit(limit);

  return await findSessionDetails(
    tx,
    inArray(workoutSessions.id, latestFinished),
    [desc(workoutSessions.finishedAt)]
  );
};

/**
 * ROW EXCLUSIVE on the tables a session edit writes, in `deleteUserData`'s
 * order, so an edit queues behind an account deletion before it holds any row
 * the deletion's cascade needs; taken later, the two deadlock.
 */
const lockSessionTables = (tx: Transaction) =>
  tx.execute(sql`
    lock table ${workoutSessions}, ${workoutSessionExercises}, ${workoutSessionExerciseSets}
    in row exclusive mode
  `);

export interface LogSetInput {
  repsCompleted: number;
  setId: string;
  /** In the User's unit (kg or lbs), stored as given. */
  weightCompleted: number;
}

export type LogSetResult =
  | { set: WorkoutSessionSet; status: "logged" }
  | { finishedAt: string; sessionId: string; status: "session_finished" }
  | { status: "not_found" };

/**
 * Records reps, weight and `logged_at` (now) on one set of the User's open
 * Workout Session, in `tx` (from `asUser`), overwriting an earlier log. A set
 * the User can't see is `not_found`; a set of a finished Workout Session is
 * left as it was.
 *
 * Lock the session before writing, like structural edits do. A concurrent
 * finish either includes this log or commits first and rejects the edit.
 */
export const logSet = async (
  tx: Transaction,
  { repsCompleted, setId, weightCompleted }: LogSetInput
): Promise<LogSetResult> => {
  await lockSessionTables(tx);

  const [session] = await tx
    .select({
      finishedAt: timestampText<string | null>(workoutSessions.finishedAt),
      sessionId: workoutSessions.id,
    })
    .from(workoutSessions)
    .innerJoin(
      workoutSessionExercises,
      eq(workoutSessions.id, workoutSessionExercises.workoutSessionId)
    )
    .innerJoin(
      workoutSessionExerciseSets,
      eq(
        workoutSessionExercises.id,
        workoutSessionExerciseSets.workoutSessionExerciseId
      )
    )
    .where(eq(workoutSessionExerciseSets.id, setId))
    .for("no key update", { of: workoutSessions });

  if (session === undefined) {
    return { status: "not_found" };
  }

  if (session.finishedAt !== null && session.finishedAt !== "") {
    return {
      ...session,
      finishedAt: session.finishedAt,
      status: "session_finished",
    };
  }

  const [set] = await tx
    .update(workoutSessionExerciseSets)
    .set({
      loggedAt: sql`now()`,
      repsCompleted,
      weightCompleted: String(weightCompleted),
    })
    // Set rows carry no User id; RLS scopes the update to the User.
    .where(eq(workoutSessionExerciseSets.id, setId))
    .returning(setColumns);

  if (set !== undefined) {
    return { set: toSet(set), status: "logged" };
  }

  return { status: "not_found" };
};

export interface SetWorkoutSessionSetNoteInput {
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
export type SetWorkoutSessionSetNoteResult =
  | { set: WorkoutSessionSet; status: "saved" }
  | { note: string | null; status: "conflict" }
  | { status: "not_logged" }
  | { status: "not_found" }
  | { reason: NoteRefusal; status: "invalid" };

/**
 * Sets or clears the User's note on one logged set (`reps_completed` set, a
 * bodyweight set included), in `tx` (from `asUser`), whether its Workout
 * Session is open or finished: unlike every other set write, a finished one
 * is allowed. Only the note changes.
 *
 * It takes the session tables' ROW EXCLUSIVE locks in `deleteUserData`'s
 * order, then row-locks the set's Workout Session (`FOR NO KEY UPDATE`, as
 * `logSet` does), so it queues behind a finish, a removal or an account
 * deletion instead of deadlocking with one, and the expected note is
 * compared under that lock, so of two saves expecting the same note one wins.
 */
export const setWorkoutSessionSetNote = async (
  tx: Transaction,
  userId: string,
  { expectedNote, note, setId }: SetWorkoutSessionSetNoteInput
): Promise<SetWorkoutSessionSetNoteResult> => {
  const cleaned = cleanNote(note);

  if (!cleaned.ok) {
    return { reason: cleaned.reason, status: "invalid" };
  }

  const text = cleaned.note;

  const expected =
    expectedNote === undefined ? undefined : expectedNoteText(expectedNote);

  await lockSessionTables(tx);

  const [locked] = await tx
    .select({ id: workoutSessions.id })
    .from(workoutSessionExerciseSets)
    .innerJoin(
      workoutSessionExercises,
      eq(
        workoutSessionExercises.id,
        workoutSessionExerciseSets.workoutSessionExerciseId
      )
    )
    .innerJoin(
      workoutSessions,
      eq(workoutSessions.id, workoutSessionExercises.workoutSessionId)
    )
    .where(
      and(
        eq(workoutSessionExerciseSets.id, setId),
        eq(workoutSessions.userId, userId)
      )
    )
    .for("no key update", { of: workoutSessions });

  if (locked === undefined) {
    return { status: "not_found" };
  }

  // Read the set in a statement of its own, once the lock is held: under READ
  // COMMITTED a statement that waited on a lock rechecks only the row it
  // locked, so the note above could predate a save that just committed.
  const [current] = await tx
    .select(setColumns)
    .from(workoutSessionExerciseSets)
    .where(eq(workoutSessionExerciseSets.id, setId));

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
    .update(workoutSessionExerciseSets)
    .set({ note: text })
    // Set rows carry no User id: the read above checked it, RLS scopes it too.
    .where(eq(workoutSessionExerciseSets.id, setId))
    .returning(setColumns);

  // The Workout Session's row lock keeps the set from going meanwhile.
  return updated === undefined
    ? { status: "not_found" }
    : { set: toSet(updated), status: "saved" };
};

type OpenSession =
  | { status: "open" }
  | { finishedAt: string; status: "session_finished" }
  | { status: "not_found" };

/**
 * Row-locks one of the User's Workout Sessions (`FOR NO KEY UPDATE`), so
 * concurrent edits of it queue up and a concurrent finish either waits for
 * the edit or is seen here once it has committed.
 */
const lockSessionForEdit = async (
  tx: Transaction,
  userId: string,
  sessionId: string
): Promise<OpenSession> => {
  const [session] = await tx
    .select({
      finishedAt: timestampText<string | null>(workoutSessions.finishedAt),
    })
    .from(workoutSessions)
    .where(
      and(eq(workoutSessions.id, sessionId), eq(workoutSessions.userId, userId))
    )
    .for("no key update");

  if (session === undefined) {
    return { status: "not_found" };
  }

  return session.finishedAt !== null && session.finishedAt !== ""
    ? { finishedAt: session.finishedAt, status: "session_finished" }
    : { status: "open" };
};

export interface AddExerciseToWorkoutSessionInput {
  /** Stored as given: the caller checks it against the Library (ADR 0010). */
  exerciseSlug: string;
  sessionId: string;
}

export type AddExerciseToWorkoutSessionResult =
  | { exercise: WorkoutSessionExercise; status: "added" }
  | { finishedAt: string; status: "session_finished" }
  | { status: "not_found" };

/**
 * Appends an Exercise, with no sets, after the last one of the User's open
 * Workout Session, in `tx` (from `asUser`). A finished Workout Session is
 * left as it was (`session_finished`); one the User can't see is
 * `not_found`.
 *
 * The session row is locked before the next `order` (the highest + 1, so a
 * remove's gap stays) is read, so concurrent adds never share one.
 */
export const addExerciseToWorkoutSession = async (
  tx: Transaction,
  userId: string,
  { exerciseSlug, sessionId }: AddExerciseToWorkoutSessionInput
): Promise<AddExerciseToWorkoutSessionResult> => {
  await lockSessionTables(tx);
  const session = await lockSessionForEdit(tx, userId, sessionId);

  if (session.status !== "open") {
    return session;
  }

  const [{ last }] = await tx
    .select({ last: max(workoutSessionExercises.order) })
    .from(workoutSessionExercises)
    .where(eq(workoutSessionExercises.workoutSessionId, sessionId));

  const [added] = await tx
    .insert(workoutSessionExercises)
    .values({
      exerciseSlug,
      order: (last ?? 0) + 1,
      workoutSessionId: sessionId,
    })
    .returning({
      exercise_slug: workoutSessionExercises.exerciseSlug,
      id: workoutSessionExercises.id,
      order: workoutSessionExercises.order,
    });

  return { exercise: { ...added, sets: [] }, status: "added" };
};

type SessionExerciseForEdit =
  | { sessionId: string; status: "open" }
  | { finishedAt: string; sessionId: string; status: "session_finished" }
  | { status: "not_found" };

/**
 * Finds the Workout Session of one of the User's Workout Session Exercises and
 * row-locks it (`lockSessionForEdit`), after the session tables' locks.
 */
const lockSessionOfExercise = async (
  tx: Transaction,
  userId: string,
  sessionExerciseId: string
): Promise<SessionExerciseForEdit> => {
  await lockSessionTables(tx);

  const [found] = await tx
    .select({ sessionId: workoutSessionExercises.workoutSessionId })
    .from(workoutSessionExercises)
    .innerJoin(
      workoutSessions,
      eq(workoutSessions.id, workoutSessionExercises.workoutSessionId)
    )
    .where(
      and(
        eq(workoutSessionExercises.id, sessionExerciseId),
        eq(workoutSessions.userId, userId)
      )
    );

  if (found === undefined) {
    return { status: "not_found" };
  }

  const session = await lockSessionForEdit(tx, userId, found.sessionId);

  return session.status === "not_found"
    ? session
    : { ...session, sessionId: found.sessionId };
};

export type RemoveExerciseFromWorkoutSessionResult =
  | { status: "removed" }
  | { finishedAt: string; sessionId: string; status: "session_finished" }
  | { status: "not_found" };

/**
 * Deletes one Exercise, and by cascade its sets, from the User's open Workout
 * Session, in `tx` (from `asUser`). The remaining Exercises keep their
 * `order`: the Plan Update matches by `order`, so the gap records which
 * Exercise was removed. A finished Workout Session is left as it was
 * (`session_finished`); an Exercise the User can't see, or already removed,
 * is `not_found`.
 */
export const removeExerciseFromWorkoutSession = async (
  tx: Transaction,
  userId: string,
  sessionExerciseId: string
): Promise<RemoveExerciseFromWorkoutSessionResult> => {
  const session = await lockSessionOfExercise(tx, userId, sessionExerciseId);

  if (session.status !== "open") {
    return session;
  }

  const removed = await tx
    .delete(workoutSessionExercises)
    .where(
      and(
        eq(workoutSessionExercises.id, sessionExerciseId),
        eq(workoutSessionExercises.workoutSessionId, session.sessionId)
      )
    )
    .returning({ id: workoutSessionExercises.id });

  return removed.length > 0 ? { status: "removed" } : { status: "not_found" };
};

export interface ReplaceExerciseInWorkoutSessionInput {
  /** Stored as given: the caller checks it against the Library (ADR 0010). */
  exerciseSlug: string;
  sessionExerciseId: string;
}

export type ReplaceExerciseInWorkoutSessionResult =
  | { exercise: WorkoutSessionExercise; status: "replaced" }
  | { finishedAt: string; sessionId: string; status: "session_finished" }
  | { status: "not_found" };

/**
 * Replaces the Exercise of one of the User's open Workout Session's Workout
 * Session Exercises, in `tx` (from `asUser`): the row keeps its id, its
 * `order` and its sets with their logged values, and every set's targets
 * (`reps_recommended`, `weight_recommended`) become 0, as the app did, never
 * `null`, which a set added during the Workout Session has. The Plan Update
 * reads none of them: a replaced Exercise takes its targets from the logged
 * sets. A finished Workout Session is left as it was
 * (`session_finished`); an Exercise the User can't see is `not_found`.
 */
export const replaceExerciseInWorkoutSession = async (
  tx: Transaction,
  userId: string,
  { exerciseSlug, sessionExerciseId }: ReplaceExerciseInWorkoutSessionInput
): Promise<ReplaceExerciseInWorkoutSessionResult> => {
  const session = await lockSessionOfExercise(tx, userId, sessionExerciseId);

  if (session.status !== "open") {
    return session;
  }

  const [replaced] = await tx
    .update(workoutSessionExercises)
    .set({ exerciseSlug })
    .where(
      and(
        eq(workoutSessionExercises.id, sessionExerciseId),
        eq(workoutSessionExercises.workoutSessionId, session.sessionId)
      )
    )
    .returning({
      exercise_slug: workoutSessionExercises.exerciseSlug,
      id: workoutSessionExercises.id,
      order: workoutSessionExercises.order,
    });

  if (replaced === undefined) {
    return { status: "not_found" };
  }

  const sets = await tx
    .update(workoutSessionExerciseSets)
    .set({ repsRecommended: 0, weightRecommended: "0" })
    .where(
      eq(workoutSessionExerciseSets.workoutSessionExerciseId, sessionExerciseId)
    )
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

export interface AddSetToWorkoutSessionExerciseInput {
  repsCompleted: number;
  sessionExerciseId: string;
  /** In the User's unit (kg or lbs), stored as given. */
  weightCompleted: number;
}

export type AddSetToWorkoutSessionExerciseResult =
  | { set: WorkoutSessionSet; status: "added" }
  | { finishedAt: string; sessionId: string; status: "session_finished" }
  | { status: "not_found" };

/**
 * Appends a set, logged now (`logged_at` is the server's) and without
 * targets, after the last one of one of the User's open Workout Session's
 * Workout Session Exercises, in `tx` (from `asUser`). A finished Workout
 * Session is left as it was (`session_finished`); an Exercise the User can't
 * see is `not_found`.
 *
 * The Workout Session Exercise row is locked, after its session's, before the
 * next `order` (the highest + 1) is read, so concurrent adds never share one.
 */
export const addSetToWorkoutSessionExercise = async (
  tx: Transaction,
  userId: string,
  {
    repsCompleted,
    sessionExerciseId,
    weightCompleted,
  }: AddSetToWorkoutSessionExerciseInput
): Promise<AddSetToWorkoutSessionExerciseResult> => {
  const session = await lockSessionOfExercise(tx, userId, sessionExerciseId);

  if (session.status !== "open") {
    return session;
  }

  const [exercise] = await tx
    .select({ id: workoutSessionExercises.id })
    .from(workoutSessionExercises)
    .where(
      and(
        eq(workoutSessionExercises.id, sessionExerciseId),
        eq(workoutSessionExercises.workoutSessionId, session.sessionId)
      )
    )
    .for("no key update");

  if (exercise === undefined) {
    return { status: "not_found" };
  }

  const [{ last }] = await tx
    .select({ last: max(workoutSessionExerciseSets.order) })
    .from(workoutSessionExerciseSets)
    .where(
      eq(workoutSessionExerciseSets.workoutSessionExerciseId, sessionExerciseId)
    );

  const [added] = await tx
    .insert(workoutSessionExerciseSets)
    .values({
      loggedAt: sql`now()`,
      order: (last ?? 0) + 1,
      repsCompleted,
      weightCompleted: String(weightCompleted),
      workoutSessionExerciseId: sessionExerciseId,
    })
    .returning(setColumns);

  return { set: toSet(added), status: "added" };
};

export type RemoveSetFromWorkoutSessionResult =
  | { status: "removed" }
  | { finishedAt: string; sessionId: string; status: "session_finished" }
  | { status: "not_found" };

/**
 * Deletes one set, planned, logged or added, from the User's open Workout
 * Session, in `tx` (from `asUser`). The remaining sets keep their `order`
 * (ADR 0023: the app numbers them by position), and an Exercise whose last
 * set goes stays with none, which the Plan Update offers as removing it. A
 * finished Workout Session is left as it was
 * (`session_finished`); a set the User can't see, or already removed, is
 * `not_found`.
 */
export const removeSetFromWorkoutSession = async (
  tx: Transaction,
  userId: string,
  setId: string
): Promise<RemoveSetFromWorkoutSessionResult> => {
  // A plain read, so the locks still come first; `lockSessionOfExercise`
  // filters on the User
  const [found] = await tx
    .select({
      sessionExerciseId: workoutSessionExerciseSets.workoutSessionExerciseId,
    })
    .from(workoutSessionExerciseSets)
    .where(eq(workoutSessionExerciseSets.id, setId));

  if (found === undefined) {
    return { status: "not_found" };
  }

  const session = await lockSessionOfExercise(
    tx,
    userId,
    found.sessionExerciseId
  );

  if (session.status !== "open") {
    return session;
  }

  const removed = await tx
    .delete(workoutSessionExerciseSets)
    .where(
      and(
        eq(workoutSessionExerciseSets.id, setId),
        eq(
          workoutSessionExerciseSets.workoutSessionExerciseId,
          found.sessionExerciseId
        )
      )
    )
    .returning({ id: workoutSessionExerciseSets.id });

  return removed.length > 0 ? { status: "removed" } : { status: "not_found" };
};

/**
 * Deletes one of the User's Workout Sessions and, by cascade, its exercises
 * and sets, in `tx` (from `asUser`). False when there was none to delete.
 */
export const deleteWorkoutSession = async (
  tx: Transaction,
  sessionId: string
): Promise<boolean> => {
  const deleted = await tx
    .delete(workoutSessions)
    .where(eq(workoutSessions.id, sessionId))
    .returning({ id: workoutSessions.id });

  return deleted.length > 0;
};

export type StartWorkoutSessionResult =
  | { resumed: boolean; session: WorkoutSessionDetail; status: "started" }
  | {
      /** The User's open Workout Session, on another Routine. */
      sessionId: string;
      status: "session_in_progress";
      /**
       * Its Routine's name; `null` when that Routine is gone. Always
       * answered, as a twin no spread or JSON sees (`routine-names.ts`); typed optional only so a caller's own values keep compiling
       * until it switches from `workoutName` (ADR 0029).
       */
      routineName?: string | null;
      /** Deprecated: the same as `routineName` (ADR 0029). */
      workoutName: string | null;
    }
  | { status: "not_found" };

/**
 * A lost race for the User's one open session is retried this often: the
 * winner's session is resumed (same Routine) or refused (another Routine), or,
 * if it was finished or deleted meanwhile, a fresh one is inserted. The start
 * can't loop until it wins, so after the last attempt it is `not_found`.
 */
const START_ATTEMPTS = 3;

/** The User's one open Workout Session (RLS only shows their own), if any. */
const findOpenSession = async (tx: Transaction) => {
  const [open] = await tx
    .select({
      id: workoutSessions.id,
      routineId: workoutSessions.routineId,
      routineName: routines.name,
    })
    .from(workoutSessions)
    .leftJoin(routines, eq(routines.id, workoutSessions.routineId))
    .where(
      and(
        eq(workoutSessions.userId, sql`public.current_user_id()`),
        isNull(workoutSessions.finishedAt)
      )
    );

  return open ?? null;
};

/** A Postgres uuid[] literal; uuids need no quoting. */
const uuidArray = (ids: string[]) => `{${ids.join(",")}}`;

/**
 * Copies the Routine's exercises (their Exercise slugs) and their sets into
 * the session.
 */
const copyRoutineTemplate = async (
  tx: Transaction,
  routineId: string,
  sessionId: string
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

  await tx.insert(workoutSessionExercises).values(
    copies.map(({ id, template }) => ({
      exerciseSlug: template.exerciseSlug,
      id,
      order: template.order,
      workoutSessionId: sessionId,
    }))
  );
  await tx.execute(sql`
    insert into ${workoutSessionExerciseSets}
      (workout_session_exercise_id, "order", reps_recommended, weight_recommended, rest_recommended)
    select copy.id, ${routineExerciseSets.order}, ${routineExerciseSets.repsRecommended}, ${routineExerciseSets.weightRecommended}, ${routineExerciseSets.restRecommended}
    from ${routineExerciseSets}
    join unnest(
      ${uuidArray(copies.map(({ template }) => template.id))}::uuid[],
      ${uuidArray(copies.map(({ id }) => id))}::uuid[]
    ) as copy (template_id, id)
      on copy.template_id = ${routineExerciseSets.routineExerciseId}
  `);
};

/** The session this transaction just inserted; no one else can delete it yet. */
const readWrittenSession = async (tx: Transaction, sessionId: string) => {
  const session = await getWorkoutSession(tx, sessionId);

  if (!session) {
    throw new Error(`Workout session ${sessionId} vanished after its write.`);
  }

  return session;
};

/**
 * Resumes the User's open session when it's the Routine's, refuses when it's
 * another Routine's, or inserts one and copies the Routine into it.
 */
const insertOrResume = async (
  tx: Transaction,
  routineId: string,
  planId: string,
  attemptsLeft: number
): Promise<StartWorkoutSessionResult> => {
  if (attemptsLeft === 0) {
    return { status: "not_found" };
  }

  const open = await findOpenSession(tx);

  if (open !== null && open.routineId !== routineId) {
    return withTwin(
      {
        sessionId: open.id,
        status: "session_in_progress" as const,
        workoutName: open.routineName,
      },
      "routineName",
      open.routineName
    );
  }

  if (open !== null) {
    const session = await getWorkoutSession(tx, open.id);

    if (session) {
      return { resumed: true, session, status: "started" };
    }

    // Deleted between the two reads (READ COMMITTED): start a fresh one
    return await insertOrResume(tx, routineId, planId, attemptsLeft - 1);
  }

  const [created] = await tx
    .insert(workoutSessions)
    .values({
      planId,
      startedAt: sql`now()`,
      routineId,
      userId: sql`public.current_user_id()`,
    })
    .onConflictDoNothing({
      target: workoutSessions.userId,
      where: isNull(workoutSessions.finishedAt),
    })
    .returning({ id: workoutSessions.id });

  if (created === undefined) {
    // Lost a race with a concurrent start: the next attempt resumes or
    // refuses on its session (copied by that start, which has committed by now)
    return await insertOrResume(tx, routineId, planId, attemptsLeft - 1);
  }

  await copyRoutineTemplate(tx, routineId, created.id);

  return {
    resumed: false,
    session: await readWrittenSession(tx, created.id),
    status: "started",
  };
};

/**
 * Starts a Workout Session from one of the User's Routines, in `tx` (from
 * `asUser`), copying its exercises and sets, and returns it. A User has at
 * most one open Workout Session (ADR 0013): if it's this Routine's, that one
 * is returned (`resumed`) and nothing is copied; if it's another Routine's
 * (or one whose Routine is gone), the start is refused with nothing written
 * (`session_in_progress`, naming it). The one-open-session-per-User index
 * makes concurrent starts agree on one session. A Routine the User can't see,
 * or of a soft-deleted Plan, is `not_found`.
 */
export const startWorkoutSession = async (
  tx: Transaction,
  routineId: string
): Promise<StartWorkoutSessionResult> => {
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

export type FinishWorkoutSessionResult =
  | {
      alreadyFinished: boolean;
      rotated: boolean;
      session: WorkoutSessionDetail;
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

interface ClaimedSession {
  routineId: string | null;
}

/**
 * Sets `finished_at` on the User's Workout Session, under the locks
 * `finishSession` holds, if it may be finished; `undefined` when it isn't.
 */
type ClaimSession = (
  tx: Transaction,
  userId: string,
  sessionId: string
) => Promise<ClaimedSession | undefined>;

const openSessionOf = (userId: string, sessionId: string) =>
  and(
    eq(workoutSessions.id, sessionId),
    eq(workoutSessions.userId, userId),
    isNull(workoutSessions.finishedAt)
  );

/** A finish as of now: only an open session is finished, and only once. */
const claimNow: ClaimSession = async (tx, userId, sessionId) => {
  const [claimed] = await tx
    .update(workoutSessions)
    .set({ finishedAt: sql`now()`, updatedAt: sql`now()` })
    .where(openSessionOf(userId, sessionId))
    .returning({ routineId: workoutSessions.routineId });

  return claimed;
};

/** With no set logged for this long, an open Workout Session is forgotten (ADR 0024). */
const FORGOTTEN_AFTER_HOURS = 3;

/** `now()` minus the time after which an open Workout Session is forgotten. */
const forgottenCutoff = sql`now() - make_interval(hours => ${FORGOTTEN_AFTER_HOURS}::int)`;

/** When the Workout Session's last set was logged; NULL when none is. */
const lastLoggedAt = (sessionId: string | AnyPgColumn) => sql`(
  select max(${workoutSessionExerciseSets.loggedAt})
  from ${workoutSessionExerciseSets}
  join ${workoutSessionExercises}
    on ${workoutSessionExercises.id} = ${workoutSessionExerciseSets.workoutSessionExerciseId}
  where ${workoutSessionExercises.workoutSessionId} = ${sessionId}
)`;

/** A finish as of the last logged set: only a session that is forgotten now. */
const claimForgotten: ClaimSession = async (tx, userId, sessionId) => {
  // The lock logSet takes, in a statement of its own: the UPDATE below then
  // has a snapshot from after any log it waited for. The UPDATE alone would
  // wait on the same lock but keep its earlier snapshot of the sets.
  await tx
    .select({ id: workoutSessions.id })
    .from(workoutSessions)
    .where(openSessionOf(userId, sessionId))
    .for("no key update");

  const lastLog = lastLoggedAt(sessionId);

  const [claimed] = await tx
    .update(workoutSessions)
    .set({ finishedAt: lastLog, updatedAt: sql`now()` })
    .where(
      and(
        openSessionOf(userId, sessionId),
        // NULL, so never true, without a logged set
        sql`${lastLog} <= ${forgottenCutoff}`
      )
    )
    .returning({ routineId: workoutSessions.routineId });

  return claimed;
};

/**
 * The one finish, in `tx`: takes its locks, claims the Workout Session through
 * `claim`, and, only if that claimed it, awards its Personal records, rotates
 * its Routine and records the Weekly goal. `null` when there is no such
 * Workout Session. Every write is scoped to the User id of the Workout
 * Session's own row, so it is safe without RLS too (`withService`).
 */
const finishSession = async (
  tx: Transaction,
  sessionId: string,
  claim: ClaimSession
): Promise<{ claimed: boolean; rotated: boolean } | null> => {
  // Take the workout_sessions write lock before any row lock: it conflicts
  // with deleteUserData's table locks, so a finish racing it waits up front
  // instead of holding a Plan row lock it needs while waiting for a table
  // lock it holds
  await tx.execute(sql`lock table ${workoutSessions} in row exclusive mode`);

  // Lock the Plan before the session, the order update_plan takes its locks
  // in (Plan, then Routines, then sessions via ON DELETE SET NULL), so a
  // finish racing a Plan edit waits instead of deadlocking
  const [owned] = await tx
    .select({ planId: workoutSessions.planId, userId: workoutSessions.userId })
    .from(workoutSessions)
    .where(eq(workoutSessions.id, sessionId));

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

  const claimed = await claim(tx, userId, sessionId);

  // Only the finish that claimed the session awards its records, so a
  // repeated or concurrent finish never awards twice
  if (claimed === undefined) {
    return { claimed: false, rotated: false };
  }

  await awardPersonalRecords(tx, userId, sessionId);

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
 * Finishes one of the User's Workout Sessions, in `tx` (from `asUser`), and
 * moves its Routine to the end of its Plan (`rotated`). A session
 * whose Routine was removed (e.g. `updatePlan` replaced the Routines) is only
 * finished. The finish that claims the session awards the Personal records
 * it earned (`awardPersonalRecords`), retained from then on. Finishing an
 * already finished session changes nothing (`alreadyFinished`); one the User
 * can't see is `not_found`.
 */
export const finishWorkoutSession = async (
  tx: Transaction,
  sessionId: string
): Promise<FinishWorkoutSessionResult> => {
  const finish = await finishSession(tx, sessionId, claimNow);

  if (finish === null) {
    return { status: "not_found" };
  }

  // An already finished session isn't locked, so it may have been deleted
  // since the claim (READ COMMITTED)
  const session = await getWorkoutSession(tx, sessionId);

  if (!session) {
    return { status: "not_found" };
  }

  return {
    alreadyFinished: !finish.claimed,
    rotated: finish.rotated,
    session,
    status: "finished",
  };
};

export type FinishForgottenWorkoutSessionResult =
  | { rotated: boolean; status: "finished" }
  | { status: "left_alone" };

/**
 * Finishes a Forgotten Workout Session with a logged set (ADR 0024), in `tx`
 * from `withService`: the same finish as `finishWorkoutSession`, as finished
 * when its last set was logged. One that isn't forgotten, is already finished,
 * has no logged set or doesn't exist is `left_alone`, with nothing written.
 *
 * Forgotten is checked under the row lock `logSet` takes, so a set logged
 * after the caller picked the Workout Session wins and it stays open.
 */
export const finishForgottenWorkoutSession = async (
  tx: Transaction,
  sessionId: string
): Promise<FinishForgottenWorkoutSessionResult> => {
  const finish = await finishSession(tx, sessionId, claimForgotten);

  return finish?.claimed
    ? { rotated: finish.rotated, status: "finished" }
    : { status: "left_alone" };
};

export interface ListForgottenWorkoutSessionsInput {
  /** Only these Users' Workout Sessions; everyone's when left out. */
  userIds?: readonly string[];
}

/**
 * The ids of every Forgotten Workout Session (ADR 0024), the earliest started
 * first, with or without a logged set, in `tx` from `withService`. Only open
 * Workout Sessions are read, through `workout_sessions_one_open_per_user_idx`.
 * Nothing is locked: `closeForgottenWorkoutSession` checks again.
 */
export const listForgottenWorkoutSessions = async (
  tx: Transaction,
  { userIds }: ListForgottenWorkoutSessionsInput = {}
): Promise<string[]> => {
  const rows = await tx
    .select({ id: workoutSessions.id })
    .from(workoutSessions)
    .where(
      and(
        isNull(workoutSessions.finishedAt),
        userIds && inArray(workoutSessions.userId, [...userIds]),
        sql`coalesce(${lastLoggedAt(workoutSessions.id)}, ${workoutSessions.startedAt}) <= ${forgottenCutoff}`
      )
    )
    .orderBy(asc(workoutSessions.startedAt), asc(workoutSessions.id));

  return rows.map(({ id }) => id);
};

/**
 * Deletes a Forgotten Workout Session with no logged set, with its Exercises
 * and sets, and nothing else. False, with nothing written, when it isn't one
 * (any more).
 */
const discardForgottenWorkoutSession = async (
  tx: Transaction,
  sessionId: string
): Promise<boolean> => {
  // Before any row lock, so it queues behind an account deletion; the
  // cascade's own table locks come after these in deleteUserData's order
  await lockSessionTables(tx);

  const [owned] = await tx
    .select({ userId: workoutSessions.userId })
    .from(workoutSessions)
    .where(eq(workoutSessions.id, sessionId));

  if (owned === undefined) {
    return false;
  }

  // Before the session, as in finishSession: a measurement-system conversion
  // updates the sets the cascade deletes, without locking their session, so
  // the two could deadlock over them
  await lockProfileUnits(tx, owned.userId);

  // In a statement of its own, as in claimForgotten: the DELETE then sees
  // every log it waited for. FOR UPDATE, the lock a DELETE needs.
  await tx
    .select({ id: workoutSessions.id })
    .from(workoutSessions)
    .where(openSessionOf(owned.userId, sessionId))
    .for("update");

  const discarded = await tx
    .delete(workoutSessions)
    .where(
      and(
        openSessionOf(owned.userId, sessionId),
        sql`${lastLoggedAt(sessionId)} is null`,
        sql`${workoutSessions.startedAt} <= ${forgottenCutoff}`
      )
    )
    .returning({ id: workoutSessions.id });

  return discarded.length > 0;
};

export interface CloseForgottenWorkoutSessionResult {
  status: "discarded" | "finished" | "left_alone";
}

/**
 * Closes a Forgotten Workout Session (ADR 0024), in `tx` from `withService`:
 * finished at its last logged set (`finishForgottenWorkoutSession`), or
 * discarded when no set is logged. One that isn't forgotten, is already
 * finished or doesn't exist is `left_alone`, with nothing written.
 *
 * Whether a set is logged is read without a lock, only to choose between the
 * two: each checks for itself under a row lock that blocks `logSet`, so one that
 * changed meanwhile is left alone for the next run.
 */
export const closeForgottenWorkoutSession = async (
  tx: Transaction,
  sessionId: string
): Promise<CloseForgottenWorkoutSessionResult> => {
  const [logged] = await tx
    .select({ id: workoutSessionExerciseSets.id })
    .from(workoutSessionExerciseSets)
    .innerJoin(
      workoutSessionExercises,
      eq(
        workoutSessionExercises.id,
        workoutSessionExerciseSets.workoutSessionExerciseId
      )
    )
    .where(
      and(
        eq(workoutSessionExercises.workoutSessionId, sessionId),
        isNotNull(workoutSessionExerciseSets.loggedAt)
      )
    )
    .limit(1);

  if (logged !== undefined) {
    const { status } = await finishForgottenWorkoutSession(tx, sessionId);

    return { status };
  }

  return {
    status: (await discardForgottenWorkoutSession(tx, sessionId))
      ? "discarded"
      : "left_alone",
  };
};
