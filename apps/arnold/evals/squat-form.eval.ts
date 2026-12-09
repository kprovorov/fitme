import { defineEval } from "eve/evals";

import { appBuild, cardStubs } from "./fixtures";

const A_COMMON_MISTAKE = /knee|heel|back/iu;

export default defineEval({
  description:
    "A form question reads the Exercise's guide from the library and answers from it, with no plan proposal.",
  async test(t) {
    const session = await t.session({ stubs: cardStubs });

    const turn = await session.send(
      "How do I do a back squat with good form?",
      {
        clientContext: appBuild,
      }
    );

    t.succeeded();
    turn.calledTool("get_exercise_guide");
    turn.notCalledTool("propose_plan");
    turn.messageIncludes(A_COMMON_MISTAKE);
  },
});
