import { isAppLanguage } from "@fitme/core";
import { createI18n } from "@fitme/i18n";
import { z } from "zod";

import { athleteContentSchema, startAthlete } from "../athlete";
import { SceneUnavailableError } from "../scene";
import type { CaptureScene } from "../scene";
import { snapshotExercises } from "../snapshot-exercises";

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

    const page = manifest.success
      ? manifest.data.firstPages[appLanguage]
      : undefined;

    if (page === undefined) {
      throw new SceneUnavailableError(
        `the Library snapshot has no first page in ${appLanguage}`
      );
    }

    const exerciseElement = snapshotExercises(snapshot, appLanguage);
    const rows = page.slugs.map((slug) => exerciseElement(slug).element);

    const athlete = startAthlete(athleteContentSchema.parse(content()), {
      backend,
      origin,
      route: "/library",
    });

    const i18n = createI18n(appLanguage);

    serveLibrary(snapshot);

    return {
      ...athlete,
      expect: {
        list: { items: rows, required: LIBRARY_REQUIRED_ROWS },
        video: null,
        visible: [{ id: "title", label: i18n.t("tabs.library"), media: null }],
      },
    };
  },
};
