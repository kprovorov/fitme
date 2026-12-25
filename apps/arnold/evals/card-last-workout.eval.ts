import { defineEval } from "eve/evals";
import { satisfies } from "eve/evals/expect";

import { builds, cardStubs, isShortAnswer } from "./fixtures";

/** A card comes with a short answer, not every set again in text. */
const SHORT_ANSWER = 700;

export default builds.map(({ build, clientContext, showLastWorkout }) =>
  defineEval({
    description: `How was my last workout, as ${build}: reads the history and shows the latest Workout as a card.`,
    async test(t) {
      const session = await t.session({ stubs: cardStubs });

      const turn = await session.send("How was my last workout?", {
        clientContext,
      });

      t.succeeded();
      turn.calledTool("get_workouts_history");
      turn.calledTool(showLastWorkout.tool, { input: showLastWorkout.input });
      t.check(
        turn.reply,
        satisfies(
          isShortAnswer(SHORT_ANSWER),
          `a short answer beside the card (at most ${SHORT_ANSWER} characters)`
        )
      ).label("short answer");
    },
  })
);
