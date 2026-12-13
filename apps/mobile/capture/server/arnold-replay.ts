/**
 * A replayed Arnold Conversation (ADR 0031): one request of the User's and
 * Arnold's handcrafted answer to it, its tool calls and their results
 * included, streamed back as eve's own structured events by the fake Arnold
 * (`test-utils/fake-arnold.ts`, the contract the Arnold screen tests run on
 * and eve's stream checker reads). No model, account or database is ever
 * reached: the answer is the script's.
 *
 * The replay answers exactly the Conversation it was given and refuses
 * anything else, so a capture never shows a response that isn't the Scene's:
 * a message other than the request (one left from another launch or another
 * App language), a turn's client context in another App language or from a
 * build that can't draw the script's cards, a second message, an answer to an
 * approval, or a file. A refusal is eve's error answer, which the fixture
 * server records as unexpected and the capture fails on.
 *
 * A Conversation can also end on a Plan Proposal (ADR 0027): its one call,
 * `propose_plan`, given with no result, is held for the User's approval, as
 * eve holds it, and Arnold's reply is the line he writes beside it (eve's
 * narration). The replay never answers the approval, so the proposal stays
 * waiting and nothing is ever saved.
 *
 * The script is checked as it's given: a tool call without its result (but
 * a lone Plan Proposal's), or a request or answer with no text, is an
 * incomplete Conversation and never replays.
 */
import { arnoldCards } from "@fitme/core";
import { z } from "zod";

import { fakeArnold } from "../../test-utils/fake-arnold";

/** A JSON object: a tool call's input or its result. */
const jsonObjectSchema = z.record(z.string(), z.json());

/** The tool whose call eve holds for the User's approval: a Plan Proposal. */
export const PROPOSE_PLAN = "propose_plan";

/**
 * One tool call of Arnold's answer, as the Scene content writes it
 * (`scripts/marketing-content.mjs`' `ToolCall`): settled with its `output`,
 * or, with none, a Plan Proposal held for the User's approval.
 */
const replayedToolCallSchema = z.strictObject({
  input: jsonObjectSchema,
  output: jsonObjectSchema.optional(),
  toolCallId: z.string().min(1),
  toolName: z.string().min(1),
});

/** Why a script's call with no result can't replay. */
const UNSETTLED_CALL =
  "a tool call without its result, but a lone Plan Proposal held for approval";

/**
 * The Conversation a Scene replays: the User's request, Arnold's tool calls in
 * the order he makes them, and his reply after them; or, for a Plan
 * Proposal, its one held call and the reply he writes before it.
 */
export const replayConversationSchema = z
  .strictObject({
    reply: z.string().trim().min(1),
    toolCalls: z.array(replayedToolCallSchema),
    userMessage: z.string().trim().min(1),
  })
  .superRefine(({ toolCalls }, context) => {
    const held = toolCalls.filter(({ output }) => output === undefined);

    if (
      held.length > 0 &&
      (toolCalls.length > 1 || held[0]?.toolName !== PROPOSE_PLAN)
    ) {
      context.addIssue({
        code: "custom",
        message: UNSETTLED_CALL,
        path: ["toolCalls"],
      });
    }
  });

export type ReplayConversation = z.infer<typeof replayConversationSchema>;

/** The error code of a request the replay refuses. */
export const REPLAY_REFUSED = "replay_refused";

/**
 * A message's text, or `null` when it carries anything but text (a file):
 * eve's client sends a string or the message's parts.
 */
const messageTextSchema = z.union([
  z.string(),
  z
    .array(z.object({ text: z.string().optional(), type: z.string() }).loose())
    .transform((parts) =>
      parts.every((part) => part.type === "text")
        ? parts.map((part) => part.text ?? "").join("\n")
        : null
    ),
]);

/** A send's body, as eve's client writes it: a message or answers. */
const sendBodySchema = z.object({
  answers: z.array(z.unknown()).optional(),
  clientContext: z
    .object({
      cards: z.array(z.string()).optional(),
      language: z.string().optional(),
    })
    .optional(),
  message: messageTextSchema.optional(),
});

type SendBody = z.infer<typeof sendBodySchema>;

