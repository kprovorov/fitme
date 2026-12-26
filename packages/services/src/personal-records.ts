import {
  personalRecordFor,
  RECORD_WEIGHT_TOLERANCE,
} from "@fitme/core/personal-records";
import type {
  PersonalRecordKind,
  RecordSet,
} from "@fitme/core/personal-records";
import {
  personalRecordInitializations,
  personalRecords,
  workoutExerciseSets,
  workoutExercises,
  workouts,
} from "@fitme/db";
import type { Transaction } from "@fitme/db";
import {
  and,
  asc,
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  ne,
  sql,
} from "drizzle-orm";

import { lockProfileUnits } from "./profile";

/** After the Profile lock, before Plan/Workout locks; transaction-local. */
export const lockPersonalRecordHistory = (tx: Transaction, userId: string) =>
  tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`personal-records:${userId}`}, 0))`
  );

/** A Personal record a Workout earned; its weight in the User's unit. */
export interface WorkoutPersonalRecord {
  exercise_slug: string;
  kind: PersonalRecordKind;
  reps: number;
  weight: number;
}

/**
 * The Personal records of the Workout `workouts.id` refers to in the enclosing
 * query, as a JSON array (empty for none), by Exercise slug.
 */
export const personalRecordsOfWorkout = sql<WorkoutPersonalRecord[]>`(
  select coalesce(
    json_agg(
      json_build_object(
        'exercise_slug', ${personalRecords.exerciseSlug},
        'kind', ${personalRecords.kind},
        'reps', ${personalRecords.reps},
        'weight', ${personalRecords.weight}::float8
      )
      order by ${personalRecords.exerciseSlug}
    ),
    '[]'::json
  )
  from ${personalRecords}
  where ${personalRecords.workoutId} = ${workouts.id}
)`;

const toNumber = (value: string | null) =>
  value === null ? null : Number(value);

/**
 * Awards the Personal records the Workout `workoutId` of `userId` earned, in
 * `tx` (from `asUser`, or `withService` for a Forgotten Workout, after finish
 * has claimed it, or during historical initialization): per Exercise, its best
 * usable set against the best usable result of that Exercise in the User's
 * other finished Workouts, restricted to earlier finish order for chronological
 * replay, whatever the Plan (`personalRecordFor`, ADR 0015). Weights compare as
 * stored, all in the User's unit, which the caller has share-locked. A repeat
 * writes nothing: one record per Exercise per Workout.
 */
export const awardPersonalRecords = async (
  tx: Transaction,
  userId: string,
  workoutId: string,
  chronological = false
): Promise<void> => {
  const sets = await tx
    .select({
      exerciseSlug: workoutExercises.exerciseSlug,
      repsCompleted: workoutExerciseSets.repsCompleted,
      weightCompleted: workoutExerciseSets.weightCompleted,
    })
    .from(workoutExerciseSets)
    .innerJoin(
      workoutExercises,
      eq(workoutExercises.id, workoutExerciseSets.workoutExerciseId)
    )
    .where(eq(workoutExercises.workoutId, workoutId));

  const setsBySlug = new Map<string, RecordSet[]>();

  for (const set of sets) {
    const slugSets = setsBySlug.get(set.exerciseSlug) ?? [];
    slugSets.push({
      reps_completed: set.repsCompleted,
      weight_completed: toNumber(set.weightCompleted),
    });
    setsBySlug.set(set.exerciseSlug, slugSets);
  }

  if (setsBySlug.size === 0) {
    return;
  }

  // Per Exercise, the highest usable weight with the most reps at it, over
  // the User's other finished Workouts. Loads within the conversion
  // rounding step share their highest rep count; retain the absolute maximum
  // weight as the comparison anchor so the tolerance never accumulates.
  const earlierResults = tx
    .select({
      exerciseSlug: workoutExercises.exerciseSlug,
      highestWeight:
        sql<string>`max(${workoutExerciseSets.weightCompleted}) over (partition by ${workoutExercises.exerciseSlug})`.as(
          "highest_weight"
        ),
      reps: workoutExerciseSets.repsCompleted,
      weight: workoutExerciseSets.weightCompleted,
    })
    .from(workoutExerciseSets)
    .innerJoin(
      workoutExercises,
      eq(workoutExercises.id, workoutExerciseSets.workoutExerciseId)
    )
    .innerJoin(workouts, eq(workouts.id, workoutExercises.workoutId))
    .where(
      and(
        eq(workouts.userId, userId),
        ne(workouts.id, workoutId),
        isNotNull(workouts.finishedAt),
        // Compare database timestamps directly: JS would lose microseconds.
        // Stable tie-breakers also make equal legacy finish times repeatable.
        chronological
          ? sql`(${workouts.finishedAt}, ${workouts.startedAt}, ${workouts.id}) < (
          select target.finished_at, target.started_at, target.id
          from public.workouts target where target.id = ${workoutId}
        )`
          : undefined,
        inArray(workoutExercises.exerciseSlug, [...setsBySlug.keys()]),
        gt(workoutExerciseSets.repsCompleted, 0),
        isNotNull(workoutExerciseSets.weightCompleted)
      )
    )
    .as("earlier_results");

  const earlier = await tx
    .selectDistinctOn([earlierResults.exerciseSlug], {
      exerciseSlug: earlierResults.exerciseSlug,
      reps: earlierResults.reps,
      weight: earlierResults.highestWeight,
    })
    .from(earlierResults)
    .where(sql`${earlierResults.highestWeight} - ${earlierResults.weight} < ${RECORD_WEIGHT_TOLERANCE}
      and (${earlierResults.highestWeight} = 0) = (${earlierResults.weight} = 0)`)
    .orderBy(
      asc(earlierResults.exerciseSlug),
      desc(earlierResults.reps),
      desc(earlierResults.weight)
    );

  const earlierBySlug = new Map(
    earlier.map(({ exerciseSlug, reps, weight }) => [
      exerciseSlug,
      { reps: reps ?? 0, weight: Number(weight) },
    ])
  );

  const awards = [...setsBySlug].flatMap(([exerciseSlug, slugSets]) => {
    const record = personalRecordFor(
      earlierBySlug.get(exerciseSlug) ?? null,
      slugSets
    );

    return record
      ? [
          {
            exerciseSlug,
            kind: record.kind,
            reps: record.reps,
            userId,
            weight: String(record.weight),
            workoutId,
          },
        ]
      : [];
  });

  if (awards.length > 0) {
    // Spelled out rather than Drizzle's insert, which names every column of the
    // table, workout_session_id too: code that names it fails once the column
    // is dropped (ADR 0036), so it has to be out of the deployed code first.
    const rows = awards.map(
      (award) =>
        sql`(${award.userId}, ${award.workoutId}, ${award.exerciseSlug}, ${award.kind}, ${award.weight}, ${award.reps})`
    );

    await tx.execute(
      sql`insert into ${personalRecords} (user_id, workout_id, exercise_slug, kind, weight, reps) values ${sql.join(rows, sql`, `)} on conflict do nothing`
    );
  }
};

/**
 * Explicit per-User initialization entry point, inside asUser. Atomic: an
 * interruption rolls back every award and completion, so retry starts safely.
 * No pagination, no inferred units/goals, and no automatic production caller.
 */
export const initializePersonalRecords = async (
  tx: Transaction,
  userId: string
): Promise<{ alreadyInitialized: boolean }> => {
  // As in finish, queue behind account deletion before taking any row lock.
  await tx.execute(sql`lock table ${workouts} in row exclusive mode`);
  await lockProfileUnits(tx, userId);
  await lockPersonalRecordHistory(tx, userId);

  const [completed] = await tx
    .select({ userId: personalRecordInitializations.userId })
    .from(personalRecordInitializations)
    .where(eq(personalRecordInitializations.userId, userId));

  if (completed !== undefined) {
    return { alreadyInitialized: true };
  }

  const finished = await tx
    .select({ id: workouts.id })
    .from(workouts)
    .where(and(eq(workouts.userId, userId), isNotNull(workouts.finishedAt)))
    .orderBy(
      asc(workouts.finishedAt),
      asc(workouts.startedAt),
      asc(workouts.id)
    );

  // Keep the replay chronological within this transaction.
  let replay = Promise.resolve();

  for (const { id } of finished) {
    replay = replay.then(
      awardPersonalRecords.bind(undefined, tx, userId, id, true)
    );
  }

  await replay;

  await tx.insert(personalRecordInitializations).values({ userId });

  return { alreadyInitialized: false };
};
