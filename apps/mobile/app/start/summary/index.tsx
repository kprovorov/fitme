import { rateLimitedFor } from "@fitme/api-client";
import { router, Stack, useFocusEffect, usePreventRemove } from "expo-router";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, ScrollView, View } from "react-native";

import { SummaryView } from "~/components/start/summary-view";
import { Button } from "~/components/ui/button";
import { ErrorMessage } from "~/components/ui/error-message";
import { useChangedProfile } from "~/hooks/profile-changes";
import { leaveForWorkoutTab } from "~/lib/leave-for-workout-tab";
import { NEW_ONBOARDING_START } from "~/lib/new-onboarding";
import { AFTER_SIGN_IN } from "~/lib/onboarding-flow";

/**
 * Onboarding's "You're all set" (the iOS Figma file, Onboarding v2 /
 * Summary), once the answers are saved: the User's Profile, each answer
 * changed right here. The account exists by now, so there's no going back:
 * no header, the swipe is off and Android's back is held. Get my plan leads
 * to the Workout tab, and so does the next launch, since there is a Profile.
 * Without one (a link) it's onboarding's landing, and signed out it's
 * Welcome.
 */
const SummaryScreen = () => {
  const { t } = useTranslation();

  const { failure, isFetching, isSignedOut, loadError, profile, reload } =
    useChangedProfile();

  const release = usePreventRemove(!isSignedOut);
  const hasNoProfile = profile === null && !isFetching;

  // The hold goes first, which a `Redirect` wouldn't wait for. On focus: a
  // wheel over it comes back here first (`SummaryWheel`), and the router is
  // ready for a link that opened the app.
  useFocusEffect(
    useCallback(() => {
      if (isSignedOut) {
        release();

        // The questions under it go too.
        if (router.canDismiss()) {
          router.dismissAll();
        }

        router.replace(NEW_ONBOARDING_START);
      } else if (hasNoProfile) {
        release();
        router.replace(AFTER_SIGN_IN);
      }
    }, [hasNoProfile, isSignedOut, release])
  );

  const leave = useCallback(() => {
    release();
    leaveForWorkoutTab();
  }, [release]);

  const loadWaitSeconds = rateLimitedFor(loadError);

  return (
    <>
      <Stack.Screen options={{ gestureEnabled: false }} />
      {profile ? (
        <SummaryView failure={failure} onLeave={leave} profile={profile} />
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
