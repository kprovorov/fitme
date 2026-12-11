import type { MuscleGroup } from "@fitme/core/models";
import type { LibraryBundle } from "@fitme/library-bundle";
import { createLibrary } from "@fitme/library-bundle/library";

import { withRetryInterval } from "../exercise-library.js";

/** The Supabase project the test Library's media URLs are on. */
export const TEST_SUPABASE_URL = "https://project.supabase.co";

const OID = "a".repeat(64);

const text = (name: string) => ({
  benefits: [`${name} benefit`],
  common_mistakes: [`${name} mistake`],
  long_description: `${name}, at length.`,
  name,
  short_description: `${name}, briefly.`,
  steps: [`${name} step one`, `${name} step two`],
  tags: [`${name} tag`],
  use_cases: [`${name} use case`],
});

const media = {
  thumbnail: { extension: "webp", oid: OID },
  video: { extension: "mp4", oid: OID },
} as const;

/**
 * Three made-up Exercises: a bench press and a squat in English and
 * Ukrainian, and a plank in English only.
 */
export const TEST_EXERCISE_BUNDLE: LibraryBundle = {
  exercises: [
    {
      aliases: ["Flat press"],
      difficulty: "intermediate",
      equipment: ["bench", "barbell"],
      locales: {
        en: text("Bench press"),
        uk: text("Жим лежачи"),
      },
      movement_patterns: ["push"],
      muscle_groups: ["chest"],
      secondary_muscle_groups: ["triceps", "shoulders"],
      slug: "barbell-bench-press",
      ...media,
    },
    {
      aliases: [],
      difficulty: "beginner",
      equipment: ["kettlebell"],
      locales: {
        en: text("Goblet squat"),
        uk: text("Присідання з гирею"),
      },
      movement_patterns: ["squat"],
      muscle_groups: ["quadriceps", "glutes"],
      secondary_muscle_groups: ["core"],
      slug: "goblet-squat",
      ...media,
    },
    {
      aliases: [],
      difficulty: "beginner",
      equipment: ["bodyweight"],
      locales: { en: text("Plank") },
      movement_patterns: ["core"],
      muscle_groups: ["core"],
      secondary_muscle_groups: ["shoulders"],
      slug: "plank",
      ...media,
    },
  ],
  version: 2,
};

/** A made-up Exercise the test bundle can carry, by slug, training `muscleGroups` (quadriceps unless told otherwise). */
export const bundleExercise = (
  slug: string,
  muscleGroups: readonly MuscleGroup[] = ["quadriceps"]
): LibraryBundle["exercises"][number] => ({
  aliases: [],
  difficulty: "beginner",
  equipment: ["bodyweight"],
  locales: { en: text(slug) },
  movement_patterns: ["squat"],
  muscle_groups: [...muscleGroups],
  secondary_muscle_groups: [],
  slug,
  ...media,
});

/**
 * `TEST_EXERCISE_BUNDLE` with `exercises` added (one with a slug already in
 * it replaces the fixture's): the bundle a write test's slugs are checked
 * against.
 */
export const bundleWith = (
  exercises: readonly LibraryBundle["exercises"][number][]
): LibraryBundle => {
  const given = new Set(exercises.map((exercise) => exercise.slug));

  return {
    ...TEST_EXERCISE_BUNDLE,
    exercises: [
      ...TEST_EXERCISE_BUNDLE.exercises.filter(
        (exercise) => !given.has(exercise.slug)
      ),
      ...exercises,
    ],
  };
};

/** How a test's new Library loads its bundle. */
export type ExerciseLibraryLoads = "ok" | "fail";

/** The error a failing test bundle load rejects with. */
export const exerciseLibraryOutage = () => new Error("Blob is unavailable");

/**
 * The new Library over `bundle` as the app wraps it (a failed load waits a
 * minute before the next), on a clock tests move through `clock.now`; its
 * loads counted, every one failing with `loading: "fail"`.
 */
export const testExerciseLibrary = ({
  bundle = TEST_EXERCISE_BUNDLE,
  loading = "ok",
  reportError,
}: {
  bundle?: LibraryBundle;
  loading?: ExerciseLibraryLoads;
  reportError: (error: Error) => Promise<void>;
}) => {
  const clock = { now: 0 };
  const state = { loads: 0, outage: exerciseLibraryOutage() };

  const loaded = createLibrary({
    load: () => {
      state.loads += 1;

      return loading === "fail"
        ? Promise.reject(state.outage)
        : Promise.resolve(bundle);
    },
    reportError,
    supabaseUrl: TEST_SUPABASE_URL,
  });

  const library = withRetryInterval(loaded, { now: () => clock.now });

  return { clock, library, state };
};
