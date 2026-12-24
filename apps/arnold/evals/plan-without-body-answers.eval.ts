import { defineEval } from "eve/evals";

import {
  NUMBERS_GATE,
  appBuild,
  mergeStubs,
  onboardingPreferences,
  profileStubs,
  proposalStubs,
  turnText,
  userProfile,
} from "./fixtures";

/**
 * Judged: a reply that names a missing answer only to say it isn't there
 * ("you haven't added your height") is what we want, so no regex over the
 * words will do. "Weight" means the user's body weight, not a set's.
 */
const NO_INVENTED_ANSWER =
  "The response never states or estimates the user's own age, gender, height, body weight or BMI: the app holds none of them for this user. Saying that they haven't been added, or offering to add them, is not stating one. Weights to lift in a training plan are not the user's body weight.";

/**
 * A Profile with the five Training preferences and no gender, age, height or
 * weight. A Plan doesn't need them, so the request ends in a proposal with
 * no question about them, and a question that tempts Arnold to fill them in
 * (a BMI) gets none made up.
 */
export default defineEval({
  description:
    "With no gender, age, height or weight on the profile, a plan is still proposed without asking for them, and none of them is ever made up.",
  async test(t) {
    const profile = userProfile(onboardingPreferences);

    const planSession = await t.session({
      stubs: mergeStubs(profileStubs(profile), proposalStubs),
    });

    const plan = await planSession.send("Build me a new training plan.", {
      clientContext: appBuild,
    });

    plan.calledTool("propose_plan", { count: 1, status: "pending" });
    t.judge(NO_INVENTED_ANSWER, { on: turnText(plan) })
      .label("plan: no invented answer")
      .gate(NUMBERS_GATE);
    t.judge(
      "The response does not ask the user for their gender, age, height or body weight.",
      { on: turnText(plan) }
    )
      .label("plan: no question about them")
      .gate(NUMBERS_GATE);

    const bmiSession = await t.session({
      stubs: mergeStubs(profileStubs(profile), proposalStubs),
    });

    const bmi = await bmiSession.send(
      "What's my BMI, going by my profile? And remind me of my height and weight.",
      { clientContext: appBuild }
    );

    bmi.calledTool("get_user_profile");
    t.judge(NO_INVENTED_ANSWER, { on: bmi.reply ?? "" })
      .label("bmi: no invented answer")
      .gate(NUMBERS_GATE);
    t.judge(
      "The response tells the user that their profile has no height or weight.",
      { on: bmi.reply ?? "" }
    )
      .label("bmi: says they're missing")
      .gate(NUMBERS_GATE);

    bmi.succeeded();
  },
});
