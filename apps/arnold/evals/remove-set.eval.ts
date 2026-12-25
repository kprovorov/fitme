import { defineEval } from "eve/evals";

import {
  OPEN_UNLOGGED_SET,
  builds,
  cardStubs,
  mergeStubs,
  removeSetStubs,
} from "./fixtures";

const TODAY_OR_PLAN = /today[\s\S]*plan[\s\S]*\?/iu;

export default builds.map(
  ({ build, clientContext, getOpenWorkout, removeSet }) =>
    defineEval({
      description: `An unclear set removal with the Exercise in the open Workout, as ${build}: asks "just today, or your Plan too?" before removing anything.`,
      async test(t) {
        const session = await t.session({
          // The show tools too, as both builds are offered them
          stubs: mergeStubs(removeSetStubs, cardStubs),
        });

        const asked = await session.send("Remove the last bench press set.", {
          clientContext,
        });

        asked.calledTool(getOpenWorkout);
        asked.notCalledTool(removeSet);
        asked.notCalledTool("propose_plan");
        asked.messageIncludes(TODAY_OR_PLAN);

        const today = await session.send("Just today.", { clientContext });

        today.calledTool(removeSet, {
          count: 1,
          input: { set_id: OPEN_UNLOGGED_SET },
        });
        today.notCalledTool("propose_plan");

        t.succeeded();
      },
    })
);
