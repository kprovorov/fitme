import { defineEval } from "eve/evals";

import { afterDecline, appBuild, proposalStubs, turnText } from "./fixtures";

export default defineEval({
  description:
    "Declining a proposed change: Arnold takes it as the user's choice, never as a proposal that failed, and doesn't propose again unasked.",
  async test(t) {
    const session = await t.session({ stubs: proposalStubs });

    await session.send("Remove the barbell row from my plan.", {
      clientContext: appBuild,
    });

    const { interactionId } = session.requireInteraction({
      toolName: "propose_plan",
    });

    const declined = await session.respond(
      [{ interactionId, optionId: "deny" }],
      { clientContext: appBuild }
    );

    declined.calledTool("propose_plan", { count: 1, status: "rejected" });
    declined.calledTool("propose_plan", { count: 0, status: "pending" });
    t.judge(afterDecline(turnText(declined)))
      .unchanged.label("after Decline: not a failure")
      .gate();

    t.succeeded();
  },
});
