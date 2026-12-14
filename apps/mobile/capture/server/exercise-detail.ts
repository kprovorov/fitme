/**
 * The Exercise detail Scenes (`scenes/exercise-*.ts`): one Exercise's detail
 * screen from the pinned snapshot of the real Library, in the capture's App
 * language, at its initial scroll position with the guide closed and no
 * Exercise note, its clip held at a frame of its own. Outside `scenes/`,
 * since every module there is a Scene.
 */
import { isAppLanguage } from "@fitme/core";
import { createI18n } from "@fitme/i18n";
import { LibraryBundle } from "@fitme/library-bundle";

import { CLIP_FRAMES_PER_SECOND } from "../contract";
import { athleteContentSchema, startAthlete } from "./athlete";
import { SceneUnavailableError } from "./scene";
import type { CaptureScene, ExpectedElement } from "./scene";

/** The Library's objects (its videos), on Supabase's storage endpoint. */
const OBJECT_PATH = "/storage/v1/object/public/library";

/** An Exercise's clip's path on the fixture server, as the app asks for it. */
export const clipPath = (
  slug: string,
  { extension, oid }: { readonly extension: string; readonly oid: string }
) => `${OBJECT_PATH}/${slug}/${oid}.${extension}`;

/**
 * Where to hold a clip to show its frame `frame` (from 0): the middle of
 * that frame, so neither rounding nor the frame's edge picks its neighbour.
 */
export const clipFrame = (frame: number) =>
  (frame + 0.5) / CLIP_FRAMES_PER_SECOND;

/** The element the clip is drawn in (`exercise.spoken.clip`). */
export const CLIP_ELEMENT = "clip";

// i18next reads these inside a key as nesting and namespace separators.
const KEY_SEPARATORS = /[.:]/u;

interface ExerciseDetailScene {
  /** The Scene's id: `exercise-<slug>`, the run plan's (`selection.json`). */
  readonly id: string;
  readonly slug: string;
  /** Where its clip is held: a frame of its own, `clipFrame(n)`. */
  readonly videoSeconds: number;
}

/**
 * An Exercise detail Scene. It refuses to start, rather than substitute
 * anything, when the snapshot hasn't got the Exercise, its text in the App
 * language (an English fallback would pass for a translation), a short
 * description or its clip.
 */
export const exerciseDetailScene = ({
  id,
  slug,
  videoSeconds,
}: ExerciseDetailScene): CaptureScene => ({
  id,
  prepare: ({ backend, capture, content, library, origin, serveLibrary }) => {
    if (capture === null) {
      throw new SceneUnavailableError(`the Scene "${id}" needs a capture`);
    }

    const { appLanguage } = capture;

    if (!isAppLanguage(appLanguage)) {
      throw new SceneUnavailableError(`no App language "${appLanguage}"`);
    }

    const snapshot = library();
    const bundle = LibraryBundle.safeParse(snapshot.bundle);

    const exercise = bundle.success
      ? bundle.data.exercises.find((item) => item.slug === slug)
      : undefined;

    if (exercise === undefined) {
      throw new SceneUnavailableError(`the Library snapshot has no ${slug}`);
    }

    const text = exercise.locales[appLanguage];
    const name = text?.name.trim() ?? "";
    const description = text?.short_description.trim() ?? "";

    if (name === "" || description === "") {
      throw new SceneUnavailableError(
        `the Library snapshot has no ${appLanguage} text for ${slug}`
      );
    }

    const videoPath = clipPath(slug, exercise.video);

    if (snapshot.lookup(videoPath) === null) {
      throw new SceneUnavailableError(
        `the Library snapshot has no clip for ${slug}`
      );
    }

    const athlete = startAthlete(athleteContentSchema.parse(content()), {
      backend,
      origin,
      route: `/exercises/${slug}`,
    });

    const { t } = createI18n(appLanguage);

    // As the badges word them (`components/exercises/exercise-badges.tsx`).
    // SAFETY: a fixed section of the catalogs, an id with a separator shown
    // as itself, and an id they lack shown as itself.
    const choice = (key: string, value: string) =>
      KEY_SEPARATORS.test(value)
        ? value
        : t(`${key}.${value}` as never, { defaultValue: value });

    const badges: ExpectedElement[] = [
      ...exercise.equipment.map((item) => ({
        id: `equipment-${item}`,
        label: t("exercise.spoken.equipment", {
          equipment: choice("choices.equipment", item),
        }),
        media: null,
      })),
      {
        id: `difficulty-${exercise.difficulty}`,
        label: t("exercise.spoken.difficulty", {
          difficulty: choice("exercise.difficulty", exercise.difficulty),
        }),
        media: null,
      },
      ...exercise.movement_patterns.map((pattern) => ({
        id: `movement-pattern-${pattern}`,
        label: t("exercise.spoken.movementPattern", {
          movementPattern: choice("choices.movementPattern", pattern),
        }),
        media: null,
      })),
    ];

    serveLibrary(snapshot);

    return {
      expect: {
        list: null,
        video: {
          element: CLIP_ELEMENT,
          path: videoPath,
          seconds: videoSeconds,
        },
        visible: [
          {
            id: CLIP_ELEMENT,
            label: t("exercise.spoken.clip", { name }),
            media: null,
          },
          { id: "name", label: name, media: null },
          ...badges,
          { id: "short-description", label: description, media: null },
          // Add Note, which shows only while the Exercise has no note.
          {
            id: "add-note",
            label: t("notes.spoken.add", { exercise: name }),
            media: null,
          },
        ],
      },
      media: athlete.media,
      startup: { ...athlete.startup, media: { videoSeconds } },
    };
  },
});
