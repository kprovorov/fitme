import { isAppLanguage } from "@fitme/core";
import { createI18n } from "@fitme/i18n";
import { LibraryBundle } from "@fitme/library-bundle";
import { z } from "zod";

import { FAKE_USER_ID } from "../../../test-utils/fake-identity";
import { solidPng } from "../png";
import { SceneUnavailableError } from "../scene";
import type { CaptureScene, ExpectedElement } from "../scene";

/** The athlete's Profile photo, served at `/capture/media/<name>`. */
const PROFILE_PHOTO = "profile-photo.png";

/** The Library's thumbnails, on Supabase's image render endpoint. */
const THUMBNAIL_PATH = "/storage/v1/render/image/public/library";

/**
 * How many of the first page's rows must be whole on screen, above the tab
 * bar at the default text size: those the language with the longest names
 * still shows, a row wrapping a long name onto two lines.
 */
export const LIBRARY_REQUIRED_ROWS = 5;

/** The snapshot's manifest: each App language's first Library page. */
const manifestSchema = z.object({
  firstPages: z.record(
    z.string(),
    z.object({ slugs: z.array(z.string()).min(1) })
  ),
});

/** What the Scene reads of its content: the athlete and the capture's day. */
const contentSchema = z.object({
  athlete: z.object({
    email: z.email(),
    first_name: z.string().min(1),
    last_name: z.string().min(1),
  }),
  capturedAt: z.iso.datetime(),
  profile: z.object({
    age: z.int(),
    gender: z.string(),
    height: z.number(),
    measurement_system: z.string(),
    weight: z.number(),
  }),
});

/**
 * The Library Scene: the Library tab at the top of its unfiltered list, no
 * search, in the capture's App language, over the pinned snapshot of the
 * real Library. Its rows are that language's first page as the whole index
 * sorts it, so the first Exercises differ between languages.
 */
export const scene: CaptureScene = {
  id: "library",
  prepare: ({ backend, capture, content, library, origin, serveLibrary }) => {
    if (capture === null) {
      throw new SceneUnavailableError('the Scene "library" needs a capture');
    }

    const { appLanguage } = capture;

    if (!isAppLanguage(appLanguage)) {
      throw new SceneUnavailableError(`no App language "${appLanguage}"`);
    }

    const snapshot = library();
    const manifest = manifestSchema.safeParse(snapshot.manifest);
    const bundle = LibraryBundle.safeParse(snapshot.bundle);

    const page = manifest.success
      ? manifest.data.firstPages[appLanguage]
      : undefined;

    if (!bundle.success || page === undefined) {
      throw new SceneUnavailableError(
        `the Library snapshot has no first page in ${appLanguage}`
      );
    }

    const exercises = new Map(
      bundle.data.exercises.map((exercise) => [exercise.slug, exercise])
    );

    const rows = page.slugs.map((slug): ExpectedElement => {
      const exercise = exercises.get(slug);
      const text = exercise?.locales[appLanguage];

      if (exercise === undefined || text === undefined) {
        throw new SceneUnavailableError(
          `the Library snapshot has no ${appLanguage} name for ${slug}`
        );
      }

      const { extension, oid } = exercise.thumbnail;

      return {
        id: slug,
        label: text.name.trim(),
        media: `${THUMBNAIL_PATH}/${slug}/${oid}.${extension}`,
      };
    });

    const { athlete, capturedAt, profile } = contentSchema.parse(content());
    const i18n = createI18n(appLanguage);

    backend.seedProfile(FAKE_USER_ID, {
      age: profile.age,
      gender: profile.gender,
      height: profile.height,
      measurement_system: profile.measurement_system,
      weight: profile.weight,
    });
    serveLibrary(snapshot);

    return {
      expect: {
        list: { items: rows, required: LIBRARY_REQUIRED_ROWS },
        visible: [{ id: "title", label: i18n.t("tabs.library"), media: null }],
      },
      media: { [PROFILE_PHOTO]: solidPng(256, 256, [72, 72, 80]) },
      startup: {
        media: { videoSeconds: null },
        now: capturedAt,
        pro: "renewing",
        route: "/library",
        user: {
          createdAt: "2025-03-14T12:00:00.000Z",
          email: athlete.email,
          firstName: athlete.first_name,
          imageUrl: `${origin}/capture/media/${PROFILE_PHOTO}`,
          lastName: athlete.last_name,
        },
      },
    };
  },
};
