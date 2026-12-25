import { genders } from "@fitme/core";
import { useQueryClient } from "@tanstack/react-query";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AccessibilityInfo, ScrollView, View } from "react-native";
import type { ScrollViewInstance } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AnswerLinkRow, AnswerMenuRow } from "~/components/profile/answer-row";
import { TrainingPreferencesList } from "~/components/profile/training-preferences-list";
import { EdgeFades, TITLE_MAX_FONT_SCALE } from "~/components/start/edge-fades";
import { Button } from "~/components/ui/button";
import { ErrorMessage } from "~/components/ui/error-message";
import { ListSection } from "~/components/ui/list-row";
import { Text } from "~/components/ui/text";
import { H1 } from "~/components/ui/typography";
import { useNavigateOnce } from "~/hooks/navigate-once";
import { changeProfile, saveProfileChanges } from "~/hooks/profile-changes";
import type { Profile } from "~/hooks/queries/profiles";
import { stepBeforeArnold } from "~/hooks/revenueCat";
import { useStackedLayout } from "~/hooks/stacked-layout";
import { shownBodyValue, spokenBodyValue } from "~/lib/body-values";
import { useChoiceLabels } from "~/lib/choices";
import { useI18n } from "~/lib/i18n";
import type { BodyQuestion } from "~/lib/onboarding-body";
import { SUMMARY_WHEELS } from "~/lib/onboarding-flow";
import { genderOf, measurementSystemOf } from "~/lib/profile";
import { profileSaveErrorMessage } from "~/lib/profile-errors";
import {
  trainingPreferenceChanges,
  trainingPreferencesOf,
} from "~/lib/training-preferences";

/** Figma's gap under the status bar, and under Get my plan. */
const EDGE_GAP = 16;

/** The answers picked on a wheel, in the order they were asked. */
const WHEELS = [
  "age",
  "height",
  "weight",
] as const satisfies readonly BodyQuestion[];

/** About you: gender's menu, then the answers whose wheel opens. */
const AboutYou = ({ profile }: { profile: Profile }) => {
  const { t } = useTranslation();
  const i18n = useI18n();
  const labels = useChoiceLabels();
  const queryClient = useQueryClient();
  const navigateOnce = useNavigateOnce();
  const gender = genderOf(profile);
  const system = measurementSystemOf(profile);
  const genderText = gender ? labels.gender(gender) : undefined;

  return (
    <ListSection title={t("onboarding.summary.aboutYou")}>
      <AnswerMenuRow
        items={genders.map((id) => ({
          checked: gender === id,
          id,
          label: labels.gender(id),
          onPress: () => {
            if (id !== gender) {
              changeProfile(queryClient, { gender: id });
            }
          },
        }))}
        label={t("profileForm.gender")}
        numeric={false}
        separator={false}
        spokenValue={genderText}
        testID="summary-gender"
        value={genderText}
      />
      {WHEELS.map((question) => {
        const value = profile[question];

        return (
          <AnswerLinkRow
            hint={t("onboarding.summary.wheelHint")}
            key={question}
            label={t(`profileForm.${question}`)}
            numeric
            onPress={() =>
              navigateOnce(() => router.push(SUMMARY_WHEELS[question]))
            }
            separator
            spokenValue={
              value === null
                ? undefined
                : spokenBodyValue(i18n, question, value, system)
            }
            testID={`summary-${question}`}
            value={
              value === null
                ? undefined
                : shownBodyValue(i18n, question, value, system)
            }
          />
        );
      })}
    </ListSection>
  );
};

/** Why the last change couldn't be saved, and Try Again. */
const SaveFailure = ({ message }: { message: string }) => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  return (
    <>
      <ErrorMessage className="text-center">{message}</ErrorMessage>
      <Button
        label={t("common.tryAgain")}
        onPress={() => {
          void saveProfileChanges(queryClient);
        }}
        size="lg"
        variant="secondary"
      />
    </>
  );
};

interface SummaryViewProps {
  /** Why the last change couldn't be saved, or none. */
  failure: Error | null;
  /** On the way out: the paywall is open, or has just closed. */
  isLeaving: boolean;
  /** Asks for a promo code first, every change saved. */
  onAskForPromoCode: () => void;
  /**
   * Goes on, every change saved and no promo code to ask for: to the paywall,
   * or past it for a User known to have Fitme Pro already.
   */
  onLeave: (isKnownPro: boolean) => void;
  /** The Profile with the changes not saved yet on top. */
  profile: Profile;
}

