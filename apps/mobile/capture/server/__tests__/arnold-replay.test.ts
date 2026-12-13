/**
 * The replayed Arnold Conversation over eve 1.0's own client, as the Arnold
 * screen reaches it: the request answered by the script's tool calls and
 * reply as eve's structured events, every line passing eve's own stream
 * checker, the same lines on every replay, and every request that isn't the
 * Conversation's refused.
 */
import { beforeEach, describe, expect, it } from "@jest/globals";
import { Client } from "eve/client";
import type { StoredLine } from "eve/events";
import { createStreamChecker } from "eve/events";
import { ZodError } from "zod";

import {
  REPLAY_REFUSED,
  replayArnoldConversation,
} from "~/capture/server/arnold-replay";
import type {
  ArnoldReplay,
  ReplayConversation,
} from "~/capture/server/arnold-replay";
import { shownExerciseSlugs } from "~/components/chat/cards/exercise-card-result";
import { FAKE_ARNOLD_URL, fakeArnold } from "~/test-utils/fake-arnold";

/** A sample Conversation, standing in for the Scene content's. */
const SAMPLE: ReplayConversation = {
  reply: "Loosen your shoulders first: two rounds of these.",
  toolCalls: ["example-circles", "example-rotation"].map((slug) => ({
    input: { exercise_slugs: [slug] },
    output: { exercise_slugs: [slug] },
    toolCallId: `call_sample_${slug}`,
    toolName: "show_exercises",
  })),
  userMessage: "What's a good warmup?",
};

const CONTEXT = { cards: ["exercises"], language: "en" };

let replay: ArnoldReplay;

/** Puts `replay` where eve's client reaches Arnold: the global `fetch`. */
const installReplay = (conversation = SAMPLE, language = "en") => {
  replay = replayArnoldConversation(conversation, { language });
  fakeArnold.install();
  globalThis.fetch = async (input, init) =>
    await replay.fetch(
      input instanceof Request ? input.url : String(input),
      init
    );
};

const client = () => new Client({ baseUrl: FAKE_ARNOLD_URL });

/** A session's stream, read to its tail as eve serves it. */
const streamOf = async (sessionId: string) => {
  const answer = await replay.fetch(
    `${FAKE_ARNOLD_URL}/eve/v1/session/${sessionId}/stream?follow=false`
  );

  return await new Response(answer.body).text();
};

const storedLines = (ndjson: string): StoredLine[] =>
  ndjson
    .split("\n")
    .filter((line) => line !== "")
    .map((line): unknown => JSON.parse(line))
    .filter(
      (line): line is StoredLine =>
        typeof line === "object" &&
        line !== null &&
        ("facts" in line || "progress" in line)
    );

/** Sends `body` to a new session as eve's client would, raw. */
const send = async (body: unknown) =>
  await replay.fetch(`${FAKE_ARNOLD_URL}/eve/v1/session`, {
    body: JSON.stringify(body),
    method: "POST",
  });

beforeEach(() => {
  installReplay();
});

