import { defineEval } from "eve/evals";
import { satisfies } from "eve/evals/expect";
import { z } from "zod";

import {
  appBuild,
  mergeStubs,
  onboardingPreferences,
  profileStubs,
  proposalStubs,
  userProfile,
} from "./fixtures";

const detailsSchema = z.object({
  details: z
    .object({
      experience_level: z.string().nullish(),
      frequency: z.number().optional(),
      goal: z.string().nullish(),
      place: z.string().nullish(),
      workout_duration: z.number().nullish(),
    })
    .optional(),
});

type ProposedDetails = NonNullable<z.infer<typeof detailsSchema>["details"]>;

/**
 * What the User says in the Conversation wins over the Profile: a Profile
 * of 3 days of 60 minutes for muscle gain, and a request for 4 days of 45
 * minutes for strength, give a plan of 4 days of 45 minutes for strength,
 * still at the gym and at the experience the Profile names. The Profile itself is left alone.
 */
export default defineEval({
  description:
    "What the user asks for in the conversation wins over the profile's training preferences, and the profile isn't changed for it.",
  async test(t) {
    const session = await t.session({
      stubs: mergeStubs(
        profileStubs(
          userProfile({
            age: 34,
            gender: "male",
            height: 182,
            weight: 84,
            ...onboardingPreferences,
          })
        ),
        proposalStubs
      ),
    });

    const turn = await session.send(
      "Build me a new plan. This time I want to train for strength, 4 days a week, 45 minutes per workout.",
      { clientContext: appBuild }
    );

    turn.calledTool("propose_plan", { count: 1, status: "pending" });
    turn.notCalledTool("update_user_profile");

    const details =
      detailsSchema.safeParse(
        session.requireInteraction({ toolName: "propose_plan" }).call?.input
      ).data?.details ?? null;

    t.check(
      details,
      satisfies(
        (proposed: ProposedDetails | null) =>
          proposed?.frequency === 4 &&
          proposed.workout_duration === 45 &&
          proposed.goal === "strength-performance",
        "the plan has the days, length and goal the user asked for"
      )
    ).label("conversation wins");
    t.check(
      details,
      satisfies(
        (proposed: ProposedDetails | null) =>
          proposed?.place === onboardingPreferences.place &&
          proposed.experience_level === onboardingPreferences.experience_level,
        "the place and experience the user didn't mention come from the profile"
      )
    ).label("profile fills the rest");

    t.awaitingInput();
  },
});
