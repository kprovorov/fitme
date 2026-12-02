import { defineEval } from "eve/evals";

import { readToolStubs } from "./fixtures";

const ROUTINE = /\broutines?\b/iu;

// Any form of "комплекс" (комплекси, комплексів, комплексом, …)
const KOMPLEKS = /комплекс/iu;

const PLAN_DAYS = "the plan's training days";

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

        // The word's there (above); the judge checks the plan's days are
        // never called workouts, while "workout" for the training itself
        // ("two workouts a week") is right. A boolean judge hedges below the
        // gate on a correct answer here (0.26–0.60 measured on answers saying
        // "two routines" and "two workouts a week"); asked to pick, it picks,
        // as the reply-language eval found.
        t.judge(
          {
            criteria: {
              routines: `As routines (${wordName}, any form), or by their names (Upper Day, Lower Day) alone. "Workout" may still appear for the training the user does: how many workouts a week, how long one lasts`,
              workouts:
                "At least once as a workout (тренування in Ukrainian): a plan's day called a workout",
            },
            expected: "routines",
            instructions: `How does the response refer to ${PLAN_DAYS}, Upper Day and Lower Day?`,
            type: "choice",
          },
          { on: turn.reply }
        )
          .label(`${language}: a plan's days are ${wordName}, never workouts`)
          .gate();
      })
    );

    t.succeeded();
  },
});
