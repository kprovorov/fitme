import type { Transaction } from "@fitme/db";

import { getExerciseHistory as getHistory } from "./exercise-history";
import type {
  ExerciseHistoryEntry as HistoryEntry,
  ExerciseHistoryQuery,
  ExerciseHistorySet,
} from "./exercise-history";

/**
 * An Exercise's history (`./exercise-history`) as it was answered before ADR
 * 0036, each entry flat with its Workout Session's fields, for the apps that
 * haven't moved yet. It only translates names, holds no logic of its own, and
 * goes once every app calls `./exercise-history`.
 */

export type {
  ExerciseHistoryQuery,
  ExerciseHistorySet,
} from "./exercise-history";

/** One time the Exercise appeared in one of the User's Workout Sessions. */
export interface ExerciseHistoryEntry {
  finished_at: string | null;
  plan: { id: string; name: string | null } | null;
  /** The Routine its Workout Session was started from, `null` once it's gone. */
  routine: { id: string; name: string } | null;
  session_exercise_id: string;
  session_id: string;
  /** Only sets with logged reps, by `order`. */
  sets: ExerciseHistorySet[];
  started_at: string;
}

export interface ExerciseHistoryPage {
  entries: ExerciseHistoryEntry[];
  /** How many entries match, across every page. */
  total: number;
}

/** The keys keep their old order: MCP serialises an entry as it is. */
const inOldNames = ({
  id,
  plan,
  routine,
  sets,
  workout,
}: HistoryEntry): ExerciseHistoryEntry => ({
  finished_at: workout.finished_at,
  session_exercise_id: id,
  session_id: workout.id,
  started_at: workout.started_at,
  plan,
  routine,
  sets,
});

export const getExerciseHistory = async (
  tx: Transaction,
  userId: string,
  query: ExerciseHistoryQuery
): Promise<ExerciseHistoryPage> => {
  const { entries, total } = await getHistory(tx, userId, query);

  return { entries: entries.map(inOldNames), total };
};
