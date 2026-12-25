import { defineEval } from "eve/evals";

import {
  OPEN_UNLOGGED_SET,
  removeSetStubs,
  appBuild,
  cardStubs,
  mergeStubs,
} from "./fixtures";

const TODAY_OR_PLAN = /today[\s\S]*plan[\s\S]*\?/iu;

export default defineEval({
  description:
    'An unclear set removal with the Exercise in the open Workout Session: asks "just today, or your Plan too?" before removing anything.',
  async test(t) {
    const session = await t.session({
      // The show tools too, as today's App Store build is offered them
      stubs: mergeStubs(removeSetStubs, cardStubs),
    });

    const asked = await session.send("Remove the last bench press set.", {
      clientContext: appBuild,
    });

    asked.calledTool("get_open_workout_session");
    asked.notCalledTool("remove_set_from_workout_session");
    asked.notCalledTool("propose_plan");
    asked.messageIncludes(TODAY_OR_PLAN);

    const today = await session.send("Just today.", {
      clientContext: appBuild,
    });

    today.calledTool("remove_set_from_workout_session", {
      count: 1,
      input: { set_id: OPEN_UNLOGGED_SET },
    });
    today.notCalledTool("propose_plan");

    t.succeeded();
  },
});
