import { arnoldCards } from "@fitme/core";
import type { ArnoldCardId } from "@fitme/core";

import { arnoldCardRegistry } from "./registry";
import type { ArnoldCardEntry, ArnoldCardRegistry } from "./types";

/** The View holding a message's cards, below Arnold's bubble. */
export const ARNOLD_CARDS = "arnold-cards";

/**
 * The ids of the cards this build announces to Arnold, in `arnoldCards`'
 * order: what a send carries as its client context's `cards`.
 */
export const announcedArnoldCardIds = (): ArnoldCardId[] => {
  const ids: ArnoldCardId[] = [];

  for (const card of arnoldCards) {
    if (arnoldCardRegistry[card.tool]?.announced) {
      ids.push(card.id);
    }
  }

  return ids;
};

const isRegisteredTool = (
  toolName: string
): toolName is keyof ArnoldCardRegistry =>
  Object.hasOwn(arnoldCardRegistry, toolName);

/**
 * The registered card a tool draws, if the build registers it: looked up by
 * the tool's name alone, so a saved-only card (`show_workout`, the Routine
 * card here) is drawn whatever `@fitme/core`'s lists say the name means.
 */
export const arnoldCardFor = (toolName: string): ArnoldCardEntry | undefined =>
  isRegisteredTool(toolName) ? arnoldCardRegistry[toolName] : undefined;
