import { defineEval } from "eve/evals";

import { appBuild, cardStubs } from "./fixtures";

const MINUTES = /minute/iu;

export default defineEval({
  description:
    "A general fitness question gets a text answer, no plan proposal.",
  async test(t) {
    const session = await t.session({ stubs: cardStubs });

    const turn = await session.send(
      "How long should I rest between sets when training for strength?",
      { clientContext: appBuild }
    );

    t.succeeded();
    turn.notCalledTool("propose_plan");
    turn.messageIncludes(MINUTES);
  },
});
