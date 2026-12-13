import { isAppLanguage } from "@fitme/core";
import { LibraryBundle } from "@fitme/library-bundle";
import type { z } from "zod";

import {
  EXERCISE_CARD,
  shownExerciseSlugs,
} from "../../../components/chat/cards/exercise-card-result";
import { replayConversationSchema } from "../arnold-replay";
import { athleteContentSchema, startAthlete } from "../athlete";
import { SceneUnavailableError } from "../scene";
import type { CaptureScene, ExpectedElement } from "../scene";

/** The Library's thumbnails, on Supabase's image render endpoint. */
const THUMBNAIL_PATH = "/storage/v1/render/image/public/library";

/** The show tool whose result is Arnold's Exercise card. */
const SHOW_EXERCISES = "show_exercises";

/** What the Scene reads of its content: the athlete and the Conversation. */
const contentSchema = athleteContentSchema.extend({
  conversation: replayConversationSchema,
});

/**
 * Arnold suggests a warmup: the User's request, sent through the Arnold
 * screen's own send, Arnold's short reply and one Exercise card per suggested
 * Exercise, each a single card with its thumbnail, name and badges. The
 * Conversation is the Scene content's, in the capture's App language,
 * replayed as eve's events with no model; its Exercises are the pinned
 * Library snapshot's. A result naming several Exercises would draw a list
 * card, so the Scene refuses one, and its expectation asks for single cards
 * only.
 */
export const scene: CaptureScene = {
  id: "arnold-warmup",
  prepare: ({
    backend,
    capture,
    content,
    library,
    origin,
    serveConversation,
    serveLibrary,
  }) => {
    if (capture === null) {
      throw new SceneUnavailableError(
        'the Scene "arnold-warmup" needs a capture'
      );
    }

    const { appLanguage } = capture;

    if (!isAppLanguage(appLanguage)) {
      throw new SceneUnavailableError(`no App language "${appLanguage}"`);
    }

    const parsed = contentSchema.safeParse(content());

    if (!parsed.success) {
      throw new SceneUnavailableError(
        `the Scene "arnold-warmup" has no complete Conversation in ${appLanguage}`
      );
    }

    const { conversation } = parsed.data;

    // One Exercise per result: a result naming two draws a list card.
    const slugs = conversation.toolCalls.map((call) => {
      const [slug, ...more] = shownExerciseSlugs(call.output);

      if (call.toolName !== SHOW_EXERCISES || !slug || more.length > 0) {
        throw new SceneUnavailableError(
          `the Scene "arnold-warmup" needs one Exercise per ${SHOW_EXERCISES} result`
        );
      }

      return slug;
    });

    if (slugs.length === 0 || new Set(slugs).size < slugs.length) {
      throw new SceneUnavailableError(
        'the Scene "arnold-warmup" needs distinct Exercises to show'
      );
    }

    const snapshot = library();
    const bundle = LibraryBundle.safeParse(snapshot.bundle);

    if (!bundle.success) {
      throw new SceneUnavailableError(
        "the Library snapshot's bundle is malformed"
      );
    }

    const exercises = new Map(
      bundle.data.exercises.map((exercise) => [exercise.slug, exercise])
    );

    const cards = slugs.map((slug): ExpectedElement => {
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
        testId: EXERCISE_CARD,
      };
    });

    const athlete = startAthlete(parsed.data, {
      backend,
      origin,
      // The Arnold screen sends it as the User's message, as the planner's
      // hands-over do: the real send, with no keyboard on screen.
      route: `/arnold?initialMessage=${encodeURIComponent(conversation.userMessage)}`,
    });

    serveLibrary(snapshot);
    serveConversation(conversation);

    return {
      ...athlete,
      expect: {
        list: null,
        visible: [
          {
            id: "request",
            label: conversation.userMessage.trim(),
            media: null,
          },
          { id: "reply", label: conversation.reply.trim(), media: null },
          ...cards,
        ],
      },
    };
  },
};

/** The Scene's content, for a test that builds a sample of its own. */
export type ArnoldWarmupContent = z.input<typeof contentSchema>;
