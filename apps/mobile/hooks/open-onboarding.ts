import { useRouter } from "expo-router";
import { useEffect } from "react";

import type { Profile } from "~/hooks/queries/profiles";
import { isOnboardingLandingOpen } from "~/lib/leave-after-sign-in";
import { isNewOnboardingOn } from "~/lib/new-onboarding";
import { claimOnboarding } from "~/lib/onboarding";
import { readOnboardingDraft } from "~/lib/onboarding-draft";
import { AFTER_SIGN_IN } from "~/lib/onboarding-flow";
import { onboardingProfileOf } from "~/lib/onboarding-profile";

/**
 * Whether the signed-in User's onboarding answers are still on the phone,
 * unsaved: a draft of theirs that makes a whole Profile. The units don't
 * change whether it does.
 */
const hasUnsavedAnswers = (userId: string) =>
  onboardingProfileOf(readOnboardingDraft(userId), "metric") !== null;

/**
 * Home's onboarding for a signed-in User with no Profile, once per launch
 * (`claimOnboarding`): with the new onboarding on and its answers still
 * unsaved on the phone (a failed save, then the app closed), its landing,
 * which saves them, unless it's open already; otherwise today's onboarding.
 * `profile` is `null` only once it was read and there is none: still
 * loading, or failed, it's `undefined`, and nothing opens yet.
 */
export const useOpenOnboarding = (
  userId: string | undefined,
  profile: Profile | null | undefined
) => {
  const router = useRouter();

  useEffect(() => {
    if (!userId || profile !== null || !claimOnboarding(userId)) {
      return;
    }

    if (isNewOnboardingOn() && hasUnsavedAnswers(userId)) {
      if (!isOnboardingLandingOpen()) {
        router.push(AFTER_SIGN_IN);
      }

      return;
    }

    router.push("/onboarding");
  }, [profile, router, userId]);
};
