import { z } from "zod";

export const EXERCISE_HISTORY_CARD = "arnold-exercise-history-card";
export const EXERCISE_HISTORY_EMPTY = "arnold-exercise-history-empty";
export const EXERCISE_HISTORY_RECORD = "arnold-exercise-history-record";
export const EXERCISE_HISTORY_ENTRY = "arnold-exercise-history-entry";

const Result = z.object({ reps: z.number(), weight: z.number() });

const HistorySet = z.object({
  id: z.string(),
  order: z.number(),
  /** `null` for a set never logged: it isn't drawn. */
  reps_completed: z.number().nullable(),
  /** `null` for a bodyweight set, which logs no weight. */
  weight_completed: z.number().nullable(),
});

const HistoryEntry = z.object({
  id: z.string(),
  session: z.object({ started_at: z.string() }),
  sets: z.array(HistorySet),
});

/**
 * What `show_exercise_history` answers (`readExerciseHistory` in
 * `apps/arnold`): the User's most recent sessions of one Exercise, newest
 * first, and their best result, every weight in `weight_unit`. Fields the
 * card doesn't draw are left out, so a newer Arnold adding one still draws.
 */
const ShownExerciseHistorySchema = z.object({
  best_result: Result.nullable(),
  entries: z.array(HistoryEntry),
  exercise_slug: z.string().min(1),
  name: z.string(),
  weight_unit: z.enum(["kg", "lbs"]),
});

export type ShownExerciseHistory = z.infer<typeof ShownExerciseHistorySchema>;

export type ShownHistoryEntry = z.infer<typeof HistoryEntry>;

export type ShownHistoryResult = z.infer<typeof Result>;

/**
 * The history a `show_exercise_history` result carries, or `null` when the
 * result isn't one this build can read (a malformed result, or a shape from
 * a newer Arnold), which draws no card.
 */
export const shownExerciseHistory = (
  result: unknown
): ShownExerciseHistory | null => {
  const parsed = ShownExerciseHistorySchema.safeParse(result);

  return parsed.success ? parsed.data : null;
};

/**
 * An entry's best set, by the Personal record's rule (ADR 0015): the highest
 * weight with the most reps at it, a set counting with positive reps and a
 * weight. With no weighed set (bodyweight, which logs none), the most reps as
 * a bodyweight result (`weight` 0); `null` with no positive-rep set at all.
 */
export const bestSetOf = (
  entry: ShownHistoryEntry
): ShownHistoryResult | null => {
  let best: ShownHistoryResult | null = null;

  for (const { reps_completed: reps, weight_completed: weight } of entry.sets) {
    if (reps === null || reps <= 0) {
      continue;
    }

    const candidate = { reps, weight: weight ?? 0 };

    if (
      best === null ||
      candidate.weight > best.weight ||
      (candidate.weight === best.weight && candidate.reps > best.reps)
    ) {
      best = candidate;
    }
  }

  return best;
};

/** The sets an entry logged, the ones counted in its "3 sets". */
export const loggedSetsOf = (entry: ShownHistoryEntry) =>
  entry.sets.filter((set) => set.reps_completed !== null);
