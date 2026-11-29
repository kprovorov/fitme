import type {
  ThreadMessage,
  ToolCallMessagePart,
} from "@assistant-ui/react-native";
import { z } from "zod";

/** The tool whose held call is a Plan Proposal (ADR 0027). */
export const PROPOSE_PLAN_TOOL = "propose_plan";

/** What a saved Plan Proposal changed, as Arnold's save answered it. */
export interface SavedProposalChanges {
  exercisesAdded: number;
  exercisesRemoved: number;
  setsAdded: number;
  setsChanged: number;
  setsRemoved: number;
  workoutsAdded: number;
  workoutsChanged: number;
  workoutsRemoved: number;
}

/** Why an accepted Plan Proposal wasn't saved. */
export type ProposalFailure = "checkFailed" | "failed" | "planChanged";

/**
 * Where a Plan Proposal stands, worked out from its call in the Conversation
 * alone (ADR 0027): nothing about it is kept on the device.
 */
export type ProposalState =
  | { kind: "declined" }
  | { kind: "notSaved"; reason: ProposalFailure }
  | {
      changes: SavedProposalChanges | null;
      kind: "saved";
      planId: string | null;
    }
  | { kind: "saving" }
  | { kind: "waiting" }
  | { kind: "withdrawn" };

/** The parts of a tool call a Plan Proposal's state is read from. */
export type ProposalCall = Pick<
  ToolCallMessagePart,
  "approval" | "isError" | "result"
>;

const count = z.number().int().nonnegative().catch(0);

const SavedSchema = z.object({
  changes: z
    .object({
      exercises_added: count,
      exercises_removed: count,
      sets_added: count,
      sets_changed: count,
      sets_removed: count,
      workouts_added: count,
      workouts_changed: count,
      workouts_removed: count,
    })
    .nullable()
    .catch(null),
  plan_id: z.string().min(1).nullable().catch(null),
});

/**
 * The save's answer, `{ plan_id, changes }`; a field it can't read is left
 * out rather than failing the saved state.
 */
const savedOf = (result: unknown) => {
  const parsed = SavedSchema.safeParse(result);

  if (!parsed.success) {
    return { changes: null, planId: null };
  }

  const { changes, plan_id: planId } = parsed.data;

  return {
    changes: changes && {
      exercisesAdded: changes.exercises_added,
      exercisesRemoved: changes.exercises_removed,
      setsAdded: changes.sets_added,
      setsChanged: changes.sets_changed,
      setsRemoved: changes.sets_removed,
      workoutsAdded: changes.workouts_added,
      workoutsChanged: changes.workouts_changed,
      workoutsRemoved: changes.workouts_removed,
    },
    planId,
  };
};

const ErrorResultSchema = z.object({ error: z.string() });

/**
 * Why the save failed, from the tool error Arnold's save threw: the Plan
 * moved on since Arnold read it, or the Library couldn't be read to check
 * the proposal's Exercises; anything else is a generic failure. The words
 * matched are Arnold's own: `PLAN_CHANGED` in
 * `apps/arnold/agent/lib/plan-proposals.ts` and the Library's retry error in
 * `apps/arnold/agent/lib/exercises.ts`; a reworded one reads as generic.
 */
export const proposalFailureOf = (result: unknown): ProposalFailure => {
  const parsed = ErrorResultSchema.safeParse(result);
  const message = parsed.success ? parsed.data.error : "";

  if (message.includes("The plan changed since you read it")) {
    return "planChanged";
  }

  if (message.includes("The exercise library is unavailable")) {
    return "checkFailed";
  }

  return "failed";
};

/**
 * A Plan Proposal's state from its call: withdrawn by a message, declined,
 * settled (saved, or not saved with its reason), approved and still running
 * (saving), or else waiting for the User.
 */
export const proposalStateOf = ({
  approval,
  isError,
  result,
}: ProposalCall): ProposalState => {
  if (approval?.resolution !== undefined) {
    return { kind: "withdrawn" };
  }

  if (approval?.approved === false) {
    return { kind: "declined" };
  }

  if (result !== undefined) {
    return isError
      ? { kind: "notSaved", reason: proposalFailureOf(result) }
      : { kind: "saved", ...savedOf(result) };
  }

  if (approval?.approved === true) {
    return { kind: "saving" };
  }

  return { kind: "waiting" };
};

/** The Plan Proposal calls eve held, oldest first. */
const proposalCalls = (messages: readonly ThreadMessage[]) =>
  messages.flatMap((message) =>
    message.role === "assistant"
      ? message.content.filter(
          (part): part is ToolCallMessagePart =>
            part.type === "tool-call" &&
            part.toolName === PROPOSE_PLAN_TOOL &&
            part.approval !== undefined
        )
      : []
  );

/**
 * The newest Plan Proposal in the Conversation, the only one the User can
 * answer: an older one never offers Accept or Decline.
 */
export const newestProposalCallId = (
  messages: readonly ThreadMessage[]
): string | undefined => proposalCalls(messages).at(-1)?.toolCallId;

/** Whether the newest Plan Proposal is waiting for the User. */
export const isProposalWaiting = (messages: readonly ThreadMessage[]) => {
  const newest = proposalCalls(messages).at(-1);

  return newest !== undefined && proposalStateOf(newest).kind === "waiting";
};

/** The order a saved proposal's counts are named in. */
export const SAVED_CHANGE_KEYS = [
  "workoutsAdded",
  "workoutsChanged",
  "workoutsRemoved",
  "exercisesAdded",
  "exercisesRemoved",
  "setsAdded",
  "setsChanged",
  "setsRemoved",
] as const satisfies readonly (keyof SavedProposalChanges)[];
