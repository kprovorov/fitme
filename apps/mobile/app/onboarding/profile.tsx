import { useUser } from "@clerk/expo";
import { rateLimitedFor } from "@fitme/api-client";
import type { Gender, MeasurementSystem } from "@fitme/core";
import * as Sentry from "@sentry/react-native";
import { useQueryClient } from "@tanstack/react-query";
import { useLocales } from "expo-localization";
import { router, Stack } from "expo-router";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, ScrollView } from "react-native";
import type { CustomerInfo } from "react-native-purchases";
import { useResolveClassNames } from "uniwind";

import ProfileForm from "~/components/forms/profile-form";
import type { ProfileFormValues } from "~/components/forms/profile-form";
import { Button } from "~/components/ui/button";
import { ErrorMessage } from "~/components/ui/error-message";
import { Text } from "~/components/ui/text";
import {
  completeAnswers,
  useStoreProfileMutation,
} from "~/hooks/mutations/profiles";
import { useProfileQuery } from "~/hooks/queries/profiles";
import { useCustomerInfoQuery } from "~/hooks/revenueCat";
import { analytics } from "~/lib/analytics";
import { creatorCodeOf, shouldAskForCreatorCode } from "~/lib/creator-code";
import { markOnboardingSeen } from "~/lib/onboarding";
import { genderOf, measurementSystemOf } from "~/lib/profile";
import { profileSaveErrorMessage } from "~/lib/profile-errors";

const ProfileScreen = () => {
  const { t } = useTranslation();

  const { user } = useUser();

  const {
    data: profile,
    error: profileError,
    isError: isProfileError,
    isPending: isProfilePending,
    refetch: refetchProfile,
  } = useProfileQuery();

  // Without the Profile read, the form can't know whether one is saved (a
  // save would then replace it), so a failed first read is its error state,
  // a 429 giving the wait. A failed refresh keeps the Profile already read.
  const isLoadError = isProfileError && profile === undefined;
  const loadWaitSeconds = rateLimitedFor(profileError);

  // Read ahead of the save: who has paid before isn't asked for a promo
  // code. Read again when the save lands (a read that finished during the
  // save counts); unread or failed by then, the step asks.
  useCustomerInfoQuery();
  const queryClient = useQueryClient();

  const locales = useLocales();

  const deviceMeasurementSystem: MeasurementSystem =
    locales[0]?.measurementSystem ?? "metric";

  const measurementSystem: MeasurementSystem = profile
    ? measurementSystemOf(profile)
    : deviceMeasurementSystem;

  const {
    mutate: storeProfile,
    isPending,
    error,
  } = useStoreProfileMutation({
    onError: (e) => {
      // Too many requests is the User's to wait out, not a bug.
      if (rateLimitedFor(e) === null) {
        Sentry.captureException(e);
      }
    },
  });

  // Edit Profile seeds its form from the cached Profile, which the mutation
  // has set to the saved one by the time this runs. On the call, not the
  // hook: a hook-level `onSuccess` would replace the mutation's own.
  const handleSaved = useCallback(
    ({ age, gender }: { age: number; gender: Gender }) => {
      if (user) {
        markOnboardingSeen(user.id);
      }

      void analytics.send("Profile Filled", {
        age,
        gender,
        weight_unit: measurementSystem,
      });

      // The promo code step (ADR 0032), for a User who has no Creator code
      // and has never paid; then, as for everyone else, the Create Plan
      // choice, as every other way of creating a Plan: Build it yourself is
      // free, Ask Arnold is Pro (FIT-634).
      const customerInfo = queryClient.getQueryData<CustomerInfo | null>(
        useCustomerInfoQuery.getKey()
      );

      if (shouldAskForCreatorCode(creatorCodeOf(user), customerInfo)) {
        router.push("/onboarding/promo-code");
      } else {
        router.dismissTo("/plans/create");
      }
    },
    [measurementSystem, queryClient, user]
  );

  // Title 1 rather than Large Title (34 pt), so the title fits a 375 pt wide
  // iPhone.
  const largeTitle = useResolveClassNames("text-title-1-emphasized");

  const handleRetry = useCallback(() => {
    void refetchProfile();
  }, [refetchProfile]);

  const handleSubmit = useCallback(
    (values: ProfileFormValues) => {
      // Onboarding's form asks for every answer, so this never stops it.
      const answers = completeAnswers(values);

      if (!answers) {
        Sentry.captureException(
          new Error("Onboarding submitted a Profile missing an answer")
        );

        return;
      }

      storeProfile(
        { ...answers, measurementSystem, profile: profile ?? null },
        { onSuccess: () => handleSaved(answers) }
      );
    },
    [handleSaved, measurementSystem, profile, storeProfile]
  );

  return (
    <>
      {/* A native large title, not a heading in the content: opening a wheel
          scrolls the form, and the title then collapses into the header
          instead of sliding under its buttons. */}
      <Stack.Screen
        options={{
          headerLargeTitleEnabled: true,
          headerLargeTitleShadowVisible: false,
          headerLargeTitleStyle: {
            fontFamily: largeTitle.fontFamily,
            fontSize: largeTitle.fontSize,
          },
          headerTitle: t("onboarding.profile.title"),
          headerTitleStyle: { fontFamily: "NunitoSans-Bold" },
        }}
      />
      {isLoadError ? (
        <ScrollView
          contentContainerClassName="flex-1 items-stretch justify-center gap-4 p-6"
          contentInsetAdjustmentBehavior="automatic"
        >
          <ErrorMessage className="text-center">
            {loadWaitSeconds === null
              ? t("onboarding.profile.loadError")
              : t("common.rateLimited", { seconds: loadWaitSeconds })}
          </ErrorMessage>
          <Button
            label={t("common.tryAgain")}
            onPress={handleRetry}
            size="lg"
            variant="secondary"
          />
        </ScrollView>
      ) : null}
      {!isLoadError && (!user || isProfilePending) ? (
        // A scroll view from the first render, so the large title has one to
        // track before the form mounts.
        <ScrollView
          contentContainerClassName="flex-1 items-center justify-center"
          contentInsetAdjustmentBehavior="automatic"
        >
          <ActivityIndicator colorClassName="accent-foreground" />
        </ScrollView>
      ) : null}
      {!isLoadError && user && !isProfilePending ? (
        <ProfileForm
          defaultValues={{
            age: profile?.age ?? undefined,
            gender: genderOf(profile),
            height: profile?.height ?? undefined,
            weight: profile?.weight ?? undefined,
          }}
          footer={
            !!error && (
              <ErrorMessage>{profileSaveErrorMessage(t, error)}</ErrorMessage>
            )
          }
          heading={<Text>{t("onboarding.profile.description")}</Text>}
          isSubmitting={isPending}
          measurementSystem={measurementSystem}
          onSubmit={handleSubmit}
          submitLabel={t("onboarding.profile.next")}
          submitSystemImage="arrow.right"
        />
      ) : null}
    </>
  );
};

export default ProfileScreen;