/** `POST /eve/v1/session` and `POST /eve/v1/session/:id`: a send. */
const SEND_ROUTE = /^\/eve\/v1\/session(?:\/[^/]+)?$/u;

/** The card ids the script's tool calls draw, which the build must announce. */
const cardsDrawnBy = (conversation: ReplayConversation) =>
  arnoldCards.flatMap((card) =>
    conversation.toolCalls.some((call) => call.toolName === card.tool)
      ? [card.id]
      : []
  );

export interface ArnoldReplay {
  /**
   * eve's routes on the fake Arnold's base URL (`FAKE_ARNOLD_URL`), as the
   * app's `fetch` reaches them: the fake's answer, or the replay's refusal.
   */
  readonly fetch: (url: string, init?: RequestInit) => Promise<Response>;
  /** Why each refused request was refused, in words safe for a log. */
  readonly refusals: () => readonly string[];
}

/** A send's body; none is an empty one, and one it can't read is `null`. */
const readSendBody = (body: RequestInit["body"]): SendBody | null => {
  const text = z.string().safeParse(body);

  if (!text.success || text.data === "") {
    return {};
  }

  try {
    const parsed = sendBodySchema.safeParse(JSON.parse(text.data));

    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
};

/**
 * Replays `conversation` for a capture in `language` (an App language) on the
 * fake Arnold, which the caller has reset: the next turn calls the script's
 * tools with its results and answers with its reply.
 */
export const replayArnoldConversation = (
  given: ReplayConversation,
  { language }: { readonly language: string }
): ArnoldReplay => {
  const conversation = replayConversationSchema.parse(given);
  const cards = cardsDrawnBy(conversation);
  const refusals: string[] = [];
  let sent = false;

  fakeArnold.reply = conversation.reply;

  const [proposal] = conversation.toolCalls;

  if (proposal !== undefined && proposal.output === undefined) {
    // Held for the User's approval, which the replay never answers: the
    // error stands for a save no capture ever reaches.
    fakeArnold.holdNextToolCallForApproval(
      {
        error: "a replayed Plan Proposal is never saved",
        id: proposal.toolCallId,
        input: proposal.input,
        name: proposal.toolName,
      },
      { narration: conversation.reply }
    );
  } else if (conversation.toolCalls.length > 0) {
    fakeArnold.callToolsNextTurn(
      // Every call settled: the schema holds only a lone Plan Proposal.
      conversation.toolCalls.flatMap(
        ({ input, output, toolCallId, toolName }) =>
          output === undefined
            ? []
            : [{ id: toolCallId, input, name: toolName, output }]
      )
    );
  }

  /** Why a send can't be the Conversation's, or `null` when it is. */
  const refusalOf = (body: SendBody | null): string | null => {
    if (body === null) {
      return "a send the replay can't read";
    }

    if (body.answers !== undefined) {
      return "an answer to an approval the Conversation doesn't hold";
    }

    if (body.message === undefined) {
      return null;
    }

    if (sent) {
      return "a second message: the Conversation replays one";
    }

    const text = body.message;

    if (text === null) {
      return "a message carrying a file";
    }

    if (text !== conversation.userMessage) {
      return "a message that isn't the Conversation's request";
    }

    const context = body.clientContext;

    if (context?.language !== language) {
      return `a turn in ${context?.language ?? "no language"}, not ${language}`;
    }

    const announced = new Set(context.cards);
    const missing = cards.filter((card) => !announced.has(card));

    if (missing.length > 0) {
      return `a build that doesn't draw the ${missing.join(", ")} card`;
    }

    return null;
  };

  const fetch = async (url: string, init: RequestInit = {}) => {
    const { pathname } = new URL(url);
    const method = (init.method ?? "GET").toUpperCase();

    if (method === "POST" && SEND_ROUTE.test(pathname)) {
      const body = readSendBody(init.body);
      const refusal = refusalOf(body);

      if (refusal !== null) {
        refusals.push(refusal);

        return Response.json(
          { code: REPLAY_REFUSED, error: refusal, ok: false },
          { status: 409 }
        );
      }

      if (body?.message !== undefined) {
        sent = true;
      }
    }

    return await fakeArnold.fetch(url, init);
  };

  return { fetch, refusals: () => [...refusals] };
};
