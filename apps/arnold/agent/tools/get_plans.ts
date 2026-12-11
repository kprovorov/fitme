import { asUser } from "@fitme/db";
import { listPlans } from "@fitme/services/plans";
import { defineTool } from "eve/tools";
import { z } from "zod";

import { requireConversationOwner } from "../lib/owner";
import { planWithoutCovers } from "../lib/plans";

export default defineTool({
  description:
    "List all the user's plans with their names, goals, active status and routines (each routine one of the plan's training days, in rotation order)",
  async execute(_input, ctx) {
    const userId = requireConversationOwner(ctx.session.auth);

    const plans = await asUser(
      userId,
      async (tx) => await listPlans(tx, userId)
    );

    // No Routine's cover, which the services may still answer (ADR 0030)
    return plans.map(planWithoutCovers);
  },
  inputSchema: z.object({}),
});
