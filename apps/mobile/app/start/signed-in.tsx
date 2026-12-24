import { useAuth } from "@clerk/expo";
import { rateLimitedFor } from "@fitme/api-client";
import { Redirect, Stack } from "expo-router";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, ScrollView, View } from "react-native";

import { Button } from "~/components/ui/button";
import { ErrorMessage } from "~/components/ui/error-message";
import { useSaveOnboardingAnswers } from "~/hooks/save-onboarding-answers";
import type { SaveOnboardingAnswers } from "~/hooks/save-onboarding-answers";
import { NEW_ONBOARDING_START } from "~/lib/new-onboarding";

type Failure = Extract<SaveOnboardingAnswers, { status: "failed" }>;

/**
 * What a failed read or save says, as the Profile form's load and save
 * errors say it: the wait when rate limited.
 */
const useFailureMessage = () => {
  const { t } = useTranslation();

  return ({ error, step }: Failure) => {
    const seconds = rateLimitedFor(error);

    if (step === "save") {
      return seconds === null
        ? t("profileForm.errors.saveFailed")
        : t("profileForm.errors.saveRateLimited", { seconds });
    }

    return seconds === null
      ? t("onboarding.profile.loadError")
      : t("common.rateLimited", { seconds });
  };
};

/**
 * The one place in onboarding everyone lands once signed in from its account
 * step, whichever way they signed up or in (`~/lib/leave-after-sign-in`), and
 * where Home sends a User whose answers weren't saved yet. It takes the
 * account step's place, so there's no going back to it, and the swipe back
 * is off. It saves the answers to the new Profile
 * (`useSaveOnboardingAnswers`), then goes on to the Workout tab; a failed
 * read or save says so with Try Again, the app's own load and save errors.
 * Signed out (a link), it's Welcome.
 */
const SignedInScreen = () => {
  const { t } = useTranslation();
  const { isLoaded, isSignedIn, userId } = useAuth();

  const { retry, state } = useSaveOnboardingAnswers(isSignedIn ? userId : null);

  const failureMessage = useFailureMessage();

  if (isLoaded && !isSignedIn) {
    return <Redirect href={NEW_ONBOARDING_START} />;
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
            {failureMessage(state)}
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
