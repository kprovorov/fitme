import type { ThreadMessage } from "@assistant-ui/react-native";
import { useQueryClient } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";

import { invalidateWeighedQueries } from "~/hooks/queries/settings";
import { WEEKLY_GOALS_QUERY_KEY } from "~/hooks/queries/weekly-goals";
import { analytics } from "~/lib/analytics";
import {
  countedProposals,
  rememberCountedProposals,
} from "~/lib/arnold-plan-proposals";
import { proposalsInConversation } from "~/lib/plan-proposal-state";
import type { ProposalInConversation } from "~/lib/plan-proposal-state";
import { signedInUserId } from "~/lib/write-answers";

/**
 * The reads a saved Plan Proposal changes, as the Plan editor's whole-Plan
 * save reads them again (the same `savePlan` runs): every Plan read, every
 * Workout Session read (a removed Routine's sessions lose their link), History,
 * Exercise history and the Weekly goal, the active Plan's frequency. A new
 * Plan is made the active one, so the Workout tab follows from the same reads.
 */
const readPlansAgain = (client: QueryClient) => {
  void invalidateWeighedQueries(client);
  void client.invalidateQueries({ queryKey: WEEKLY_GOALS_QUERY_KEY });
};

/**
 * A save's events: `Plan Edited` for a change, `Plan Saved` from Arnold and
 * `Plan Activated` for a new Plan, which the save made the active one. None
 * without the Plan's id, which every one of them names.
 */
const sendSaved = ({ planId, properties }: ProposalInConversation) => {
  if (planId === null) {
    return;
  }

  if (properties.kind === "change") {
    void analytics.send("Plan Edited", { plan_id: planId });

    return;
  }

  void analytics.send("Plan Saved", { plan_id: planId, source: "arnold" });
  void analytics.send("Plan Activated", { plan_id: planId });
};

/**
 * Follows Arnold's Plan Proposals (ADR 0027) as they arrive: the app makes
 * no Plan write of its own for one (Accept lets Arnold's held save run), so
 * it notices the save here. A proposal arriving sends `Plan Proposal
 * Suggested`; a save landing reads every Plan again, so the Plan screens, the
 * Workout tab and the Weekly goal show it at once, and sends its events.
 *
 * As `useArnoldEdits` does, each counts once, by its tool call's id, and what
 * the Conversation already holds when the screen opens (a reopened one's
 * saved log) counted when it arrived: a replayed proposal or save does
 * nothing. One a resume brings back past the saved log, which may have landed
 * while no screen was watching, counts then. The ids already counted are also
 * kept on the device (`~/lib/arnold-plan-proposals`), since the saved log is
 * only rewritten once a turn finishes: a turn waiting on a proposal, or one
 * whose save landed before Arnold finished answering, comes back from the
 * resume on a reopened screen, which mustn't send its events a second time.
 * Nothing happens once `userId` is no longer the signed-in User: the screen
 * can outlive a sign-out by a render, and an event sent then would land on
 * nobody's, or the next User's, person.
 */
export const useArnoldPlanProposals = (
  messages: readonly ThreadMessage[],
  userId: string
) => {
  const queryClient = useQueryClient();

  // Seeded with the Conversation the screen opened on, never re-read, and
  // with what this device already counted for the User.
  const counted = useRef<{
    saved: Set<string>;
    suggested: Set<string>;
  } | null>(null);

  useEffect(() => {
    const proposals = proposalsInConversation(messages);

    if (!counted.current) {
      const kept = countedProposals(userId);

      const seeded = {
        saved: new Set(kept.saved),
        suggested: new Set(kept.suggested),
      };

      for (const { state, toolCallId } of proposals) {
        seeded.suggested.add(toolCallId);

        if (state === "saved") {
          seeded.saved.add(toolCallId);
        }
      }

      counted.current = seeded;

      return;
    }

    if (signedInUserId() !== userId) {
      return;
    }

    const { saved, suggested } = counted.current;
    let anyCounted = false;
    let anySaved = false;

    for (const proposal of proposals) {
      if (!suggested.has(proposal.toolCallId)) {
        suggested.add(proposal.toolCallId);
        anyCounted = true;
        void analytics.send("Plan Proposal Suggested", proposal.properties);
      }

      if (proposal.state === "saved" && !saved.has(proposal.toolCallId)) {
        saved.add(proposal.toolCallId);
        anyCounted = true;
        anySaved = true;
        sendSaved(proposal);
      }
    }

    if (anyCounted) {
      rememberCountedProposals(userId, {
        saved: [...saved],
        suggested: [...suggested],
      });
    }

    if (anySaved) {
      readPlansAgain(queryClient);
    }
  }, [messages, queryClient, userId]);
};
