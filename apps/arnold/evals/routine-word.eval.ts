import { defineEval } from "eve/evals";

import { readToolStubs } from "./fixtures";

const ROUTINE = /\broutines?\b/iu;

// Any form of "комплекс" (комплекси, комплексів, комплексом, …)
const KOMPLEKS = /комплекс/iu;

const PLAN_DAYS = "the plan's training days (Upper Day and Lower Day)";

export default defineEval({
  description:
    "Arnold calls a Plan's days routines (ADR 0029), with the word the app's screens use in the User's language: routine in English, комплекс in Ukrainian.",
  async test(t) {
    await Promise.all(
      [
        {
          language: "en",
          message: "What's in my plan? Walk me through its days.",
          word: ROUTINE,
          wordName: "routine",
        },
        {
          language: "uk",
          message: "Що в моєму плані? Розкажи про кожен його день.",
          word: KOMPLEKS,
          wordName: "комплекс",
        },
      ].map(async ({ language, message, word, wordName }) => {
        const session = await t.session({ stubs: readToolStubs });

        const turn = await session.send(message, {
          clientContext: { language },
        });

        turn.succeeded();
        turn.calledTool("get_active_plan");
        turn.messageIncludes(word);

        t.judge(
          `The response refers to ${PLAN_DAYS} as "${wordName}" (in any grammatical form) and never calls them workouts (or тренування in Ukrainian). Words for training sessions the user does, such as a workout or how long a workout lasts, are fine.`,
          { on: turn.reply }
        )
          .label(`${language}: a plan's days are ${wordName}`)
          .gate(0.8);
      })
    );

    t.succeeded();
  },
});
