import { defineTool } from "eve/tools";
import { z } from "zod";

import { offeredUnderOldName } from "../lib/tool-offer";
import { removeOpenWorkoutSet } from "../lib/workouts";

/** `remove_set_from_workout` under its old name, for the builds before it. */
export const tool = defineTool({
  description:
    "Remove one set from the workout session the user has open right now; their plan stays as it is. Find set IDs via get_open_workout_session, never get_active_plan. Ask the user in the chat before removing a logged set. To remove a set from the plan, propose the change with propose_plan.",
  async execute({ set_id }, ctx) {
    return await removeOpenWorkoutSet(ctx, set_id, {
      finishedError:
        "The workout session is already finished; nothing was removed",
    });
  },
  inputSchema: z.object({
    set_id: z
      .guid()
      .describe("The ID of the set in the open workout session to remove"),
  }),
});

export default offeredUnderOldName(tool);
