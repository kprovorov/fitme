import { defineTool } from "eve/tools";
import { z } from "zod";

import { offeredForCard } from "../lib/tool-offer";
import { removeOpenWorkoutSet } from "../lib/workouts";

export const tool = defineTool({
  description:
    "Remove one set from the workout the user has open right now; their plan stays as it is. Find set IDs via get_open_workout, never get_active_plan. Ask the user in the chat before removing a logged set. To remove a set from the plan, propose the change with propose_plan.",
  async execute({ set_id }, ctx) {
    return await removeOpenWorkoutSet(ctx, set_id, {
      finishedError: "The workout is already finished; nothing was removed",
    });
  },
  inputSchema: z.object({
    set_id: z
      .guid()
      .describe("The ID of the set in the open workout to remove"),
  }),
});

export default offeredForCard("workout", tool);
