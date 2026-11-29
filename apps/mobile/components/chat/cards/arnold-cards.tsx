import { useAui } from "@assistant-ui/react-native";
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
 * A tool call eve held for the User's approval, whatever became of it: a
 * call the approval policy refused before a hold has no approval, so it
 * draws nothing.
 */
const isHeld = (part: ToolCallMessagePart) => part.approval !== undefined;

const isDrawn = (part: ToolCallMessagePart, entry: ArnoldCardEntry) =>
  entry.drawnWhile === "held" ? isHeld(part) : isSucceeded(part);

/**
 * The cards an assistant message's tool calls draw: one per successful call
 * of a registered show tool, and one per call of a registered tool eve held
 * for the User's approval (in every state after the hold, with the way to
 * answer it), each at full width and never inside another card. A failed
 * call, a result still arriving and a tool the build doesn't register draw
 * nothing.
 */
export const ArnoldToolCards = ({
  messageId,
  parts,
}: {
  messageId: string;
  parts: readonly ToolCallMessagePart[];
}) => {
  const aui = useAui();

  const cards = parts.flatMap((part) => {
    const entry = arnoldCardFor(part.toolName);

    return entry && isDrawn(part, entry) ? [{ entry, part }] : [];
  });

  if (!cards.length) {
    return null;
  }

  return (
    <View className="mb-2 w-full gap-2" testID={ARNOLD_CARDS}>
      {cards.map(({ entry, part }) => (
        <View className="w-full" key={part.toolCallId}>
          <entry.Card
            approval={part.approval}
            input={part.args}
            isError={part.isError}
            respondToApproval={
              entry.drawnWhile === "held"
                ? (approved) =>
                    aui.thread
                      .message({ id: messageId })
                      .part({ toolCallId: part.toolCallId })
                      .respondToToolApproval({ approved })
                : undefined
            }
            result={part.result}
            toolCallId={part.toolCallId}
          />
        </View>
      ))}
    </View>
  );
};
