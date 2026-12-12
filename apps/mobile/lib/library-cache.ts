import { appLanguages } from "@fitme/core";
import type { AppLanguage } from "@fitme/core";
import { z } from "zod";

import type { Exercise, ExerciseSummary } from "~/lib/exercises";
import { storage } from "~/lib/mmkv";

// The Exercises the app has resolved, kept in MMKV so they show offline and
// right after a restart. Library content is the same for every User, so it
// isn't kept per User, but it is kept per App language
// (`exercises.<language>.summary.<slug>` and `exercises.<language>.detail.<slug>`),
// so each language shows its own copy. Each entry is kept under the
// Exercise's slug and carries when it was saved, so a query starting from it
// knows whether it's stale. An older build kept a replaced slug's replacement
// under the old slug: a copy whose slug isn't the one it's kept under counts
// as none, so an old slug never opens another Exercise, offline included.

const summaryStorageKey = (language: AppLanguage, slug: string) =>
  `exercises.${language}.summary.${slug}`;

const exerciseStorageKey = (language: AppLanguage, slug: string) =>
  `exercises.${language}.detail.${slug}`;

export interface CachedEntry<T> {
  savedAt: number;
  value: T;
}

// Lists and Difficulty as plain strings: an id a later Library added (which
// this build shows as itself) mustn't cost the copy its whole Screen offline.
const summarySchema = z.object({
  difficulty: z.string(),
  equipment: z.array(z.string()),
  movement_patterns: z.array(z.string()),
  muscle_groups: z.array(z.string()),
  name: z.string(),
  secondary_muscle_groups: z.array(z.string()),
  slug: z.string(),
  thumbnail_url: z.string(),
  video_url: z.string(),
});

const exerciseSchema = summarySchema.extend({
  benefits: z.array(z.string()),
  common_mistakes: z.array(z.string()),
  long_description: z.string(),
  short_description: z.string(),
  steps: z.array(z.string()),
});

const isSummary = (value: unknown): value is ExerciseSummary =>
  summarySchema.safeParse(value).success;

const isExercise = (value: unknown): value is Exercise =>
  exerciseSchema.safeParse(value).success;

const savedAtSchema = z.union([
  z.number(),
  z.literal(Number.POSITIVE_INFINITY),
  z.literal(Number.NEGATIVE_INFINITY),
]);

/** The entry under `key`; an unreadable or malformed value counts as none. */
const read = <T>(
  key: string,
  isValue: (value: unknown) => value is T
): CachedEntry<T> | undefined => {
  const raw = storage.getString(key);

  if (!raw) {
    return;
  }

  let entry: unknown;

  try {
    entry = JSON.parse(raw);
  } catch {
    return;
  }

  const parsed = z
    .object({ savedAt: savedAtSchema, value: z.custom<T>(isValue) })
    .safeParse(entry);

  if (parsed.success) {
    return { savedAt: parsed.data.savedAt, value: parsed.data.value };
  }
};

const write = <T>(key: string, value: T, savedAt: number) => {
  storage.set(key, JSON.stringify({ savedAt, value }));
};

/** The entry, unless it holds an Exercise under another slug than `slug`. */
const ownEntry = <T extends { slug: string }>(
  entry: CachedEntry<T> | undefined,
  slug: string
) => (entry?.value.slug === slug ? entry : undefined);

/** The summary kept for `slug`, in `language`. */
export const readCachedSummary = (language: AppLanguage, slug: string) =>
  ownEntry(read(summaryStorageKey(language, slug), isSummary), slug);

/** The Exercise in full kept for `slug`, in `language`. */
export const readCachedExercise = (language: AppLanguage, slug: string) =>
  ownEntry(read(exerciseStorageKey(language, slug), isExercise), slug);

const summaryOf = ({
  difficulty,
  equipment: needed,
  movement_patterns,
  muscle_groups,
  name,
  secondary_muscle_groups,
  slug,
  thumbnail_url,
  video_url,
}: ExerciseSummary): ExerciseSummary => ({
  difficulty,
  equipment: needed,
  movement_patterns,
  muscle_groups,
  name,
  secondary_muscle_groups,
  slug,
  thumbnail_url,
  video_url,
});

/** Keeps `exercise`'s summary under its slug. */
export const writeCachedSummary = (
  language: AppLanguage,
  exercise: ExerciseSummary,
  { savedAt = Date.now() } = {}
) => {
  write(
    summaryStorageKey(language, exercise.slug),
    summaryOf(exercise),
    savedAt
  );
};

/** Keeps the Exercise in full, and its summary for the rows that show it, under its slug. */
export const writeCachedExercise = (
  language: AppLanguage,
  exercise: Exercise,
  { savedAt = Date.now() } = {}
) => {
  const {
    benefits,
    common_mistakes,
    long_description,
    short_description,
    steps,
  } = exercise;

  write(
    exerciseStorageKey(language, exercise.slug),
    {
      ...summaryOf(exercise),
      benefits,
      common_mistakes,
      long_description,
      short_description,
      steps,
    },
    savedAt
  );

  writeCachedSummary(language, exercise, { savedAt });
};

/** Forgets a slug the Library no longer has, in every App language. */
export const removeCachedExercise = (slug: string) => {
  for (const language of appLanguages) {
    storage.remove(summaryStorageKey(language, slug));
    storage.remove(exerciseStorageKey(language, slug));
  }
};
