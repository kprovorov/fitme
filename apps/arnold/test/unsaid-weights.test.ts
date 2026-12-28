import type { HarnessRequest } from "eve/experimental/harness";
import { describe, expect, it } from "vitest";

import { UNSAID_WEIGHTS, withUnsaidWeights } from "../agent/lib/unsaid-weights";

type Messages = HarnessRequest["messages"];

const SAVED = "The user accepted this proposal and it's saved.";

const newPlan = (...weights: (number | null)[]) => ({
  details: { frequency: 3, name: "Full Body" },
  routines: [
    {
      description: "",
      exercises: [
        {
          exercise_slug: "back-squat",
          sets: weights.map((weight_recommended) => ({
            reps_recommended: 8,
            rest_recommended: 90,
            weight_recommended,
          })),
        },
      ],
      name: "Full Body A",
    },
  ],
});

interface Response {
  /** As eve keeps OpenAI's parts, each wrapped with the provider's data. */
  readonly opaque?: boolean;
  readonly text?: string;
}

const respondedWith = (
  input: unknown,
  { opaque = false, text }: Response
): Messages[number] => ({
  content: opaque
    ? [
        // Anthropic's header, and the reasoning before the call
        {
          kind: "anthropic.message_start",
          payload: { kind: "anthropic.message_start", type: "custom" },
          provider: "anthropic",
          type: "provider-opaque",
        },
        { signature: "sig", text: "", type: "reasoning" },
        ...(text === undefined
          ? []
          : [
              {
                payload: { text, type: "text" },
                provider: "openai",
                type: "provider-opaque" as const,
              },
            ]),
        {
          payload: {
            input,
            toolCallId: "call_1",
            toolName: "propose_plan",
            type: "tool-call",
          },
          provider: "openai",
          type: "provider-opaque",
        },
      ]
    : [
        ...(text === undefined ? [] : [{ text, type: "text" as const }]),
        {
          callId: "call_1",
          input,
          toolName: "propose_plan",
          type: "tool-call",
        },
      ],
  role: "assistant",
});

const settledWith = (output: string, isError = false): Messages[number] => ({
  content: [
    {
      callId: "call_1",
      output,
      toolName: "propose_plan",
      type: "tool-result",
      ...(isError && { isError }),
    },
  ],
  role: "tool",
});

const BEFORE: Messages = [
  { content: "Create a plan", role: "user" },
  // Text of an earlier response isn't beside the card
  { content: [{ text: "Let me look.", type: "text" }], role: "assistant" },
];

const conversation = (input: unknown, response: Response = {}): Messages => [
  ...BEFORE,
  respondedWith(input, response),
  settledWith(SAVED),
];

describe("a saved new Plan's empty weights", () => {
  it.each([{ opaque: false }, { opaque: true }])(
    "are explained after a card with no text beside it (opaque: $opaque)",
    ({ opaque }) => {
      for (const weights of [
        [null, null],
        // A bodyweight set's 0 is no weight from history either
        [null, 0],
      ]) {
        const input = newPlan(...weights);

        expect(
          withUnsaidWeights(conversation(input, { opaque }))
        ).toStrictEqual([
          ...BEFORE,
          respondedWith(input, { opaque }),
          settledWith(`${SAVED} ${UNSAID_WEIGHTS}`),
        ]);
      }
    }
  );

  it.each([{ opaque: false }, { opaque: true }])(
    "are left alone when he wrote beside the card (opaque: $opaque)",
    ({ opaque }) => {
      const messages = conversation(newPlan(null), {
        opaque,
        text: "I'm proposing a plan.",
      });

      expect(withUnsaidWeights(messages)).toStrictEqual(messages);
    }
  );

  it("are left alone when a weight came from history, or none is empty", () => {
    for (const input of [newPlan(null, 80), newPlan(0, 0)]) {
      const messages = conversation(input);

      expect(withUnsaidWeights(messages)).toStrictEqual(messages);
    }
  });

  it("are left alone for a change to a plan", () => {
    const messages = conversation({
      ...newPlan(null),
      plan_id: "4f1c2b9e-8a7d-4c3b-9f1e-2d6a5b7c8d9e",
      plan_version: "v1",
    });

    expect(withUnsaidWeights(messages)).toStrictEqual(messages);
  });

  it("are left alone when the proposal was declined", () => {
    const messages = [
      ...BEFORE,
      respondedWith(newPlan(null), {}),
      settledWith("The person asked to approve this call declined it.", true),
    ];

    expect(withUnsaidWeights(messages)).toStrictEqual(messages);
  });

  it("are explained once: not again in a later response", () => {
    const messages: Messages = [
      ...conversation(newPlan(null)),
      { content: [{ text: "Saved.", type: "text" }], role: "assistant" },
      { content: "Thanks!", role: "user" },
    ];

    expect(withUnsaidWeights(messages)).toStrictEqual(messages);
  });
});
