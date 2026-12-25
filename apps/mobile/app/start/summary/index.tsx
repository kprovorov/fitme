import { rateLimitedFor } from "@fitme/api-client";
import { router, Stack, useFocusEffect, useIsFocused } from "expo-router";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, ScrollView, View } from "react-native";

import { SummaryView } from "~/components/start/summary-view";
import { Button } from "~/components/ui/button";
import { ErrorMessage } from "~/components/ui/error-message";
import { useLeaveOnboarding } from "~/hooks/leave-onboarding";
import { useChangedProfile } from "~/hooks/profile-changes";
import { leaveForWelcome } from "~/lib/leave-for-welcome";
import { AFTER_SIGN_IN, ONBOARDING_PROMO_CODE } from "~/lib/onboarding-flow";

/**
 * Onboarding's "You're all set" (the iOS Figma file, Onboarding v2 /
 * Summary), once the answers are saved: the User's Profile, each answer
 * changed right here. The account exists by now, so there's no going back:
 * no header, the swipe is off and Android's back is held. Get my plan opens
 * the promo code sheet over it (`./promo-code`) for a User who may have a
 * code, and the paywall for everyone else, which leads out of onboarding to
 * Arnold or the Workout tab (`~/hooks/leave-onboarding`); a User who has Fitme
 * Pro already goes straight to Arnold. The next launch opens the Workout tab,
 * since there is a Profile.
 * Without one (a link) it's onboarding's landing, and signed out it's
 * Welcome, with the questions under it gone too.
 */
const SummaryScreen = () => {
  const { t } = useTranslation();

  const { failure, isFetching, isSignedOut, loadError, profile, reload } =
    useChangedProfile();

  // Only while it's the screen in front: the promo code sheet's ways on close
  // the summary under it too.
  const isFocused = useIsFocused();

  const { isLeaving, leave, release } = useLeaveOnboarding({
    isHeld: isFocused && !isSignedOut,
    profile,
  });

  const hasNoProfile = profile === null && !isFetching;

  // The hold goes first, which a `Redirect` wouldn't wait for. On focus: a
  // wheel over it comes back here first (`SummaryWheel`), and the router is
  // ready for a link that opened the app.
  useFocusEffect(
    useCallback(() => {
      if (isSignedOut) {
        release();
        leaveForWelcome();
      } else if (hasNoProfile) {
        release();
        router.replace(AFTER_SIGN_IN);
      }
    }, [hasNoProfile, isSignedOut, release])
  );

  const askForPromoCode = useCallback(() => {
    router.push(ONBOARDING_PROMO_CODE);
  }, []);

  const loadWaitSeconds = rateLimitedFor(loadError);

  return (
    <>
      <Stack.Screen options={{ gestureEnabled: false }} />
      {profile ? (
        <SummaryView
          failure={failure}
          isLeaving={isLeaving}
          onAskForPromoCode={askForPromoCode}
          onLeave={(isKnownPro) => {
            void leave({ isKnownPro, source: "onboarding" });
          }}
          profile={profile}
        />
      ) : null}
      {!profile && loadError ? (
        <ScrollView
          contentContainerClassName="grow justify-center gap-sm p-md"
          contentInsetAdjustmentBehavior="automatic"
        >
          <ErrorMessage className="text-center">
            {loadWaitSeconds === null
              ? t("onboarding.profile.loadError")
              : t("common.rateLimited", { seconds: loadWaitSeconds })}
          </ErrorMessage>
          <Button
            isLoading={isFetching}
            label={t("common.tryAgain")}
            onPress={() => {
              void reload();
            }}
            size="lg"
            variant="secondary"
          />
        </ScrollView>
      ) : null}
      {profile || loadError || isSignedOut ? null : (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator colorClassName="accent-foreground" />
        </View>
      )}
    </>
  );
};

export default SummaryScreen;
