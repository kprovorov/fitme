import {
  workoutExerciseSets,
  workoutExercises,
  workoutProgress,
} from "@fitme/db";
import type { Transaction } from "@fitme/db";
import { sql } from "drizzle-orm";

import { lockProfileUnits } from "./profile";
import type { ProfileUnits } from "./profile";
import { roundedForRead } from "./stored-decimals";

/**
 * A User's Lifetime totals (GLOSSARY.md): what their qualifying Workouts add up
 * to, the same ones `@fitme/core`'s `qualifiesForProgress` / `monthlyTotals`
 * count for History's month overview and the Weekly goal.
 */
export interface LifetimeTotals {
  /** `finished_at − started_at` summed over them, in whole seconds. */
  duration_seconds: number;
  /**
   * Weight × reps over their logged sets, in `weight_unit`, off the weights
   * as they're read (2 decimals); a set without a weight adds nothing.
   */
  volume: number;
  /** `kg` without a Profile. */
  weight_unit: ProfileUnits["weight"];
  /** Finished Workouts with at least one set with positive reps. */
  workout_count: number;
}

/**
 * The User's Lifetime totals, in `tx` (from `asUser`). The Profile row is
 * share-locked first (`lockProfileUnits`), so a measurement system switch
 * can't commit between reading the unit and summing the weights. One
 * statement, so the count, the time and the volume come from one snapshot.
 * Zeros for a User with no qualifying Workout.
 */
export const getLifetimeTotals = async (
  tx: Transaction,
  userId: string
): Promise<LifetimeTotals> => {
  const units = await lockProfileUnits(tx, userId);

  // The Weekly goal's own source (migration 20261101100000): the triggers keep
  // `completed_set_count` at the Workout's sets with positive reps, so both
  // read one copy of the rule, through its partial index.
  const qualifying = sql`
    select ${workoutProgress.workoutId} as id, ${workoutProgress.startedAt} as started_at, ${workoutProgress.finishedAt} as finished_at
    from ${workoutProgress}
    where ${workoutProgress.userId} = ${userId}
      and ${workoutProgress.finishedAt} is not null
      and ${workoutProgress.completedSetCount} > 0`;

  const {
    rows: [row],
  } = await tx.execute<{
    duration_seconds: number;
    volume: number;
    workout_count: number;
  }>(sql`
    with qualifying as (${qualifying})
    select
      (select count(*) from qualifying)::int as workout_count,
      (select coalesce(round(sum(greatest(extract(epoch from finished_at - started_at), 0))), 0) from qualifying)::float8 as duration_seconds,
      (
        select coalesce(sum(coalesce(${roundedForRead(workoutExerciseSets.weightCompleted)}, 0) * ${workoutExerciseSets.repsCompleted}), 0)
        from ${workoutExerciseSets}
        join ${workoutExercises}
          on ${workoutExercises.id} = ${workoutExerciseSets.workoutExerciseId}
        where ${workoutExercises.workoutId} in (select id from qualifying)
      )::float8 as volume
  `);

  return {
    duration_seconds: Number(row.duration_seconds),
    volume: Number(row.volume),
    weight_unit: units?.weight ?? "kg",
    workout_count: Number(row.workout_count),
  };
};
