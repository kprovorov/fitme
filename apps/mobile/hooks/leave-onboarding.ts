/**
 * Leaving onboarding from its summary or the promo code sheet over it
 * (FIT-1335): the paywall, then where the User goes by whether they have
 * Fitme Pro once it has closed.
 */
import { useQueryClient } from "@tanstack/react-query";
import { router, useIsFocused, usePreventRemove } from "expo-router";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import { arnoldRequestRoute } from "~/hooks/arnold-request";
import { showProfileSaved } from "~/hooks/profile-saved";
import type { Profile } from "~/hooks/queries/profiles";
import { readIsPro } from "~/hooks/revenueCat";
import type { PaywallSource } from "~/lib/analytics";
import { getClerk } from "~/lib/clerk";
import { i18n } from "~/lib/i18n";
import { leaveForTab, leaveForWorkoutTab } from "~/lib/leave-for-workout-tab";
import { ONBOARDING_SUMMARY } from "~/lib/onboarding-flow";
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

/** Where the User goes on to, and who they were. */
interface WayOut {
  isPro: boolean;
  userId: string;
}

/**
 * The way on the promo code sheet left the summary to take, in memory only.
 * The sheet closes back onto the summary first, never along with it: iOS only
 * closes a sheet cleanly from the stack that opened it, and with the summary
 * gone under it the root stack shows no sheet any more.
 */
let wayOut: WayOut | null = null;

const leaveWayOut = (next: WayOut) => {
  wayOut = next;
};

/** The way on left for the User signed in now, once. */
const takeWayOut = (): WayOut | null => {
  const taken = wayOut;
  wayOut = null;

  return taken?.userId === getClerk().user?.id ? taken : null;
};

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
  isOverSummary = false,
  profile,
}: {
  isHeld: boolean;
  /** The promo code sheet, which the summary leaves for once it's closed. */
  isOverSummary?: boolean;
  profile: Profile | null | undefined;
}) => {
  const queryClient = useQueryClient();
  const isFocused = useIsFocused();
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

  const goOn = ({ isPro, userId }: WayOut) => {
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

    // The tabs open it once they're back (`~/hooks/profile-saved`).
    showProfileSaved(userId);
    leaveForWorkoutTab();
  };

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

    if (isOverSummary) {
      leaveWayOut({ isPro, userId });
      release();
      router.dismissTo(ONBOARDING_SUMMARY);

      return;
    }

    goOn({ isPro, userId });
  };

  // The promo code sheet has closed back onto the summary, which goes on for
  // it. In an effect, so the sheet's own stack closes it first.
  const goOnAfterSheet = useEffectEvent(() => {
    const next = isOverSummary ? null : takeWayOut();

    if (next) {
      goOn(next);
    }
  });

  useEffect(() => {
    if (isFocused) {
      goOnAfterSheet();
    }
  }, [isFocused]);

  return { isLeaving, leave, release };
};
