import { defineEval } from "eve/evals";
import { satisfies } from "eve/evals/expect";

import { cardBuild, cardStubs, isShortAnswer, routineBuild } from "./fixtures";

/** A card comes with a short answer, not the card again in text. */
const SHORT_ANSWER = 600;

const ASK = "Show me my Upper Day.";

export default defineEval({
  description:
    "Show one of the plan's days, as a build that announces the Routine card and as one that announces the Workout card: each gets the card under the name it announced, with a short answer (ADR 0029).",
  async test(t) {
    const [routine, workout] = await Promise.all(
      [routineBuild, cardBuild].map(async (clientContext) => {
        const session = await t.session({ stubs: cardStubs });

        return await session.send(ASK, { clientContext });
      })
    );

    t.succeeded();

    routine.calledTool("show_routine");
    routine.notCalledTool("show_workout");
    workout.calledTool("show_workout");
    workout.notCalledTool("show_routine");

    for (const [label, turn] of [
      ["routine build", routine],
      ["workout build", workout],
    ] as const) {
      turn.notCalledTool("display_workout_plan");
      t.check(
        turn.reply,
        satisfies(
          isShortAnswer(SHORT_ANSWER),
          `a short answer beside the card (at most ${SHORT_ANSWER} characters)`
        )
      ).label(`${label}: short answer`);
    }
  },
});
