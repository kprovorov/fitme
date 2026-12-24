import type { ToolCallMessagePart } from "@assistant-ui/react-native";
import type { ArnoldCard } from "@fitme/core";
import type { ComponentType } from "react";

/**
 * What a card is drawn from: its show tool's call, once it has succeeded, or
 * a call waiting for the User's approval (the Plan Proposal).
 */
export interface ArnoldCardProps {
  /** The User's approval of a held call: asked, answered or withdrawn. */
  approval?: ToolCallMessagePart["approval"];
  /** The tool call's input, as Arnold sent it. */
  input: unknown;
  /** Whether the call settled as a tool error (a held call's only). */
  isError?: boolean;
  /**
   * Answers a held call: Accept (`true`) lets it run, Decline denies it.
   * Given only to a card drawn from a held call.
   */
  respondToApproval?: (approved: boolean) => Promise<void>;
  /** The tool's result: successful, or a held call's error once settled. */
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
   * from the moment eve holds its call for the User's approval, in every
   * state after it (the Plan Proposal, ADR 0027): waiting, answered,
   * withdrawn or settled. Succeeded by default.
   */
  drawnWhile?: "held" | "succeeded";
}

/**
 * The tools whose card the build only draws for a result a saved
 * Conversation already holds, never announcing it (ADR 0029): `show_workout`,
 * the Routine card under its old name. Named here on its own because in
 * `@fitme/core`'s lists that tool is a Workout's card (ADR 0036): this type
 * keeps the build from announcing it while it still draws a Routine.
 */
export type SavedOnlyCardTool = "show_workout";

/**
 * The cards this build draws, by their tool's name: the shared list's cards,
 * and the saved-only ones, which are never announced.
 */
export type ArnoldCardRegistry = Partial<
  Record<ArnoldCard["tool"], ArnoldCardEntry>
> &
  Partial<Record<SavedOnlyCardTool, ArnoldCardEntry & { announced: false }>>;
