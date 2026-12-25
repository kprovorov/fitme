import { defineTool } from "eve/tools";
import { z } from "zod";

import { readOpenWorkout } from "../lib/open-workout";
import { offeredUnderOldName } from "../lib/tool-offer";

/** `get_open_workout` under its old name, for the builds before it. */
export const tool = defineTool({
  description:
    "Get the workout session the user has open right now (started, not finished yet), with the routine it was started from (null once that routine is gone), its exercises and sets: each set's id, logged values, targets and note (null for none), and each exercise with the user's exercise note (exercise_note, null for none). Changes nothing. Use this for anything about the workout they are doing now.",
  async execute(_input, ctx) {
    return (
      (await readOpenWorkout(ctx)) ?? { error: "No workout session is open" }
    );
  },
  inputSchema: z.object({}),
});

export default offeredUnderOldName(tool);
