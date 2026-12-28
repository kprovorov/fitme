import { defineHarness } from "eve/experimental/harness";
import type { HarnessRequest } from "eve/experimental/harness";
import { z } from "zod";

import { isNewPlan, planProposalInputSchema } from "./plan-proposals";

/**
 * What the model reads after the save's own words when it proposed a new Plan
 * with empty weights and no text beside the card. A flat statement: Claude
 * Sonnet 5.6 ignored "if you haven't told them yet" (FIT-1424).
 */
export const UNSAID_WEIGHTS =
  "They read nothing from you before the card, and the plan's weights are empty. In your reply, after saying it's saved, tell them why: they haven't trained these exercises yet, and they set the weights in their first workout.";

/** No set has a weight from history: each is empty, or 0 for bodyweight. */
const hasOnlyEmptyWeights = (toolInput: unknown): boolean => {
  const { data } = planProposalInputSchema.safeParse(toolInput);

  if (!data || !isNewPlan(data)) {
    return false;
  }

  const weights = (data.routines ?? []).flatMap(({ exercises }) =>
    exercises.flatMap(({ sets }) =>
      sets.map(({ weight_recommended }) => weight_recommended)
    )
  );

  return weights.includes(null) && weights.every((weight) => !weight);
};

const partSchema = z.object({
  callId: z.string().optional(),
  input: z.unknown().optional(),
  text: z.string().optional(),
  toolCallId: z.string().optional(),
  toolName: z.string().optional(),
  type: z.string(),
});

/**
 * A response's parts. eve wraps one that carries a provider's own data (every
 * one of OpenAI's) as `provider-opaque`, the part itself in its `payload`,
 * where a call's id is `toolCallId`. None for a response that is only a string.
 */
const responseParts = z
  .array(
    z.union([
      z
        .object({ payload: partSchema, type: z.literal("provider-opaque") })
        .transform(({ payload }) => payload),
      partSchema,
    ])
  )
  .catch([]);

type Messages = HarnessRequest["messages"];

/**
 * The id of the call that proposed a new Plan with empty weights in a response
 * with no text, when it's the last response of the conversation.
 */
const unexplainedCall = (messages: Messages): string | undefined => {
  const response = messages.findLast(({ role }) => role === "assistant");
  const parts = responseParts.parse(response?.content);

  if (parts.some(({ text, type }) => type === "text" && text?.trim())) {
    return undefined;
  }

  const proposal = parts.find(
    ({ input, toolName, type }) =>
      type === "tool-call" &&
      toolName === "propose_plan" &&
      hasOnlyEmptyWeights(input)
  );

  return proposal?.callId ?? proposal?.toolCallId;
};

/** The messages with `UNSAID_WEIGHTS` after that call's result, once saved. */
export const withUnsaidWeights = (messages: Messages): Messages => {
  const callId = unexplainedCall(messages);

  if (callId === undefined) {
    return messages;
  }

  return messages.map((message) =>
    message.role === "tool"
      ? {
          ...message,
          content: message.content.map((part) =>
            // Declined, withdrawn, refused and failed calls are errors
            part.type === "tool-result" &&
            part.callId === callId &&
            !part.isError
              ? { ...part, output: `${String(part.output)} ${UNSAID_WEIGHTS}` }
              : part
          ),
        }
      : message
  );
};

/**
 * A new Plan's empty weights are explained in the text before its card. A
 * model that opened its response with the call (Claude Sonnet 5.6 does after a
 * new Plan's long run of reads, whatever the prompt says) never explained
 * them, and the turn stopped at the card, so this has it say so in the
 * response after the save. Any text beside the call leaves the request as it
 * is. On the request, not the tool's result: when a held call settles, eve no
 * longer shows what was written beside it.
 */
export const unsaidWeights = defineHarness({
  request: async (_ctx, below) => {
    const request = await below();

    return { ...request, messages: withUnsaidWeights(request.messages) };
  },
});
