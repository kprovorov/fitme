/**
 * What the Workout tab Scene's tests prepare it with: a made-up Library
 * snapshot holding its Plan's Exercises under their real slugs.
 */
import { appLanguages, muscleGroups } from "@fitme/core";
import { z } from "zod";

import type { LibrarySnapshot } from "~/capture/server/scene";
import { fakeExercise } from "~/test-utils/fake-exercises";

const planSlugsSchema = z.object({
  plan: z.object({
    routines: z.array(
      z.object({ exercises: z.array(z.object({ exercise_slug: z.string() })) })
    ),
  }),
});

/** The slugs of every Exercise in the content's Plan, in its order. */
export const planSlugsOf = (content: unknown) =>
  planSlugsSchema
    .parse(content)
    .plan.routines.flatMap(({ exercises }) =>
      exercises.map(({ exercise_slug: slug }) => slug)
    );

/** A made-up media oid, one per Exercise. */
const oidOf = (index: number) => index.toString(16).padStart(64, "0");

/** The path of the thumbnail of the `index`th slug's Exercise. */
export const planThumbnail = (slug: string, index: number) =>
  `/storage/v1/render/image/public/library/${slug}/${oidOf(index)}.jpg`;

/**
 * The Exercises, each with a name in every App language, a thumbnail and one
 * primary Muscle group: the first slug's core's first, and so on around.
 */
export const planExercises = (slugs: readonly string[]) =>
  slugs.map((slug, index) =>
    fakeExercise(slug, {
      muscle_groups: [muscleGroups[index % muscleGroups.length] ?? "chest"],
      name: `Example ${slug}`,
      thumbnail: { extension: "jpg", oid: oidOf(index) },
      translations: Object.fromEntries(
        appLanguages
          .filter((language) => language !== "en")
          .map((language) => [language, { name: `${language} ${slug}` }])
      ),
    })
  );

/** The snapshot of those Exercises. */
export const planSnapshot = (slugs: readonly string[]): LibrarySnapshot => ({
  bundle: { exercises: planExercises(slugs), version: 2 },
  lookup: () => null,
  manifest: {},
});
