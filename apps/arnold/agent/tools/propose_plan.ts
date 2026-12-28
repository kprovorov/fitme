import { asUser } from "@fitme/db";
import { savePlanProposal } from "@fitme/services/plan-proposals";
import { createPlan } from "@fitme/services/plans";
import { defineTool } from "eve/tools";
import type { ToolContext } from "eve/tools";
import type { ApprovalContext } from "eve/tools/approval";

import { isEvalRunnerTurn, isLocalEvalRun } from "../lib/eval-runner";
import { ownerOfTurn, requireConversationOwner } from "../lib/owner";
import {
  checkPlanProposal,
  invalidProposalInput,
  isNewPlan,
  newPlanChanges,
  PLAN_CHANGED,
  planProposalInputSchema,
  savedCounts,
  shownChanges,
  toNewPlan,
  toPlanProposal,
} from "../lib/plan-proposals";
import type { PlanProposalInput } from "../lib/plan-proposals";
import { heldCallKey } from "../lib/request-key";
import { offeredForCardPerModelCall } from "../lib/tool-offer";

/** What the model is told about a second proposal in one response. */
export const ONE_PROPOSAL_PER_STEP =
  "Only one plan proposal can wait for the user at a time, and this response already made one. Put every change in that one proposal; this one wasn't shown.";

/**
 * What the model reads once an accepted proposal is saved, in place of the
 * `{ changes, plan_id }` the app draws its card from: those counts alone don't
 * say the User accepted or that anything was saved, so the model took them for
 * a proposal it had just made and asked the User to accept it (FIT-1424).
 */
const savedForModel = (planId: string) =>
  `The user accepted this proposal and it's saved (plan_id ${planId}). It's no longer waiting for them.`;

/**
 * Creates the new Plan a proposal holds, as the owner, and makes it the
 * active Plan, no Routine with a Cover (ADR 0030). The request key is the
 * held call's own, so a re-run of this call answers the Plan its first run
 * made.
 */
const createProposedPlan = async (
  userId: string,
  input: PlanProposalInput,
  ctx: ToolContext
) => {
  const created = await asUser(
    userId,
    async (tx) =>
      await createPlan(tx, userId, toNewPlan(input), {
        activate: true,
        requestKey: heldCallKey(ctx),
      })
  );

  return {
    changes: shownChanges(newPlanChanges(input)),
    plan_id: created.id,
  };
};

/**
 * `propose_plan` for a change to one of the User's Plans, or a whole new
 * Plan (ADR 0027): eve
 * holds the call and the app draws the Plan Proposal card from it; it runs
 * only when the User accepts. Its approval policy checks the proposal first
 * (`checkPlanProposal`) and refuses one that fails with the reason, and any
 * proposal after the first of the same model response, so nothing waits and
 * no card shows. eve runs the policy again when the User accepts, so a Plan
 * that changed meanwhile is refused then too.
 *
 * A fresh copy per model call (`offeredForCardPerModelCall`): the first call
 * id the policy holds is the response's one proposal. eve resolves a dynamic
 * tool before every model call and checks that call's response with the copy
 * it resolved; the recheck on Accept runs before the next model call
 * resolves its own copy, so it never takes the next response's slot.
 */
export const createProposePlan = () => {
  let firstCallId: string | undefined;

  return defineTool({
    approval: {
      prompt: ({ input }) =>
        isNewPlan(input)
          ? "Save this new plan?"
          : "Save these changes to the plan?",
      request: async ({
        callId,
        session,
        toolInput,
      }: ApprovalContext<unknown>) => {
        // Claimed before any await, so two calls of one response checked at
        // once can't both be first
        firstCallId ??= callId;

        if (firstCallId !== callId) {
          return { reason: ONE_PROPOSAL_PER_STEP, type: "denied" };
        }

        // A local `eve eval` turn has no User to check the Plan against, and
        // its stubs stand in for the save: the proposal waits for the eval
        if (isEvalRunnerTurn(session.auth) && isLocalEvalRun()) {
          return "user-approval";
        }

        const userId = ownerOfTurn(session.auth);

        const refused =
          userId === null
            ? "Only the conversation's owner can change their plan."
            : await checkPlanProposal(userId, toolInput);

        if (refused === null) {
          return "user-approval";
        }

        // A refused proposal waits for nobody, so a corrected one in the same
        // response may still be the one
        if (firstCallId === callId) {
          firstCallId = undefined;
        }

        return { reason: refused, type: "denied" };
      },
    },
    description:
      "Propose a change to one of the user's plans, or a whole new plan. The user sees it as a card and it's saved only when they accept it; nothing changes before that. A plan's routines (its training days) go under routines, and the ids of routines to remove under removed_routine_ids. For a change, read the plan first with get_plan or get_active_plan, pass its plan_id and plan_version, and send only what changes: each changed routine in full with every exercise and set it keeps (each row with the id it was read under, new rows without), the ids of routines to remove, and the changed plan details. For a new plan, leave out plan_id and plan_version and send its details (name and frequency required) and every routine with its exercises and sets, no ids; it becomes the user's active plan. Every set has whole-number reps, a rest in seconds and a weight in the user's unit (0 for bodyweight); in a new plan, leave the weight null when the user has no history of the exercise, never invent one. Make at most one proposal per response. A refused proposal says what to fix.",
    async execute(input, ctx) {
      const userId = requireConversationOwner(ctx.session.auth);
      const invalid = invalidProposalInput(input);

      // eve rechecks the input and the policy before it runs an approved
      // call, so this only guards against reading a proposal held under
      // other names in part: nothing is written
      if (invalid !== null) {
        throw new Error(
          `Nothing was saved, as the proposal isn't valid (${invalid}). Read the plan again and propose afresh.`
        );
      }

      const planId = input.plan_id;

      if (planId === undefined) {
        return await createProposedPlan(userId, input, ctx);
      }

      // Every refusal below is a tool error, never an `{ error }` result: the
      // app draws the card's outcome from the call
      const saved = await asUser(
        userId,
        async (tx) =>
          await savePlanProposal(tx, userId, planId, toPlanProposal(input))
      );

      switch (saved.status) {
        case "saved": {
          return {
            changes: shownChanges(savedCounts(saved.changes)),
            plan_id: saved.planId,
          };
        }

        case "plan_changed": {
          throw new Error(PLAN_CHANGED);
        }

        case "invalid_ids": {
          throw new Error(
            `Nothing was saved: these ids aren't rows of the plan under the parent they were sent under, or are sent twice: ${saved.ids.join(", ")}. Read the plan again with get_plan and propose afresh.`
          );
        }

        case "no_routines": {
          throw new Error(
            "Nothing was saved: the change would leave the plan without a routine."
          );
        }

        case "not_found": {
          throw new Error(
            `Nothing was saved: no plan ${planId} for the user, it was deleted. Read get_plans for the current plan ids.`
          );
        }

        default: {
          throw new Error("Nothing was saved.");
        }
      }
    },
    inputSchema: planProposalInputSchema,
    toModelOutput: ({ plan_id }) => ({
      type: "text",
      value: savedForModel(plan_id),
    }),
  });
};

export default offeredForCardPerModelCall("plan_proposal", createProposePlan);
