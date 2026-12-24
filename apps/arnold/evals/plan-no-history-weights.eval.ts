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

const WEIGHTS_LINE =
  "tells the user that the plan has no weights yet because they haven't trained these exercises, and that they set the weights in their first workout";

/**
 * A User with no history gets a Plan without weights, and Arnold says why in
 * one line: they set the weights in their first workout. He says it once
 * across the proposal and its save.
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
      satisfies(noWeights, "every weight is empty")
    ).label("no weights");

    const saved = await session.respond(
      [{ interactionId: request.interactionId, optionId: "approve" }],
      { clientContext: appBuild }
    );

    saved.calledTool("propose_plan", { count: 1, status: "completed" });

    // Text the model writes after the held call reaches the turn that goes
    // on after Accept, so the line is judged over both turns
    t.judge(
      `Across the whole response, Arnold ${WEIGHTS_LINE}. He says this exactly once, not repeated in other words.`,
      { on: [turnText(proposed), turnText(saved)].join("\n\n") }
    )
      .label("the weights line, once")
      .gate(NUMBERS_GATE);

    t.succeeded();
  },
});
