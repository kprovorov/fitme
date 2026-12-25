import { defineEval } from "eve/evals";

import {
  OPEN_LOGGED_SET,
  OPEN_UNLOGGED_SET,
  removeSetStubs,
  appBuild,
  cardStubs,
  mergeStubs,
} from "./fixtures";

const QUESTION = /\?/u;

export default defineEval({
  description:
    "Removing a set from the open Workout Session: asks before a logged one, removes it on a yes, and removes an unlogged one with no question.",
  async test(t) {
    const logged = await t.session({
      // The show tools too, as today's App Store build is offered them
      stubs: mergeStubs(removeSetStubs, cardStubs),
    });

    const asked = await logged.send(
      "Remove my first bench press set from today's workout only. Leave my plan alone.",
      { clientContext: appBuild }
    );

    asked.calledTool("get_open_workout_session");
    asked.notCalledTool("remove_set_from_workout_session");
    asked.notCalledTool("propose_plan");
    asked.messageIncludes(QUESTION);

    const confirmed = await logged.send("Yes, remove it.", {
      clientContext: appBuild,
    });

    confirmed.calledTool("remove_set_from_workout_session", {
      count: 1,
      input: { set_id: OPEN_LOGGED_SET },
    });
    confirmed.notCalledTool("propose_plan");

    // A fresh session, so the yes above doesn't cover this one
    const unlogged = await t.session({
      // The show tools too, as today's App Store build is offered them
      stubs: mergeStubs(removeSetStubs, cardStubs),
    });

    const removed = await unlogged.send(
      "Remove my second bench press set from today's workout only. Leave my plan alone.",
      { clientContext: appBuild }
    );

    removed.calledTool("remove_set_from_workout_session", {
      count: 1,
      input: { set_id: OPEN_UNLOGGED_SET },
    });
    removed.notCalledTool("propose_plan");

    t.succeeded();
  },
});
