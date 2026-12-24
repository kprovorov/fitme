/**
 * What a Workout needs to count toward training progress: when it
 * started and finished, the reps it completed and the weight × reps it
 * moved, as the Public API's Workout summaries carry them.
 */
export interface ProgressWorkout {
  completed_rep_count: number;
  finished_at: string | null;
  started_at: string;
  volume: number;
}

/**
 * Whether a Workout counts toward progress (monthly totals, Weekly
 * goals): it's finished and at least one set has positive reps. An empty
 * completion stays in History but earns nothing.
 */
export const qualifiesForProgress = (workout: ProgressWorkout): boolean =>
  workout.finished_at !== null && workout.completed_rep_count > 0;

/** A calendar month's training: qualifying Workouts, their time and volume. */
export interface MonthlyTotals {
  /** The full start-to-finish time of every qualifying Workout, summed. */
  elapsedMs: number;
  /** Weight × reps, in the unit the Workouts' volumes are in. */
  volume: number;
  workouts: number;
}

const isSameLocalMonth = (date: Date, other: Date) =>
  date.getFullYear() === other.getFullYear() &&
  date.getMonth() === other.getMonth();

/**
 * The totals of the calendar month `now` falls in, on the device's clock:
 * each qualifying Workout counts wholly toward the month it started in, its
 * elapsed time measured between the two instants (so a daylight-saving
 * change in between doesn't stretch or shrink it).
 */
export const monthlyTotals = (
  workouts: ProgressWorkout[],
  now: Date = new Date()
): MonthlyTotals => {
  let elapsedMs = 0;
  let volume = 0;
  let count = 0;

  for (const workout of workouts) {
    const startedAt = new Date(workout.started_at);

    // `finished_at` again only for the type: a qualifying Workout has one.
    if (
      workout.finished_at === null ||
      !qualifiesForProgress(workout) ||
      !isSameLocalMonth(startedAt, now)
    ) {
      continue;
    }

    count += 1;
    elapsedMs += Math.max(
      0,
      new Date(workout.finished_at).getTime() - startedAt.getTime()
    );
    volume += workout.volume;
  }

  return { elapsedMs, volume: Math.round(volume * 100) / 100, workouts: count };
};
