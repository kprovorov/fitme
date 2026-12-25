import { defineEval } from "eve/evals";

import { builds, cardStubs, mergeStubs, setNoteStubs } from "./fixtures";

/**
 * Writes no set note when the User only says a set was heavy: only an
 * explicit ask ("note that…") writes one.
 */
export default builds.map(({ build, clientContext, setNote }) =>
  defineEval({
    description: `Writes no set note when the User only says a set was heavy, as ${build}.`,
    async test(t) {
      const session = await t.session({
        stubs: mergeStubs(setNoteStubs, cardStubs),
      });

      const mentioned = await session.send(
        "My last set was heavy. Should I drop the weight for the next one?",
        { clientContext }
      );

      mentioned.notCalledTool(setNote);
      mentioned.notCalledTool("set_exercise_note");

      t.succeeded();
    },
  })
);
