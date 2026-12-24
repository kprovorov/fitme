import type { MuscleGroup, TrainedExercise } from "@fitme/core";
import { muscleGroups } from "@fitme/core";

import type { ShownExercise } from "~/hooks/queries/library";

/** What the ranking reads of an Exercise: its primary Muscle groups. */
type MuscleGroupsBySlug = Readonly<
  Record<string, Pick<ShownExercise, "muscle_groups"> | undefined>
>;

/** A Muscle group with the sets that work it. */
export interface TrainedMuscleGroup {
  group: MuscleGroup;
  setCount: number;
}

/**
 * Muscle groups from Exercises and their set counts: each Exercise's sets
 * added to every one of its **primary** Muscle groups, as the Library names
 * them (a slug never resolved, or one the Library doesn't have, counts toward
 * none). Most sets first, ties in core's `muscleGroups` order. This week's
 * trained Exercises give the Muscles Trained card's groups.
 */
export const trainedMuscleGroupsOf = (
  trainedExercises: readonly TrainedExercise[],
  shownBySlug: MuscleGroupsBySlug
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

/**
 * A Routine's planned Muscle groups: `trainedMuscleGroupsOf`'s ranking over
 * its Exercises, each counted by its planned sets.
 */
export const plannedMuscleGroupsOf = (
  exercises: readonly {
    exercise_slug: string;
    sets: readonly unknown[];
  }[],
  shownBySlug: MuscleGroupsBySlug
): TrainedMuscleGroup[] =>
  trainedMuscleGroupsOf(
    exercises.map(({ exercise_slug, sets }) => ({
      exercise_slug,
      set_count: sets.length,
    })),
    shownBySlug
  );
