import { router } from "expo-router";

import { hasTabs } from "~/lib/leave-for-workout-tab";
import { NEW_ONBOARDING_START } from "~/lib/new-onboarding";

/**
 * Leaves the new onboarding for its Welcome once the session has ended,
 * closing every onboarding screen, so no way back reaches a question.
 *
 * Home opens the questions one by one over the tabs, and each gets an
 * onboarding stack of its own in the root stack, so `dismissAll`, which only
 * empties the one in front, would leave the others under Welcome (FIT-1397).
 * With the tabs underneath, everything over them is closed instead and
 * Welcome opens there, as after a log-out from Profile.
 */
export const leaveForWelcome = (): void => {
  if (hasTabs()) {
    router.dismissTo("/");
    router.push(NEW_ONBOARDING_START);

    return;
  }

  if (router.canDismiss()) {
    router.dismissAll();
  }

  router.replace(NEW_ONBOARDING_START);
};
