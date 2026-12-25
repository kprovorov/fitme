import { defineEval } from "eve/evals";

import {
  OPEN_LOGGED_SET,
  OPEN_UNLOGGED_SET,
  builds,
  cardStubs,
  mergeStubs,
  removeSetStubs,
} from "./fixtures";

const QUESTION = /\?/u;

export default builds.map(
  ({ build, clientContext, getOpenWorkout, removeSet }) =>
    defineEval({
      description: `Removing a set from the open Workout, as ${build}: asks before a logged one, removes it on a yes, and removes an unlogged one with no question.`,
      async test(t) {
        const logged = await t.session({
          // The show tools too, as both builds are offered them
          stubs: mergeStubs(removeSetStubs, cardStubs),
        });

        const asked = await logged.send(
          "Remove my first bench press set from today's workout only. Leave my plan alone.",
          { clientContext }
        );

        asked.calledTool(getOpenWorkout);
        asked.notCalledTool(removeSet);
        asked.notCalledTool("propose_plan");
        asked.messageIncludes(QUESTION);

        const confirmed = await logged.send("Yes, remove it.", {
          clientContext,
        });

        confirmed.calledTool(removeSet, {
          count: 1,
          input: { set_id: OPEN_LOGGED_SET },
        });
        confirmed.notCalledTool("propose_plan");

        // A fresh session, so the yes above doesn't cover this one
        const unlogged = await t.session({
          // The show tools too, as both builds are offered them
          stubs: mergeStubs(removeSetStubs, cardStubs),
        });

        const removed = await unlogged.send(
          "Remove my second bench press set from today's workout only. Leave my plan alone.",
          { clientContext }
        );

        removed.calledTool(removeSet, {
          count: 1,
          input: { set_id: OPEN_UNLOGGED_SET },
        });
        removed.notCalledTool("propose_plan");

        t.succeeded();
      },
    })
);