describe("a replayed Arnold Conversation", () => {
  it("answers the request with the script's tool calls and reply, as eve's events", async () => {
    const { session } = await client().sessions.create({});
    await session.send(SAMPLE.userMessage, { clientContext: CONTEXT });
    const { events } = await session.snapshot();

    const echoed = events.find((event) => event.type === "delivery.consumed");

    expect(echoed?.data.parts).toEqual([
      { kind: "text", text: SAMPLE.userMessage },
    ]);
    expect(
      events.flatMap((event) =>
        event.type === "call.requested"
          ? [
              {
                callId: event.data.callId,
                name: event.data.capability.name,
              },
            ]
          : []
      )
    ).toEqual([
      { callId: "call_sample_example-circles", name: "show_exercises" },
      { callId: "call_sample_example-rotation", name: "show_exercises" },
    ]);

    // Each result is the Exercise card's own contract: one Exercise apiece.
    expect(
      events.flatMap((event) =>
        event.type === "call.settled"
          ? [shownExerciseSlugs(event.data.output)]
          : []
      )
    ).toEqual([["example-circles"], ["example-rotation"]]);
    expect(
      events.find((event) => event.type === "content.completed")?.data
    ).toEqual(expect.objectContaining({ phase: "reply", value: SAMPLE.reply }));
    expect(events.at(-1)).toEqual(
      expect.objectContaining({ type: "delivery.settled" })
    );

    const checker = createStreamChecker();
    const lines = storedLines(await streamOf(session.state.sessionId));

    expect(
      lines.flatMap((line, position) =>
        checker.check(line, position).map((violation) => violation.message)
      )
    ).toEqual([]);
    expect(replay.refusals()).toEqual([]);
  });

  it("streams the same lines on every replay", async () => {
    const replayed = async () => {
      fakeArnold.reset();
      installReplay();

      const { session } = await client().sessions.create({});
      await session.send(SAMPLE.userMessage, { clientContext: CONTEXT });

      return await streamOf(session.state.sessionId);
    };

    const first = await replayed();

    await expect(replayed()).resolves.toBe(first);
  });

  it.each([
    {
      body: { clientContext: CONTEXT, message: "What's a good warmup" },
      case: "a message that isn't the request (a stale one)",
      refusal: "a message that isn't the Conversation's request",
    },
    {
      body: {
        clientContext: { ...CONTEXT, language: "uk" },
        message: SAMPLE.userMessage,
      },
      case: "a turn in another App language",
      refusal: "a turn in uk, not en",
    },
    {
      body: { clientContext: { language: "en" }, message: SAMPLE.userMessage },
      case: "a build that can't draw the Exercise card",
      refusal: "a build that doesn't draw the exercises card",
    },
    {
      body: {
        clientContext: CONTEXT,
        message: [
          { text: SAMPLE.userMessage, type: "text" },
          { data: "data:,", mediaType: "image/jpeg", type: "file" },
        ],
      },
      case: "a message carrying a file",
      refusal: "a message carrying a file",
    },
    {
      body: { answers: [{ interactionId: "int_1", optionId: "approve" }] },
      case: "an answer to an approval",
      refusal: "an answer to an approval the Conversation doesn't hold",
    },
  ])("refuses $case, sending Arnold nothing", async ({ body, refusal }) => {
    const answer = await send(body);

    expect(answer.status).toBe(409);
    await expect(answer.json()).resolves.toEqual(
      expect.objectContaining({ code: REPLAY_REFUSED, ok: false })
    );
    expect(replay.refusals()).toEqual([refusal]);
    expect(fakeArnold.sent).toEqual([]);
  });

  it("refuses a second message: the Conversation replays one", async () => {
    await expect(
      send({ clientContext: CONTEXT, message: SAMPLE.userMessage })
    ).resolves.toEqual(expect.objectContaining({ status: 202 }));

    const second = await send({
      clientContext: CONTEXT,
      message: SAMPLE.userMessage,
    });

    expect(second.status).toBe(409);
    expect(replay.refusals()).toEqual([
      "a second message: the Conversation replays one",
    ]);
    expect(fakeArnold.sent).toHaveLength(1);
  });

  it.each([
    {
      case: "a tool call without its result",
      conversation: {
        ...SAMPLE,
        toolCalls: [
          {
            input: { exercise_slugs: ["example-circles"] },
            toolCallId: "call_sample",
            toolName: "show_exercises",
          },
        ],
      },
    },
    { case: "a blank reply", conversation: { ...SAMPLE, reply: " " } },
    { case: "no request", conversation: { ...SAMPLE, userMessage: "" } },
  ])("never replays an incomplete Conversation: $case", ({ conversation }) => {
    expect(() =>
      // SAFETY: deliberately malformed, as content from outside could be.
      replayArnoldConversation(conversation as ReplayConversation, {
        language: "en",
      })
    ).toThrow(ZodError);
  });
});
