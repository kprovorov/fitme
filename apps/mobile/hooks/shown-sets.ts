import { useEffect, useMemo } from "react";

import {
  dropReadAddedSets,
  forgetUnreadRemovedSets,
  useAddedSets,
  useHiddenSets,
  withAddedSetsOf,
} from "~/hooks/added-sets";
import type { WorkoutSessionSet } from "~/hooks/queries/workout-sessions";

/** A row of a Workout Session Exercise's sets table. */
export interface ShownSet {
  /** The set's id, or the added set's while it isn't saved. */
  id: string;
  /**
   * The number it shows: its position, since a removed set leaves a gap in
   * the stored `order` (ADR 0023).
   */
  number: number;
  order: number;
  /** `null` for an added set not logged yet. */
  set: WorkoutSessionSet | null;
}

const NO_SETS: readonly WorkoutSessionSet[] = [];

/**
 * The sets shown for a Workout Session Exercise, numbered by position: the
 * saved ones by their `order`, then the added ones not logged yet (none in a
 * finished Workout Session).
 */
export const useShownSets = (
  exerciseId: string,
  sets: readonly WorkoutSessionSet[] = NO_SETS,
  isReadOnly = false
): ShownSet[] => {
  const addedSets = useAddedSets(exerciseId);
  const hiddenSets = useHiddenSets();

  // Once a read has a logged one, its place and its removal are the read's.
  useEffect(() => {
    if (addedSets.some(({ saved }) => saved)) {
      dropReadAddedSets(exerciseId, new Set(sets.map(({ id }) => id)));
    }
  }, [addedSets, exerciseId, sets]);

  // Once a read no longer has a removed set, the read is what hides it.
  useEffect(() => {
    // No sets given is no read yet, not a read without them.
    if (hiddenSets.size > 0 && sets !== NO_SETS) {
      forgetUnreadRemovedSets(exerciseId, new Set(sets.map(({ id }) => id)));
    }
  }, [exerciseId, hiddenSets, sets]);

  return useMemo(() => {
    const added = isReadOnly ? [] : addedSets;
    const blankIds = new Set<string>();

    for (const { id, saved } of added) {
      if (!saved) {
        blankIds.add(id);
      }
    }

    const rows: ShownSet[] = [];

    for (const set of withAddedSetsOf(sets, added)) {
      // A set being removed, or removed and still in the read, is gone.
      if (!hiddenSets.has(set.id)) {
        rows.push({
          id: set.id,
          number: rows.length + 1,
          order: set.order,
          set: blankIds.has(set.id) ? null : set,
        });
      }
    }

    return rows;
  }, [addedSets, hiddenSets, isReadOnly, sets]);
};

/** Whether the row's set is still to log. */
export const isUnlogged = ({ set }: ShownSet): boolean =>
  (set?.reps_completed ?? null) === null;

/**
 * The first row still to log, or `undefined` with none left. `loggedId` was
 * logged just now, which the rows may not show yet.
 */
export const nextUnloggedSet = (
  rows: readonly ShownSet[],
  loggedId: string
): ShownSet | undefined =>
  rows.find((row) => row.id !== loggedId && isUnlogged(row));
