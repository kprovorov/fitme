import type {
  ThreadMessage,
  ToolCallMessagePart,
} from "@assistant-ui/react-native";
import { describe, expect, it } from "@jest/globals";

import {
  isProposalWaiting,
  newestProposalCallId,
  proposalStateOf,
} from "~/lib/plan-proposal-state";

const APPROVAL = { id: "interaction-1" };

const PLAN_CHANGED =
  "The plan changed since you read it (the user trained, edited it or took a plan update), so nothing was saved.";

describe("proposalStateOf", () => {
  it("waits while eve holds the call", () => {
    expect(proposalStateOf({ approval: APPROVAL })).toEqual({
      kind: "waiting",
    });
  });

  it("is saving once approved, until the call settles", () => {
    expect(
      proposalStateOf({ approval: { ...APPROVAL, approved: true } })
    ).toEqual({ kind: "saving" });
  });

  it("is saved with the answer's Plan and counts", () => {
    expect(
      proposalStateOf({
        approval: { ...APPROVAL, approved: true },
        result: {
          changes: {
            exercises_added: 1,
            exercises_removed: 0,
            sets_added: 2,
            sets_changed: 0,
            sets_removed: 0,
            workouts_added: 0,
            workouts_changed: 1,
            workouts_removed: 0,
          },
          plan_id: "plan-1",
        },
      })
    ).toEqual({
      changes: {
        exercisesAdded: 1,
        exercisesRemoved: 0,
        setsAdded: 2,
        setsChanged: 0,
        setsRemoved: 0,
        workoutsAdded: 0,
        workoutsChanged: 1,
        workoutsRemoved: 0,
      },
      kind: "saved",
      planId: "plan-1",
    });
  });

  it("is still saved when the answer can't be read", () => {
    expect(
      proposalStateOf({
        approval: { ...APPROVAL, approved: true },
        result: "saved",
      })
    ).toEqual({ changes: null, kind: "saved", planId: null });
  });

  it("is declined on Deny, and withdrawn by a message", () => {
    expect(
      proposalStateOf({
        approval: { ...APPROVAL, approved: false },
        isError: true,
        result: { error: "Tool execution was denied." },
      })
    ).toEqual({ kind: "declined" });
    expect(
      proposalStateOf({
        approval: { ...APPROVAL, resolution: "cancelled" },
        isError: true,
        result: { error: "Ignored because the user continued." },
      })
    ).toEqual({ kind: "withdrawn" });
  });

  it("is not saved with the reason the save failed", () => {
    const failed = (error: string) =>
      proposalStateOf({
        approval: { ...APPROVAL, approved: true },
        isError: true,
        result: { error },
      });

    expect(failed(PLAN_CHANGED)).toEqual({
      kind: "notSaved",
      reason: "planChanged",
    });
    expect(
      failed(
        "The exercise library is unavailable right now, so nothing was saved. Try again in a moment."
      )
    ).toEqual({ kind: "notSaved", reason: "checkFailed" });
    expect(failed("Nothing was saved.")).toEqual({
      kind: "notSaved",
      reason: "failed",
    });
  });
});

const proposalPart = (
  toolCallId: string,
  approval?: ToolCallMessagePart["approval"]
): ToolCallMessagePart => {
  const part: ToolCallMessagePart = {
    args: {},
    argsText: "{}",
    toolCallId,
    toolName: "propose_plan",
    type: "tool-call",
  };

  return approval ? { ...part, approval } : part;
};

let messageCount = 0;

const assistant = (content: ToolCallMessagePart[]): ThreadMessage => {
  messageCount += 1;

  return {
    content,
    createdAt: new Date(0),
    id: `message-${String(messageCount)}`,
    metadata: {
      custom: {},
      steps: [],
      unstable_annotations: [],
      unstable_data: [],
      unstable_state: null,
    },
    role: "assistant",
    status: { reason: "stop", type: "complete" },
  };
};

describe("the newest proposal", () => {
  it("is the last held propose_plan call, and only it can wait", () => {
    const messages = [
      assistant([proposalPart("call-1", APPROVAL)]),
      assistant([
        proposalPart("call-2", APPROVAL),
        // Refused by the approval policy before a hold: never a proposal
        proposalPart("call-3"),
      ]),
    ];

    expect(newestProposalCallId(messages)).toBe("call-2");
    expect(isProposalWaiting(messages)).toBe(true);
  });

  it("waits for nothing once the newest is answered, or there is none", () => {
    expect(
      isProposalWaiting([
        assistant([proposalPart("call-1", { ...APPROVAL, approved: true })]),
      ])
    ).toBe(false);
    expect(isProposalWaiting([])).toBe(false);
    expect(newestProposalCallId([])).toBeUndefined();
  });
});
