import { isAppLanguage } from "@fitme/core";
import { createI18n } from "@fitme/i18n";
import type { z } from "zod";

import {
  EXERCISE_CARD,
  shownExerciseSlugs,
} from "../../../components/chat/cards/exercise-card-result";
import { replayConversationSchema } from "../arnold-replay";
import { athleteContentSchema, startAthlete } from "../athlete";
import { SceneUnavailableError } from "../scene";
import type { CaptureScene, ExpectedElement } from "../scene";
import { snapshotExercises } from "../snapshot-exercises";

const SCENE_ID = "arnold-warmup";

/** The card's badges' test ids (`components/exercises/exercise-badges.tsx`). */
const EQUIPMENT_BADGE = "equipment-badge";
const DIFFICULTY_BADGE = "difficulty-badge";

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
  id: SCENE_ID,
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
        `the Scene "${SCENE_ID}" needs a capture`
      );
    }

    const { appLanguage } = capture;

    if (!isAppLanguage(appLanguage)) {
      throw new SceneUnavailableError(`no App language "${appLanguage}"`);
    }

    const parsed = contentSchema.safeParse(content());

    if (!parsed.success) {
      throw new SceneUnavailableError(
        `the Scene "${SCENE_ID}" has no complete Conversation in ${appLanguage}`
      );
    }

    const { conversation } = parsed.data;

    // One Exercise per result: a result naming two draws a list card.
    const slugs = conversation.toolCalls.map((call) => {
      const [slug, ...more] = shownExerciseSlugs(call.output);

      if (call.toolName !== SHOW_EXERCISES || !slug || more.length > 0) {
        throw new SceneUnavailableError(
          `the Scene "${SCENE_ID}" needs one Exercise per ${SHOW_EXERCISES} result`
        );
      }

      return slug;
    });

    if (slugs.length === 0 || new Set(slugs).size < slugs.length) {
      throw new SceneUnavailableError(
        `the Scene "${SCENE_ID}" needs distinct Exercises to show`
      );
    }

    const snapshot = library();
    const exerciseElement = snapshotExercises(snapshot, appLanguage);
    const i18n = createI18n(appLanguage);

    // Each card, then its badges inside it, as VoiceOver reads them: its
    // Equipment, then its Difficulty.
    const cards = slugs.flatMap((slug): ExpectedElement[] => {
      const { difficulty, element, equipment } = exerciseElement(
        slug,
        EXERCISE_CARD
      );

      return [
        element,
        ...equipment.map((item) => ({
          id: `${slug}:equipment:${item}`,
          label: i18n.t("exercise.spoken.equipment", {
            equipment: i18n.t(`choices.equipment.${item}`),
          }),
          media: null,
          testId: EQUIPMENT_BADGE,
          within: slug,
        })),
        {
          id: `${slug}:difficulty`,
          label: i18n.t("exercise.spoken.difficulty", {
            difficulty: i18n.t(`exercise.difficulty.${difficulty}`),
          }),
          media: null,
          testId: DIFFICULTY_BADGE,
          within: slug,
        },
      ];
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
        video: null,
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
