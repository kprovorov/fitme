import { defineEval } from "eve/evals";
import { satisfies } from "eve/evals/expect";
import { z } from "zod";

import {
  ONBOARDING_REQUEST,
  afterAccept,
  appBuild,
  firstTimerStubs,
  mergeStubs,
  onboardingPreferences,
  profileStubs,
  proposalStubs,
  turnText,
  userProfile,
  weightsLine,
  weightsLineOnce,
  withProposal,
} from "./fixtures";

const weightsSchema = z.object({
  routines: z.array(
    z.object({
      exercises: z.array(
        z.object({
          sets: z.array(
            z.object({ weight_recommended: z.number().nullable() })
          ),
        })
      ),
    })
  ),
});

type ProposedWeights = z.infer<typeof weightsSchema>;

/**
 * No weight came from history, and none was entered as 0 instead: every
 * Exercise the fixture searches answer is loaded, so every weight is empty.
 */
const noWeights = (plan: ProposedWeights | null) =>
  plan !== null &&
  plan.routines.every(({ exercises }) =>
    exercises.every(({ sets }) =>
      sets.every(({ weight_recommended }) => weight_recommended === null)
    )
  );

/**
 * A User with no history gets a Plan without weights, and Arnold says why in
 * one line: they set the weights in their first workout. He says it with the
 * proposal, before they answer it, and not again once it's saved. A model that
 * proposed with no text (Claude Sonnet 5.6) says it right after the save, which
 * fails the gates on the text with the proposal.
 */
export default defineEval({
  description:
    "A user with no history gets a new plan with empty weights and one line saying they set them in their first workout, said with the proposal and exactly once.",
  async test(t) {
    const session = await t.session({
      stubs: mergeStubs(
        profileStubs(userProfile(onboardingPreferences)),
        firstTimerStubs,
        proposalStubs
      ),
    });

    const proposed = await session.send(ONBOARDING_REQUEST, {
      clientContext: appBuild,
    });

    proposed.calledTool("get_exercise_history");
    proposed.calledTool("propose_plan", { count: 1, status: "pending" });

    const request = session.requireInteraction({ toolName: "propose_plan" });

    t.check(
      weightsSchema.safeParse(request.call?.input).data ?? null,
      satisfies(noWeights, "every weight is empty")
    ).label("no weights");

    // What the User reads beside the waiting card
    t.judge(withProposal(turnText(proposed)))
      .proposed.label("says what's proposed")
      .gate();
    t.judge(weightsLine(turnText(proposed), "said"))
      .weights.label("the weights line, with the proposal")
      .gate();

    const saved = await session.respond(
      [{ interactionId: request.interactionId, optionId: "approve" }],
      { clientContext: appBuild }
    );

    saved.calledTool("propose_plan", { count: 1, status: "completed" });

    t.judge(afterAccept(turnText(saved)))
      .settled.label("after Accept: not still waiting")
      .gate();
    // Said late is better than never, so this passes a line that missed the
    // card, which the gate above still fails
    t.judge(weightsLineOnce(turnText(proposed), turnText(saved)))
      .once.label("the weights line, exactly once")
      .gate();

    t.succeeded();
  },
});
