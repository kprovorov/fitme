import { MAX_NOTE_LENGTH } from "@fitme/core/limits";
import { cleanNote } from "@fitme/core/notes";
import type { NoteRefusal } from "@fitme/core/notes";
import { asUser } from "@fitme/db";
import {
  getWorkout,
  removeSetFromWorkout,
  setWorkoutSetNote,
} from "@fitme/services/workouts";
import type { ToolContext } from "eve/tools";

import { requireConversationOwner } from "./owner";

/**
 * What a Workout's tools do, once for the two names each is offered under
 * (ADR 0036): the tool files hold only each name's definition, whose texts
 * differ only in the tool names and id field they give. The open Workout's
 * read, which also needs the Exercise notes and the Library, is in
 * `open-workout.ts`.
 */

/**
 * A Workout as Arnold's reads answer it, with `exercises` (named, with their
 * notes) in place of its own, and the Routine it was started from under
 * `routine`, `null` once gone (ADR 0029).
 */
export const shownWorkout = <W extends object, E>(
  workout: W,
  exercises: E
) => ({
  ...workout,
  exercises,
});

/**
 * The id of the owner's Workout `id`, for its card. Throws when they have
 * none by it: the app draws every successful result as a card.
 */
export const requireWorkoutId = async (
  ctx: ToolContext,
  id: string
): Promise<string> => {
  const userId = requireConversationOwner(ctx.session.auth);

  // RLS hides every other User's Workouts
  const workout = await asUser(userId, async (tx) => await getWorkout(tx, id));

  if (!workout) {
    throw new Error(
      `No workout ${id} for the user: it doesn't exist or was deleted. Read get_workouts_history for the current workout ids.`
    );
  }

  return workout.id;
};

/** Removes a set of the owner's open Workout. */
export const removeOpenWorkoutSet = async (ctx: ToolContext, setId: string) => {
  const userId = requireConversationOwner(ctx.session.auth);

  const { status } = await asUser(
    userId,
    async (tx) => await removeSetFromWorkout(tx, userId, setId)
  );

  if (status === "workout_finished") {
    return { error: "The workout is already finished; nothing was removed" };
  }

  // A re-run step repeats a removal that already committed
  return status === "removed"
    ? { set_id: setId, success: true }
    : { error: "Set not found: it doesn't exist or was already removed" };
};

const NOTHING_SAVED = "nothing was saved";

const noteRefusals: Record<NoteRefusal, string> = {
  nul: `The note holds a NUL character, which a note can't contain; ${NOTHING_SAVED}.`,
  too_long: `The note is over ${MAX_NOTE_LENGTH} characters; ${NOTHING_SAVED}. Don't shorten it yourself: tell the user it doesn't fit and ask what to cut.`,
};

interface SetNoteInput {
  /** The note as Arnold read it, empty for none. */
  current_note: string;
  /** The whole resulting note; empty clears it. */
  note: string;
  set_id: string;
}

/** Writes or clears the note of one of the owner's logged sets. */
export const writeSetNote = async (
  ctx: ToolContext,
  { current_note, note, set_id }: SetNoteInput
) => {
  const userId = requireConversationOwner(ctx.session.auth);
  const cleaned = cleanNote(note);

  if (!cleaned.ok) {
    return { error: noteRefusals[cleaned.reason] };
  }

  const result = await asUser(
    userId,
    async (tx) =>
      await setWorkoutSetNote(tx, userId, {
        expectedNote: current_note,
        note,
        setId: set_id,
      })
  );

  switch (result.status) {
    case "invalid": {
      return { error: noteRefusals[result.reason] };
    }

    case "conflict": {
      return {
        current_note: result.note ?? "",
        error: `The set's note changed since you read it; ${NOTHING_SAVED}. current_note is the note as it is now: show it to the user and ask how to change it.`,
      };
    }

    case "not_logged": {
      return {
        error: `That set isn't logged yet, so it can't have a note; ${NOTHING_SAVED}. Tell the user it isn't logged yet: they can log it on the workout screen, then ask again.`,
      };
    }

    case "not_found": {
      return {
        error: `Set not found: it doesn't exist or was removed; ${NOTHING_SAVED}.`,
      };
    }

    case "saved": {
      // Saved, also when a re-run step repeats a write that already landed
      return { note: result.set.note ?? "", success: true };
    }
  }
};
