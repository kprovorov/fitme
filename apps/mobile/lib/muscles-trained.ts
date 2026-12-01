import type { MuscleGroup, TrainedExercise } from "@fitme/core";
import { muscleGroups } from "@fitme/core";

import type { ShownExercise } from "~/hooks/queries/library";

/** A Muscle group trained this week, with the sets that worked it. */
export interface TrainedMuscleGroup {
  group: MuscleGroup;
  setCount: number;
}

/**
 * This week's Muscle groups from its trained Exercises: each Exercise's sets
 * added to every one of its **primary** Muscle groups, as the Library names
 * them (a replaced slug as its replacement; a slug never resolved counts
 * toward none). Most sets first, ties in core's `muscleGroups` order.
 */
export const trainedMuscleGroupsOf = (
  trainedExercises: readonly TrainedExercise[],
  shownBySlug: Readonly<Record<string, ShownExercise | undefined>>
): TrainedMuscleGroup[] => {
  const setCounts = new Map<MuscleGroup, number>();

  for (const { exercise_slug, set_count } of trainedExercises) {
    for (const group of shownBySlug[exercise_slug]?.muscle_groups ?? []) {
      setCounts.set(group, (setCounts.get(group) ?? 0) + set_count);
    }
  }

  return [...setCounts]
    .map(([group, setCount]) => ({ group, setCount }))
    .toSorted(
      (a, b) =>
        b.setCount - a.setCount ||
        muscleGroups.indexOf(a.group) - muscleGroups.indexOf(b.group)
    );
};
