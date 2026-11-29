import type { ArnoldCard } from "@fitme/core";
import type { ComponentType } from "react";

/**
 * What a card is drawn from: its show tool's call, once it has succeeded, or
 * a call waiting for the User's approval (the Plan Proposal).
 */
export interface ArnoldCardProps {
  /** The tool call's input, as Arnold sent it. */
  input: unknown;
  /** The tool's successful result; nothing for a call still waiting. */
  result: unknown;
  toolCallId: string;
}

/** How the build draws one of Arnold's cards (ADR 0027). */
export interface ArnoldCardEntry {
  /**
   * Whether the build tells Arnold it can draw this card (the client
   * context's `cards`), so he's offered its show tool. A card not announced
   * is still drawn for a result already in the Conversation.
   */
  announced: boolean;
  /** Draws the card, at full width outside Arnold's bubble. */
  Card: ComponentType<ArnoldCardProps>;
  /**
   * When the card is drawn: once its call has succeeded (the show tools), or
   * while eve holds its call for the User's approval (the Plan Proposal, ADR
   * 0027). Succeeded by default.
   */
  drawnWhile?: "succeeded" | "waiting";
}

export type ArnoldCardRegistry = Partial<
  Record<ArnoldCard["tool"], ArnoldCardEntry>
>;
