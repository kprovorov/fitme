import type { KnownSlug } from "@fitme/library-bundle/in-memory-library";

import type { LibraryV2 } from "./exercise-library.js";

/** What the new Library says about a write's Exercise slugs. */
export type SlugCheck =
  | { exercises: KnownSlug[]; status: "known" }
  | { slugs: string[]; status: "unknown" }
  | { status: "unavailable" };

/** A check the write can't go ahead on. */
type RefusedCheck = Exclude<SlugCheck, { status: "known" }>;

/**
 * Checks every slug a write carries against the new Library (ADR 0022),
 * before the services open their transaction: a slug it has, or an old one
 * its `replaced_slugs` map still resolves, is known, and the slug as sent is
 * what gets stored. With no Library (its load failed, which it reported) the
 * answer is `unavailable`, so the write never goes ahead with unchecked
 * Exercises. Known slugs answer what they stand for, with the Exercise's
 * primary muscle groups.
 */
export const checkExerciseSlugs = async ({
  library,
  slugs,
}: {
  library: LibraryV2;
  slugs: readonly string[];
}): Promise<SlugCheck> => {
  const answer = await library.get();

  if (answer.status === "unavailable") {
    return answer;
  }

  const { known, unknown } = answer.library.checkSlugs(slugs);

  return unknown.length > 0
    ? { slugs: unknown, status: "unknown" }
    : { exercises: known, status: "known" };
};

/** The error a write answers when the Library refused it or couldn't be loaded. */
const refusalOf = (check: RefusedCheck) => {
  switch (check.status) {
    case "unavailable": {
      return {
        body: {
          error: {
            code: "library_unavailable",
            message:
              "The Library is unavailable, so the Exercises couldn't be checked; try again",
          },
        },
        status: 503 as const,
      };
    }

    case "unknown": {
      return {
        body: {
          error: {
            code: "unknown_exercises",
            message: `Unknown exercise_slug(s): ${check.slugs.join(", ")}`,
          },
        },
        status: 400 as const,
      };
    }
  }
};

/** The error a write answers when its Exercise slugs aren't all known, or `null` when they are. */
export const slugRefusal = (check: SlugCheck) =>
  check.status === "known" ? null : refusalOf(check);
