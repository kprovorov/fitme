import type {
  ThreadMessage,
  ToolCallMessagePart,
} from "@assistant-ui/react-native";
import { z } from "zod";

import type { PlanProposalProperties } from "~/lib/analytics";
import { parseNewPlanProposal, parsePlanProposal } from "~/lib/plan-proposal";
import type { ProposedRoutine } from "~/lib/plan-proposal";

/** The tool whose held call is a Plan Proposal (ADR 0027). */
export const PROPOSE_PLAN_TOOL = "propose_plan";

/** What a saved Plan Proposal changed, as Arnold's save answered it. */
export interface SavedProposalChanges {
  exercisesAdded: number;
  exercisesRemoved: number;
  routinesAdded: number;
  routinesChanged: number;
  routinesRemoved: number;
  setsAdded: number;
  setsChanged: number;
  setsRemoved: number;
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

/** A Routine count, `undefined` when the answer doesn't send it this way. */
const routineCount = z.number().int().nonnegative().optional().catch(undefined);

const SavedSchema = z.object({
  changes: z
    .object({
      exercises_added: count,
      exercises_removed: count,
      routines_added: routineCount,
      routines_changed: routineCount,
      routines_removed: routineCount,
      sets_added: count,
      sets_changed: count,
      sets_removed: count,
      workouts_added: routineCount,
      workouts_changed: routineCount,
      workouts_removed: routineCount,
    })
    .nullable()
    .catch(null),
  plan_id: z.string().min(1).nullable().catch(null),
});

/**
 * The save's answer, `{ plan_id, changes }`; a field it can't read is left
 * out rather than failing the saved state. Its Routine counts are read under
 * either name (ADR 0029): `routines_*`, or the `workouts_*` Arnold answers
 * until the contract and a saved Conversation can hold for good.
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
      routinesAdded: changes.routines_added ?? changes.workouts_added ?? 0,
      routinesChanged:
        changes.routines_changed ?? changes.workouts_changed ?? 0,
      routinesRemoved:
        changes.routines_removed ?? changes.workouts_removed ?? 0,
      setsAdded: changes.sets_added,
      setsChanged: changes.sets_changed,
      setsRemoved: changes.sets_removed,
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

/**
 * What a Plan Proposal's events carry (ADR 0026, ADR 0027): whether it is a
 * new Plan or a change, and how many Routines, Exercises and sets it sends
 * (for a change, the Routines it changes or adds), whichever names it sends
 * them under. Counts only, never a name, a slug or a weight; `null` for an
 * input the card can't draw either.
 */
export const planProposalProperties = (
  input: unknown
): PlanProposalProperties | null => {
  const change = parsePlanProposal(input);
  const newPlan = change === null ? parseNewPlanProposal(input) : null;

  const routines: ProposedRoutine[] | undefined =
    change?.routines ?? newPlan?.routines;

  if (routines === undefined) {
    return null;
  }

  const exercises = routines.flatMap((routine) => routine.exercises);

  return {
    exercise_count: exercises.length,
    kind: change === null ? "new_plan" : "change",
    set_count: exercises.reduce(
      (total, exercise) => total + exercise.sets.length,
      0
    ),
    workout_count: routines.length,
  };
};

/** A Plan Proposal of the Conversation, as the app follows it live. */
export interface ProposalInConversation {
  /** The Plan a saved proposal saved: the one it changed, or the new one. */
  planId: string | null;
  properties: PlanProposalProperties;
  state: ProposalState["kind"];
  toolCallId: string;
}

/**
 * Every Plan Proposal eve held in the Conversation, oldest first, with its
 * state and its events' properties; one whose input the card can't draw is
 * left out, as the card draws nothing for it.
 */
export const proposalsInConversation = (
  messages: readonly ThreadMessage[]
): ProposalInConversation[] =>
  proposalCalls(messages).flatMap((call) => {
    const properties = planProposalProperties(call.args);

    if (properties === null) {
      return [];
    }

    const state = proposalStateOf(call);
    const savedPlanId = state.kind === "saved" ? state.planId : null;
    const changedPlanId = parsePlanProposal(call.args)?.planId ?? null;

    return [
      {
        planId: savedPlanId ?? changedPlanId,
        properties,
        state: state.kind,
        toolCallId: call.toolCallId,
      },
    ];
  });

/** The order a saved proposal's counts are named in. */
export const SAVED_CHANGE_KEYS = [
  "routinesAdded",
  "routinesChanged",
  "routinesRemoved",
  "exercisesAdded",
  "exercisesRemoved",
  "setsAdded",
  "setsChanged",
  "setsRemoved",
] as const satisfies readonly (keyof SavedProposalChanges)[];
