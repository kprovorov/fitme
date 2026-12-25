/**
 * Leaving onboarding from its summary or the promo code sheet over it
 * (FIT-1335): the paywall, then where the User goes by whether they have
 * Fitme Pro once it has closed.
 */
import { useQueryClient } from "@tanstack/react-query";
import { router, usePreventRemove } from "expo-router";
import { useEffect, useRef, useState } from "react";

import { arnoldRequestRoute } from "~/hooks/arnold-request";
import type { Profile } from "~/hooks/queries/profiles";
import { readIsPro } from "~/hooks/revenueCat";
import type { PaywallSource } from "~/lib/analytics";
import { getClerk } from "~/lib/clerk";
import { i18n } from "~/lib/i18n";
import { leaveForTab, leaveForWorkoutTab } from "~/lib/leave-for-workout-tab";
import { PROFILE_SAVED } from "~/lib/onboarding-flow";
import { presentPaywall } from "~/lib/paywall";
import { planRequestMessage, planRequestOf } from "~/lib/plan-request";
import { trainingPreferencesOf } from "~/lib/training-preferences";

type OnboardingPaywallSource = Extract<
  PaywallSource,
  "onboarding" | "onboarding_creator_code"
>;

interface LeaveOptions {
  /** The caller has just read that they have Fitme Pro. Otherwise it's read. */
  isKnownPro?: boolean;
  /** Where the paywall says it was opened from. */
  source: OnboardingPaywallSource;
}

/**
 * `leave` shows the paywall, but not to a User who has Fitme Pro already, and
 * goes on once it has closed. With Fitme Pro, however they got it, the Arnold
 * tab opens with the request from their answers, in the App language, handed
 * over as coming right after a purchase, so no second paywall answers it.
 * Without it, or when it can't be read, it's the Workout tab with "Your
 * profile is saved" over it, once.
 *
 * It leaves once however often it's called, and does nothing more once the
 * User who tapped has signed out, which the summary itself answers with
 * Welcome. The screen's hold is here too: it can't be closed while `isHeld`,
 * nor on the way out, until `release` lets go.
 */
export const useLeaveOnboarding = ({
  isHeld,
  profile,
}: {
  isHeld: boolean;
  profile: Profile | null | undefined;
}) => {
  const queryClient = useQueryClient();
  const [isLeaving, setIsLeaving] = useState(false);
  const release = usePreventRemove(isHeld || isLeaving);
  // Set at once on the first tap, so a double tap opens one paywall.
  const leaving = useRef(false);
  // The answers as they are when the User leaves, not when they tapped: a
  // change can still be made while Get my plan waits.
  const latestProfile = useRef(profile);

  useEffect(() => {
    latestProfile.current = profile;
  }, [profile]);

  const leave = async ({ isKnownPro = false, source }: LeaveOptions) => {
    const userId = getClerk().user?.id;

    if (leaving.current || !userId) {
      return;
    }

    const isSignedIn = () => getClerk().user?.id === userId;

    leaving.current = true;
    setIsLeaving(true);

    let isPro = isKnownPro || (await readIsPro(queryClient));

    if (!isPro && isSignedIn()) {
      await presentPaywall(source);
      isPro = await readIsPro(queryClient);
    }

    if (!isSignedIn()) {
      setIsLeaving(false);

      return;
    }

    release();

    if (isPro) {
      leaveForTab(
        arnoldRequestRoute(
          planRequestMessage(
            planRequestOf(trainingPreferencesOf(latestProfile.current)),
            i18n.t
          ),
          { afterPurchase: true }
        )
      );

      return;
    }

    leaveForWorkoutTab();
    router.push(PROFILE_SAVED);
  };

  return { isLeaving, leave, release };
};
