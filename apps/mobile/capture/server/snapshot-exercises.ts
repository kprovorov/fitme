/**
 * The pinned Library snapshot's Exercises as a Scene expects them on screen:
 * each by its name in the capture's App language, with the thumbnail it
 * shows.
 */
import type { AppLanguage } from "@fitme/core";
import { LibraryBundle } from "@fitme/library-bundle";

import { SceneUnavailableError } from "./scene";
import type { ExpectedElement, LibrarySnapshot } from "./scene";

/** The Library's thumbnails, on Supabase's image render endpoint. */
const THUMBNAIL_PATH = "/storage/v1/render/image/public/library";

/**
 * Reads the snapshot's bundle and answers the element showing an Exercise by
 * its slug: its name in `appLanguage` (never an English fallback, which would
 * leave the capture in two languages) and its thumbnail's path, with the test
 * id it must have, if any. An Exercise the snapshot hasn't got, or has with no
 * name in the language, can't be shown, so the Scene can't start.
 */
export const snapshotExercises = (
  snapshot: LibrarySnapshot,
  appLanguage: AppLanguage
) => {
  const bundle = LibraryBundle.safeParse(snapshot.bundle);

  if (!bundle.success) {
    throw new SceneUnavailableError(
      "the Library snapshot's bundle is malformed"
    );
  }

  const exercises = new Map(
    bundle.data.exercises.map((exercise) => [exercise.slug, exercise])
  );

  return (slug: string, testId?: string): ExpectedElement => {
    const exercise = exercises.get(slug);
    const text = exercise?.locales[appLanguage];

    if (exercise === undefined || text === undefined) {
      throw new SceneUnavailableError(
        `the Library snapshot has no ${appLanguage} name for ${slug}`
      );
    }

    const { extension, oid } = exercise.thumbnail;

    const element: ExpectedElement = {
      id: slug,
      label: text.name.trim(),
      media: `${THUMBNAIL_PATH}/${slug}/${oid}.${extension}`,
    };

    return testId === undefined ? element : { ...element, testId };
  };
};
