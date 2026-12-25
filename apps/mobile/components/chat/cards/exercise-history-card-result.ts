import { recordResult } from "@fitme/core/personal-records";
import { z } from "zod";

export const EXERCISE_HISTORY_CARD = "arnold-exercise-history-card";
export const EXERCISE_HISTORY_EMPTY = "arnold-exercise-history-empty";
export const EXERCISE_HISTORY_RECORD = "arnold-exercise-history-record";
export const EXERCISE_HISTORY_ENTRY = "arnold-exercise-history-entry";

const Result = z.object({ reps: z.number(), weight: z.number() });

const HistorySet = z.object({
  /** `null` for a set never logged: it isn't drawn. */
  reps_completed: z.number().nullable(),
  /** `null` for a bodyweight set, which logs no weight. */
  weight_completed: z.number().nullable(),
});

const HistoryWorkout = z.object({
  // A date it can't read would throw where the card formats it.
  started_at: z.string().refine((value) => !Number.isNaN(Date.parse(value))),
});

const entryFields = { id: z.string(), sets: z.array(HistorySet) };

/**
 * One Workout's sets of the Exercise. An answer from before the app announced
 * `workout` holds the Workout under `session` (ADR 0036), read here as the
 * same entry, so the card knows one name.
 */
const HistoryEntry = z.union([
  z.object({ ...entryFields, workout: HistoryWorkout }),
  z
    .object({ ...entryFields, session: HistoryWorkout })
    .transform(({ session, ...entry }) => ({ ...entry, workout: session })),
]);

/**
 * What `show_exercise_history` answers (`readExerciseHistory` in
 * `apps/arnold`): the User's most recent Workouts with one Exercise, newest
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
 * An entry's best set: by the Personal record's own rule (`recordResult`,
 * ADR 0015), the highest weight with the most reps at it, so an entry's line
 * and the record row read the same way. With no positive weight it's the
 * most reps of its bodyweight sets (a weight of 0, or none logged) as a
 * bodyweight result (`weight` 0); `null` with no positive-rep set at all.
 */
export const bestSetOf = (
  entry: ShownHistoryEntry
): ShownHistoryResult | null => {
  const weighed = recordResult(entry.sets);

  if (weighed && weighed.weight > 0) {
    return weighed;
  }

  let reps = 0;

  for (const set of entry.sets) {
    if (!set.weight_completed) {
      reps = Math.max(reps, set.reps_completed ?? 0);
    }
  }

  return reps > 0 ? { reps, weight: 0 } : null;
};

/** The sets an entry logged, the ones counted in its "3 sets". */
export const loggedSetsOf = (entry: ShownHistoryEntry) =>
  entry.sets.filter((set) => set.reps_completed !== null);
