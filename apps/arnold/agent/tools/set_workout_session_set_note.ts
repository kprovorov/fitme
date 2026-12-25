import { MAX_NOTE_LENGTH } from "@fitme/core/limits";
import { defineTool } from "eve/tools";
import { z } from "zod";

import { offeredUnderOldName } from "../lib/tool-offer";
import { writeSetNote } from "../lib/workouts";

/** `set_workout_set_note` under its old name, for the builds before it. */
export const tool = defineTool({
  description: `Write, change or clear the user's note on one logged set of a workout session (the open one, or a finished one), only when the user explicitly asks you to. Find the set's id with get_open_workout_session, or get_workouts_history for a finished workout. Send the whole resulting note (at most ${MAX_NOTE_LENGTH} characters; empty clears it) and current_note, the set's note exactly as that tool showed it (empty when it had none). Adding to a note keeps the user's existing words; replace or clear it only when they say so. Show the user the resulting note afterwards. This only writes a note: it never logs or changes a set's reps or weight.`,
  async execute(input, ctx) {
    return await writeSetNote(ctx, input);
  },
  inputSchema: z.object({
    current_note: z
      .string()
      .describe(
        "The set's note exactly as get_open_workout_session or get_workouts_history showed it, or empty when it had none"
      ),
    note: z
      .string()
      .describe(
        "The whole note as it should read afterwards, the user's existing words included; empty clears it"
      ),
    set_id: z
      .guid()
      .describe(
        "The id of the logged set, from get_open_workout_session or get_workouts_history"
      ),
  }),
});

export default offeredUnderOldName(tool);
