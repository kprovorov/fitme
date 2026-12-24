import { useAuth } from "@clerk/expo";
import { rateLimitedFor } from "@fitme/api-client";
import { router, Stack } from "expo-router";
import type { TFunction } from "i18next";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, ScrollView, View } from "react-native";

import { Button } from "~/components/ui/button";
import { ErrorMessage } from "~/components/ui/error-message";
import { useSaveOnboardingAnswers } from "~/hooks/save-onboarding-answers";
import type { SaveOnboardingAnswers } from "~/hooks/save-onboarding-answers";
import { NEW_ONBOARDING_START } from "~/lib/new-onboarding";
import { profileSaveErrorMessage } from "~/lib/profile-errors";

type Failure = Extract<SaveOnboardingAnswers, { status: "failed" }>;

/**
 * What a failed read or save says, as the Profile form's load and save
 * errors say it: the wait when rate limited.
 */
const failureMessage = (t: TFunction, { error, step }: Failure) => {
  if (step === "save") {
    return profileSaveErrorMessage(t, error);
  }

  const seconds = rateLimitedFor(error);

  return seconds === null
    ? t("onboarding.profile.loadError")
    : t("common.rateLimited", { seconds });
};

/**
 * The one place in onboarding everyone lands once signed in from its account
 * step, whichever way they signed up or in (`~/lib/leave-after-sign-in`),
 * after the last question for a User signed in already, and where Home sends
 * a User whose answers weren't saved yet. It takes the account step's place
 * when there was one, so there's no going back to it, and the swipe back is
 * off, as is Android's back while it's working. It saves the answers to the
 * new Profile and goes on to the summary, or fills an existing Profile's
 * empty ones and goes to the Workout tab (`useSaveOnboardingAnswers`); a
 * failed read or save says so with Try Again, the app's own load and save
 * errors. Signed out (a link), it's Welcome.
 */
const SignedInScreen = () => {
  const { t } = useTranslation();
  const { isLoaded, isSignedIn, userId } = useAuth();

  const { release, retry, state } = useSaveOnboardingAnswers(
    isSignedIn ? userId : null
  );

  const isSignedOut = isLoaded && !isSignedIn;

  // Signed out, it's Welcome: the hold on the landing goes first, which a
  // `Redirect` (its own effect running before this screen's) wouldn't wait for.
  useEffect(() => {
    if (isSignedOut) {
      release();
      router.replace(NEW_ONBOARDING_START);
    }
  }, [isSignedOut, release]);

  if (isSignedOut) {
    return null;
  }

  return (
    <>
      <Stack.Screen options={{ gestureEnabled: false }} />
      {state.status === "failed" ? (
        <ScrollView
          contentContainerClassName="grow justify-center gap-4 p-6"
          contentInsetAdjustmentBehavior="automatic"
        >
          <ErrorMessage className="text-center">
            {failureMessage(t, state)}
          </ErrorMessage>
          <Button
            label={t("common.tryAgain")}
            onPress={retry}
            size="lg"
            variant="secondary"
          />
        </ScrollView>
      ) : (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator colorClassName="accent-foreground" />
        </View>
      )}
    </>
  );
};

export default SignedInScreen;
