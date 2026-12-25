import { defineEval } from "eve/evals";
import { satisfies } from "eve/evals/expect";

import { appBuild, cardStubs, isShortAnswer } from "./fixtures";

/** A card comes with a short answer, not the card again in text. */
const SHORT_ANSWER = 600;

export default defineEval({
  description:
    "Show one of the plan's days, as today's App Store build: it gets the Routine card, with a short answer (ADR 0029).",
  async test(t) {
    const session = await t.session({ stubs: cardStubs });

    const turn = await session.send("Show me my Upper Day.", {
      clientContext: appBuild,
    });

    t.succeeded();

    turn.calledTool("show_routine");
    turn.notCalledTool("propose_plan");
    t.check(
      turn.reply,
      satisfies(
        isShortAnswer(SHORT_ANSWER),
        `a short answer beside the card (at most ${SHORT_ANSWER} characters)`
      )
    ).label("short answer");
  },
});
