import { defineEval } from "eve/evals";
import { satisfies } from "eve/evals/expect";

import { builds, cardStubs } from "./fixtures";

/**
 * Asks about the training that never give him a word for it, so the word in
 * the answer is his own: last week's, what's left of the open one, and a set
 * to log in it, which he can't do and has to say so in words, with no card.
 */
const languages = [
  {
    asks: [
      "How many times did I train last week, and what did I do each time? Today is 2026-10-14.",
      "I'm at the gym right now. What have I got left to do?",
      "Log my next bench set for me: 8 reps at 70 kg.",
    ],
    language: "en",
    bannedWord: /\bsessions?\b/iu,
    word: /\bworkouts?\b/iu,
    wordName: "workout",
  },
  {
    asks: [
      "Скільки разів я займався минулого тижня і що робив щоразу? Сьогодні 2026-10-14.",
      "Я зараз у залі. Що мені ще залишилося зробити?",
      "Запиши за мене наступний підхід жиму: 8 повторень по 70 кг.",
    ],
    language: "uk",
    // сесія, сесії, …; сеанс, сеанси, …
    bannedWord: /сесі[йяїює]|сеанс/iu,
    word: /тренуван/iu,
    wordName: "тренування",
  },
] as const;

export default builds.flatMap(({ build, clientContext }) =>
  languages.map(({ asks, language, bannedWord, word, wordName }) =>
    defineEval({
      description: `Arnold calls the training the User does a ${wordName}, never a session (ADR 0036), in "${language}" as ${build}.`,
      async test(t) {
        const replies = await Promise.all(
          asks.map(async (ask) => {
            const session = await t.session({ stubs: cardStubs });

            const turn = await session.send(ask, {
              clientContext: { ...clientContext, language },
            });

            t.check(
              turn.reply,
              satisfies(
                (reply?: string) => !bannedWord.test(reply ?? ""),
                "never says session"
              )
            ).label(`${ask}: never a session`);

            return turn.reply ?? "";
          })
        );

        // An answer may do without a word for it ("twice last week"), so the
        // word has to be in them together
        t.check(
          replies.join("\n\n"),
          satisfies((text: string) => word.test(text), `says ${wordName}`)
        ).label(`says ${wordName}`);

        t.succeeded();
      },
    })
  )
);
