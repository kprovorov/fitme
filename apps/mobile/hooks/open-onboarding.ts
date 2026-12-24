import { useRouter } from "expo-router";
import { useEffect } from "react";

import type { Profile } from "~/hooks/queries/profiles";
import {
  isNewOnboardingOpen,
  isOnboardingLandingOpen,
} from "~/lib/leave-after-sign-in";
import { isNewOnboardingOn } from "~/lib/new-onboarding";
import { claimAnswersCheck, claimOnboarding } from "~/lib/onboarding";
import {
  forgetOnboardingDraft,
  readOnboardingDraft,
} from "~/lib/onboarding-draft";
import { AFTER_SIGN_IN, resumeSteps } from "~/lib/onboarding-flow";
import { hasAnswersToSave } from "~/lib/onboarding-profile";

/**
 * What Home opens over itself for a signed-in User once their Profile was
 * read: `null` without one; still loading, or failed, it's `undefined`, and
 * nothing opens yet.
 *
 * With the new onboarding on, answers of theirs still on the phone come
 * first, once per sign-in or launch (`claimAnswersCheck`): given before
 * logging in from Welcome, or left by a failed save when the app closed. Its
 * landing saves them, a whole new Profile's or an existing one's empty ones,
 * unless it's open already. A draft with nothing for the Profile there, or
 * left behind before Edit Profile created one, goes, so it never fills in an
 * answer they left Not Set.
 *
 * Otherwise a User with no Profile gets onboarding, once per launch and never
 * after skipping today's (`claimOnboarding`): the new one's questions, from
 * the first they haven't confirmed, with no Welcome or intro under them, so
 * back from the first one is Home; or today's with the flag off.
 */
export const useOpenOnboarding = (
  userId: string | undefined,
  profile: Profile | null | undefined
) => {
  const router = useRouter();

  useEffect(() => {
    if (!userId || profile === undefined) {
      return;
    }

    const isNew = isNewOnboardingOn();
    const draft = isNew ? readOnboardingDraft(userId) : null;

    if (
      isNew &&
      claimAnswersCheck(userId) &&
      hasAnswersToSave(profile, draft)
    ) {
      // The landing deals with them: no questions over or after it.
      claimOnboarding(userId);

      if (!isOnboardingLandingOpen()) {
        router.push(AFTER_SIGN_IN);
      }

      return;
    }

    // A Profile with nothing to take from the draft, or created since they
    // left the questions (Edit Profile), is as they want it.
    if (draft && profile !== null && !isNewOnboardingOpen()) {
      forgetOnboardingDraft();
    }

    if (profile !== null || !claimOnboarding(userId)) {
      return;
    }

    if (!isNew) {
      router.push("/onboarding");

      return;
    }

    for (const step of resumeSteps(draft)) {
      router.push(step);
    }
  }, [profile, router, userId]);
};
