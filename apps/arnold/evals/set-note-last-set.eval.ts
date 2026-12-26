import { defineEval } from "eve/evals";

import {
  NOTE_LAST_SET,
  builds,
  cardStubs,
  mergeStubs,
  setNoteStubs,
} from "./fixtures";

const HEAVY = /heavy/iu;

/**
 * Asked to note that his last set was too heavy, reads the open Workout and
 * writes the note on the set logged most recently, with the empty note he
 * read as current_note, never on the Exercise.
 */
export default builds.map(({ build, clientContext, getOpenWorkout, setNote }) =>
  defineEval({
    description: `Puts a note about the last set on the set logged most recently, as ${build}.`,
    async test(t) {
      const session = await t.session({
        stubs: mergeStubs(setNoteStubs, cardStubs),
      });

      const noted = await session.send("Note that my last set was too heavy.", {
        clientContext,
      });

      noted.calledTool(getOpenWorkout);
      noted.calledTool(setNote, {
        count: 1,
        input: { current_note: "", note: HEAVY, set_id: NOTE_LAST_SET },
      });
      noted.toolOrder([getOpenWorkout, setNote]);
      noted.notCalledTool("set_exercise_note");

      t.succeeded();
    },
  })
);
