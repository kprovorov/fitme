import { defineEval } from "eve/evals";

import { afterAccept, appBuild, proposalStubs, turnText } from "./fixtures";

export default defineEval({
  description:
    "Accepting a proposed change: once it's saved, Arnold says so or says nothing, never that it still waits.",
  async test(t) {
    const session = await t.session({ stubs: proposalStubs });

    await session.send("Add one more set to the bench press in my plan.", {
      clientContext: appBuild,
    });

    const { interactionId } = session.requireInteraction({
      toolName: "propose_plan",
    });

    const accepted = await session.respond(
      [{ interactionId, optionId: "approve" }],
      { clientContext: appBuild }
    );

    accepted.calledTool("propose_plan", { count: 1, status: "completed" });
    accepted.calledTool("propose_plan", { count: 0, status: "pending" });
    t.judge(afterAccept(turnText(accepted)))
      .settled.label("after Accept: not still waiting")
      .gate();

    t.succeeded();
  },
});
