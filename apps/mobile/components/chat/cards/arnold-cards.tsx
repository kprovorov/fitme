import type { ToolCallMessagePart } from "@assistant-ui/react-native";
import { View } from "react-native";

import { ARNOLD_CARDS, arnoldCardFor } from "./lookup";
import type { ArnoldCardEntry } from "./types";

/**
 * A tool call that has succeeded: settled with its final result, not an
 * error and not a preliminary result still arriving.
 */
const isSucceeded = (part: ToolCallMessagePart) =>
  part.result !== undefined && !part.isError && !part.isPreliminary;

/**
 * A tool call eve holds for the User's approval: asked, and not yet
 * approved, denied, withdrawn or settled. A call the approval policy
 * refused has no approval, so it never waits.
 */
const isWaiting = (part: ToolCallMessagePart) =>
  part.approval !== undefined &&
  part.approval.approved === undefined &&
  part.approval.resolution === undefined &&
  part.result === undefined;

const isDrawn = (part: ToolCallMessagePart, entry: ArnoldCardEntry) =>
  entry.drawnWhile === "waiting" ? isWaiting(part) : isSucceeded(part);

/**
 * The cards an assistant message's tool calls draw: one per successful call
 * of a registered show tool, and one per call of a registered tool drawn
 * while it waits for the User's approval, each at full width and never
 * inside another card. A failed call, a result still arriving and a tool the
 * build doesn't register draw nothing.
 */
export const ArnoldToolCards = ({
  parts,
}: {
  parts: readonly ToolCallMessagePart[];
}) => {
  const cards = parts.flatMap((part) => {
    const entry = arnoldCardFor(part.toolName);

    return entry && isDrawn(part, entry) ? [{ entry, part }] : [];
  });

  if (!cards.length) {
    return null;
  }

  return (
    <View className="mb-2 w-full gap-2" testID={ARNOLD_CARDS}>
      {cards.map(({ entry: { Card }, part }) => (
        <View className="w-full" key={part.toolCallId}>
          <Card
            input={part.args}
            result={part.result}
            toolCallId={part.toolCallId}
          />
        </View>
      ))}
    </View>
  );
};
