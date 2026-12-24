import { defineEval } from "eve/evals";
import { satisfies } from "eve/evals/expect";
import { z } from "zod";

import {
  ONBOARDING_REQUEST,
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

const detailsOf = (input: unknown): ProposedDetails | null =>
  detailsSchema.safeParse(input).data?.details ?? null;

/** The proposal carries the five Training preferences the Profile holds. */
const followsPreferences = (details: ProposedDetails | null) =>
  details !== null &&
  details.goal === onboardingPreferences.goal &&
  details.experience_level === onboardingPreferences.experience_level &&
  details.frequency === onboardingPreferences.frequency &&
  details.workout_duration === onboardingPreferences.workout_duration &&
  details.place === onboardingPreferences.place;

/**
 * The Training preferences are Arnold's starting point for a new Plan: the
 * request onboarding sends with the five answers ends in a Plan Proposal
 * with no question first, and so does a bare "build me a plan" from a User
 * whose Profile holds them, the proposal's details taken from the Profile.
 */
export default defineEval({
  description:
    "A new plan starts from the training preferences: onboarding's request and a bare request both end in a proposal with the profile's five answers, with no question first.",
  async test(t) {
    const profile = userProfile({
      age: 28,
      gender: "female",
      height: 165,
      weight: 65,
      ...onboardingPreferences,
    });

    const onboarding = await t.session({
      stubs: mergeStubs(profileStubs(profile), proposalStubs),
    });

    const sent = await onboarding.send(ONBOARDING_REQUEST, {
      clientContext: appBuild,
    });

    sent.calledTool("propose_plan", { count: 1, status: "pending" });
    t.check(
      detailsOf(
        onboarding.requireInteraction({ toolName: "propose_plan" }).call?.input
      ),
      satisfies(followsPreferences, "the plan has the five answers sent")
    ).label("onboarding request: details");

    const bare = await t.session({
      stubs: mergeStubs(profileStubs(profile), proposalStubs),
    });

    const asked = await bare.send("Build me a new training plan.", {
      clientContext: appBuild,
    });

    asked.calledTool("get_user_profile");
    asked.calledTool("propose_plan", { count: 1, status: "pending" });
    asked.toolOrder(["get_user_profile", "propose_plan"]);
    t.check(
      detailsOf(
        bare.requireInteraction({ toolName: "propose_plan" }).call?.input
      ),
      satisfies(followsPreferences, "the plan has the profile's five answers")
    ).label("bare request: details");

    t.awaitingInput();
  },
});
