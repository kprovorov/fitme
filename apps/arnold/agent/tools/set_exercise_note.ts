import { MAX_NOTE_LENGTH } from "@fitme/core/limits";
import { cleanNote } from "@fitme/core/notes";
import type { NoteRefusal } from "@fitme/core/notes";
import { asUser } from "@fitme/db";
import { setExerciseNote } from "@fitme/services/exercise-notes";
import { defineTool } from "eve/tools";
import { z } from "zod";

import { exerciseSlugSchema, noteExerciseSlug } from "../lib/exercises";
import { requireConversationOwner } from "../lib/owner";

const NOTHING_SAVED = "nothing was saved";

const refusals: Record<NoteRefusal, string> = {
  nul: `The note holds a NUL character, which a note can't contain; ${NOTHING_SAVED}.`,
  too_long: `The note is over ${MAX_NOTE_LENGTH} characters; ${NOTHING_SAVED}. Don't shorten it yourself: tell the user it doesn't fit and ask what to cut.`,
};

export default defineTool({
  description: `Write, change or clear the user's note on an exercise, only when the user explicitly asks you to. Send the whole resulting note (at most ${MAX_NOTE_LENGTH} characters; empty clears it) and current_note, the note exactly as list_exercise_notes showed it (empty when there was none). Adding to a note keeps the user's existing words; replace or clear it only when they say so. Show the user the resulting note afterwards.`,
  async execute({ current_note, exercise_slug, note }, ctx) {
    const userId = requireConversationOwner(ctx.session.auth);
    const cleaned = cleanNote(note);

    if (!cleaned.ok) {
      return { error: refusals[cleaned.reason] };
    }

    // Writing a note checks its Exercise and saves it under the Exercise's own
    // slug, an old one's replacement, as the Public API and MCP do, so the
    // expected note is the replacement's too. Clearing needs no Exercise and
    // clears by the slug as sent, so a note on an Exercise that left the
    // Library, or under a slug it replaced, can always be cleared
    let slug = exercise_slug;

    if (cleaned.note !== null) {
      const resolved = await noteExerciseSlug(exercise_slug);

      if ("error" in resolved) {
        return resolved;
      }

      slug = resolved.exerciseSlug;
    }

    const result = await asUser(
      userId,
      async (tx) =>
        await setExerciseNote(tx, userId, {
          exerciseSlug: slug,
          expectedNote: current_note,
          note,
        })
    );

    if (result.status === "invalid") {
      return { error: refusals[result.reason] };
    }

    if (result.status === "conflict") {
      return {
        current_note: result.note?.note ?? "",
        error: `The note changed since you read it; ${NOTHING_SAVED}. current_note is the note as it is now: show it to the user and ask how to change it.`,
      };
    }

    // Also when a re-run step repeats a write that already landed
    return {
      exercise_slug: slug,
      note: result.note?.note ?? "",
      success: true,
    };
  },
  inputSchema: z.object({
    current_note: z
      .string()
      .describe(
        "The note exactly as list_exercise_notes showed it, or empty when the exercise had none"
      ),
    exercise_slug: exerciseSlugSchema.describe(
      "The exercise_slug of the exercise (from list_exercise_notes, search_exercises, the plan or a workout)"
    ),
    note: z
      .string()
      .describe(
        "The whole note as it should read afterwards, the user's existing words included; empty clears it"
      ),
  }),
});
