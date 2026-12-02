/// <reference lib="es2023.array" />

import type { LegacyMuscleGroup } from "./models";

/** A Library Cover the picker can choose. */
export interface CoverOption {
  id: string;
  muscleGroups: readonly LegacyMuscleGroup[];
}

/** A Routine to cover: its Exercises' muscle groups, in Exercise order. */
export interface CoverRoutine {
  exercises: readonly { muscleGroups: readonly LegacyMuscleGroup[] }[];
}

/** Deprecated: the old name of `CoverRoutine` (ADR 0029), until every caller has moved. */
export type CoverWorkout = CoverRoutine;

interface PickCoversOptions {
  covers: readonly CoverOption[];
  /** A number in [0, 1), like `Math.random` (the default). */
  random?: () => number;
  /** Cover ids the Plan's other Routines already use, repeats counted. */
  usedCoverIds?: readonly string[];
}

/**
 * The Routines to cover go in `routines`; `workouts` is their old name
 * (ADR 0029), taken until every caller has moved. One or the other, never both.
 */
export type PickCoversInput = PickCoversOptions &
  (
    | { routines: readonly CoverRoutine[]; workouts?: never }
    | {
        routines?: never;

        /** Deprecated: the old name of `routines` (ADR 0029), until every caller has moved. */
        workouts: readonly CoverRoutine[];
      }
  );

/**
 * The Routine's muscle groups, most-trained first: each counts once per
 * Exercise training it, and a tie goes to the group met first. The Cover
 * picker matches on it.
 */
export const rankMuscleGroups = (
  routine: CoverRoutine
): LegacyMuscleGroup[] => {
  const counts = new Map<LegacyMuscleGroup, number>();

  for (const exercise of routine.exercises) {
    for (const group of new Set(exercise.muscleGroups)) {
      counts.set(group, (counts.get(group) ?? 0) + 1);
    }
  }

  // Map keeps insertion order and the sort is stable, so ties stay first-met.
  return [...counts.entries()]
    .toSorted(([, a], [, b]) => b - a)
    .map(([group]) => group);
};

/** The Routines an input names, under whichever name it used. */
const routinesOf = (input: PickCoversInput): readonly CoverRoutine[] => {
  const { routines, workouts } = input;

  if (routines !== undefined && workouts !== undefined) {
    throw new Error("pickCovers takes `routines` or `workouts`, not both");
  }

  const named = routines ?? workouts;

  if (named === undefined) {
    throw new Error("pickCovers needs `routines` or `workouts`");
  }

  return named;
};

/** `items` must not be empty; a `random` outside [0, 1) is clamped into it. */
const pickAtRandom = <T>(items: readonly T[], random: () => number): T => {
  const index = Math.floor(random() * items.length);

  const inRange = Number.isNaN(index)
    ? 0
    : Math.min(Math.max(index, 0), items.length - 1);

  return items[inRange];
};

/**
 * Picks a Cover for each Routine of a Plan (ADR 0014), in order: one Cover id
 * per Routine, or `null` for each when the Library has no Covers.
 *
 * Only the Covers the Plan uses least (counting `usedCoverIds` and the picks
 * made so far in this call) are candidates, so the Routines stay on different
 * Covers while there are enough, and reuse the least-used ones after that.
 * Among those it takes the Covers tagged with the Routine's most-trained
 * muscle group, then the next group, then any, and picks one at random.
 */
export const pickCovers = (input: PickCoversInput): (string | null)[] => {
  const { covers, random = Math.random, usedCoverIds = [] } = input;
  const routines = routinesOf(input);

  // A repeated id counts once, so it's never likelier to be picked.
  const options = [
    ...new Map(covers.map((option) => [option.id, option])).values(),
  ];

  if (options.length === 0) {
    return routines.map(() => null);
  }

  const uses = new Map(options.map((option) => [option.id, 0]));

  for (const id of usedCoverIds) {
    const count = uses.get(id);

    if (count !== undefined) {
      uses.set(id, count + 1);
    }
  }

  const usesOf = (option: CoverOption) => uses.get(option.id) ?? 0;

  return routines.map((routine) => {
    let fewestUses = Number.POSITIVE_INFINITY;

    for (const option of options) {
      fewestUses = Math.min(fewestUses, usesOf(option));
    }

    const leastUsed = options.filter((option) => usesOf(option) === fewestUses);

    const tiers = [
      ...rankMuscleGroups(routine).map((group) =>
        leastUsed.filter((option) => option.muscleGroups.includes(group))
      ),
      leastUsed,
    ];

    const candidates = tiers.find((tier) => tier.length > 0) ?? leastUsed;
    const picked = pickAtRandom(candidates, random);
    uses.set(picked.id, usesOf(picked) + 1);

    return picked.id;
  });
};