/**
 * The onboarding summary (Figma's Onboarding v2 / Summary, Default and Goal
 * Menu Open): the title and its line, then Training and About you, every
 * answer in the order it was asked, and Get my plan pinned at the bottom. It
 * scrolls when it doesn't fit. A change shows at once and is saved as it's
 * made (`~/hooks/profile-changes`). Get my plan waits for what's still being
 * saved and for what comes next for this User, the promo code sheet, the
 * paywall or neither (`stepBeforeArnold`, a few seconds at most); opening a
 * wheel meanwhile takes it back. From the paywall on, the answers can't be
 * changed any more. A failed save says so over it, as the Profile form does (a
 * rate limit gives the wait), with Try Again; Get my plan tries again too, and
 * goes on only once everything is saved. At the accessibility text sizes the
 * message would leave no room for the answers, so it scrolls with them, brought
 * into view as it appears.
 */
export const SummaryView = ({
  failure,
  isLeaving,
  onAskForPromoCode,
  onLeave,
  profile,
}: SummaryViewProps) => {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const [isWaiting, setIsWaiting] = useState(false);
  // Which press of Get my plan is waiting, so one taken back never goes on.
  const waitingFor = useRef<symbol | null>(null);
  const scrollView = useRef<ScrollViewInstance>(null);
  const isStacked = useStackedLayout();
  const training = trainingPreferencesOf(profile);
  const failureText = failure ? profileSaveErrorMessage(t, failure) : null;

  useFocusEffect(
    useCallback(
      () => () => {
        waitingFor.current = null;
        setIsWaiting(false);
      },
      []
    )
  );

  // iOS doesn't read an alert as it appears, so VoiceOver is told.
  useEffect(() => {
    if (failureText !== null) {
      AccessibilityInfo.announceForAccessibility(failureText);
    }
  }, [failureText]);

  const getMyPlan = async () => {
    const press = Symbol("Get my plan");

    waitingFor.current = press;
    setIsWaiting(true);

    const reading = stepBeforeArnold();
    let isSaved = await saveProfileChanges(queryClient);
    const step = isSaved ? await reading : null;

    // A change made while the App Store was being asked is saved first too.
    isSaved &&= await saveProfileChanges(queryClient);

    if (waitingFor.current !== press) {
      return;
    }

    waitingFor.current = null;
    setIsWaiting(false);

    if (!isSaved) {
      return;
    }

    if (step === "promo_code") {
      onAskForPromoCode();
    } else {
      onLeave(step === "none");
    }
  };

  return (
    <View className="flex-1">
      {/* On the way out the request has the answers as they are: a change
          made now would be saved with nobody left to see it fail. */}
      <View
        accessibilityElementsHidden={isLeaving}
        className="flex-1"
        importantForAccessibility={isLeaving ? "no-hide-descendants" : "auto"}
        pointerEvents={isLeaving ? "none" : "auto"}
      >
        <ScrollView
          contentContainerClassName="gap-md px-sm pb-md"
          contentContainerStyle={{ paddingTop: insets.top + EDGE_GAP }}
          contentInsetAdjustmentBehavior="never"
          ref={scrollView}
          testID="summary-answers"
        >
          <View className="gap-xs">
            <H1
              className="text-foreground"
              maxFontSizeMultiplier={TITLE_MAX_FONT_SCALE}
            >
              {t("onboarding.summary.title")}
            </H1>
            <Text className="text-muted-foreground">
              {t("onboarding.summary.description")}
            </Text>
          </View>
          <TrainingPreferencesList
            onChange={(field, value) => {
              const change = trainingPreferenceChanges(training, {
                [field]: value,
              });

              if (Object.keys(change).length > 0) {
                changeProfile(queryClient, change);
              }
            }}
            values={training}
          />
          <AboutYou profile={profile} />
          {isStacked && failureText !== null ? (
            <View
              className="gap-xs"
              onLayout={() => scrollView.current?.scrollToEnd()}
            >
              <SaveFailure message={failureText} />
            </View>
          ) : null}
        </ScrollView>
        <EdgeFades topHeight={insets.top + EDGE_GAP} />
      </View>
      <View
        className="gap-xs px-sm"
        style={{ paddingBottom: insets.bottom + EDGE_GAP }}
      >
        {!isStacked && failureText !== null ? (
          <SaveFailure message={failureText} />
        ) : null}
        <Button
          isLoading={isWaiting || isLeaving}
          label={t("onboarding.summary.getMyPlan")}
          onPress={() => {
            void getMyPlan();
          }}
          size="lg"
          testID="get-my-plan-button"
        />
      </View>
    </View>
  );
};
