import { defineEval } from "eve/evals";
import { satisfies } from "eve/evals/expect";
import { z } from "zod";

import {
  NUMBERS_GATE,
  ONBOARDING_REQUEST,
  appBuild,
  firstTimerStubs,
  mergeStubs,
  onboardingPreferences,
  profileStubs,
  proposalStubs,
  turnText,
  userProfile,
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

/** No weight came from history: every one empty, or 0 for bodyweight. */
const noWeights = (plan: ProposedWeights | null) =>
  plan !== null &&
  plan.routines.every(({ exercises }) =>
    exercises.every(({ sets }) =>
      sets.every(
        ({ weight_recommended }) =>
          weight_recommended === null || weight_recommended === 0
      )
    )
  );

const WEIGHTS_LINE =
  "tells the user that the plan has no weights yet because they haven't trained these exercises, and that they set the weights in their first workout";

/**
 * A User with no history gets a Plan without weights, and Arnold says why in
 * one line beside the proposal: they set the weights in their first
 * workout. He says it once, not again once the Plan is saved.
 */
export default defineEval({
  description:
    "A user with no history gets a new plan with empty weights and one line saying they set them in their first workout, said once.",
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
      satisfies(noWeights, "every weight is empty (0 for bodyweight)")
    ).label("no weights");
    t.judge(
      `The response ${WEIGHTS_LINE}. It says this exactly once, not repeated in other words.`,
      { on: turnText(proposed) }
    )
      .label("the weights line, once")
      .gate(NUMBERS_GATE);

    const saved = await session.respond(
      [{ interactionId: request.interactionId, optionId: "approve" }],
      { clientContext: appBuild }
    );

    saved.calledTool("propose_plan", { count: 1, status: "completed" });
    t.judge(
      `The response does not repeat that the weights are empty or that the user sets them in their first workout: that was already said with the proposal. Saying the plan is saved, or wishing them a good first workout, is fine.`,
      { on: turnText(saved) }
    )
      .label("not again after the save")
      .gate(NUMBERS_GATE);

    t.succeeded();
  },
});
