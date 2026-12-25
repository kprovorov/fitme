import type { ArnoldCardId } from "@fitme/core/arnold";
import type { HistoryMessage } from "eve/context";
import { defineDynamic } from "eve/tools";
import type { DynamicToolEntry } from "eve/tools";

import { clientCards } from "./client-context";

/**
 * Whether the build sending this model call can draw `card` (ADR 0027): it
 * listed the card in its client context's `cards`. A build that sent no list
 * is an old build, which can draw none of the new cards.
 */
export const canDrawCard = (
  messages: readonly HistoryMessage[],
  card: ArnoldCardId
): boolean => clientCards(messages)?.includes(card) ?? false;

/** `tool` when the build can draw `card`, `null` (not offered) otherwise. */
export const toolForCard = <Tool extends DynamicToolEntry>(
  messages: readonly HistoryMessage[],
  card: ArnoldCardId,
  tool: Tool
): Tool | null => (canDrawCard(messages, card) ? tool : null);

/**
 * A tool file's default export for a tool offered only to a build that can
 * draw `card`: eve resolves it before every model call, from that call's
 * messages, so a build that sent no list, or one without the card, never
 * sees the tool.
 *
 * ```ts
 * export default offeredForCard("routine", defineTool({ … }));
 * ```
 */
export const offeredForCard = <Tool extends DynamicToolEntry>(
  card: ArnoldCardId,
  tool: Tool
) =>
  defineDynamic(async (ctx) => toolForCard(await ctx.messages(), card, tool));

/**
 * Whether the build sending this model call names the training a Workout (ADR
 * 0036): it lists the card `workout`. It gets a Workout's tools and fields
 * under their new names, any other build under the old ones.
 */
export const announcesWorkout = (messages: readonly HistoryMessage[]) =>
  canDrawCard(messages, "workout");

/**
 * A tool file's default export for one of a Workout's tools under its old
 * name (ADR 0036): offered to a build that doesn't announce `workout`, so none
 * is ever offered both names, one that lists both cards included. With
 * `card`, a show tool, only to one that can also draw that card.
 */
export const offeredUnderOldName = <Tool extends DynamicToolEntry>(
  tool: Tool,
  { card }: { card?: ArnoldCardId } = {}
) =>
  defineDynamic(async (ctx) => {
    const messages = await ctx.messages();

    if (announcesWorkout(messages)) {
      return null;
    }

    return card === undefined ? tool : toolForCard(messages, card, tool);
  });

/**
 * `offeredForCard` for a tool that keeps state for one model call: `build`
 * makes a fresh copy each time eve resolves the tool, which it does before
 * every model call, and the calls of that model call's response share it.
 * `propose_plan` keeps the one proposal a response may make this way.
 */
export const offeredForCardPerModelCall = <Tool extends DynamicToolEntry>(
  card: ArnoldCardId,
  build: () => Tool
) =>
  defineDynamic(async (ctx) =>
    canDrawCard(await ctx.messages(), card) ? build() : null
  );
