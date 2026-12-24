/**
 * Onboarding's promo code sheet (ADR 0032, FIT-1333; the iOS Figma file,
 * Onboarding v2 / Promo Sheet), which Get my plan opens over the summary for
 * a User who may have a code (`shouldAskForPromoCode`). Users read "promo
 * code"; the code is a Creator code.
 *
 * The form is `usePromoCodeForm`, shared with the Subscription screen's
 * sheet: Apply, each refusal on the field with the text kept. An accepted
 * code says the first month is free, and whose code it is, only when the free
 * month is theirs to take, and otherwise only whose code was applied.
 * Continue, and Continue without a code, lead to the Workout tab. Swiping it
 * down goes back to the summary, where Get my plan opens it again: nothing is
 * remembered. While a code is checked, and once one is accepted, the sheet
 * holds: the claim can't be called back, and the accepted code's offer is
 * shown here or nowhere.
 */
import { router, Stack, useFocusEffect, usePreventRemove } from "expo-router";
import { useCallback, useRef } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AndroidGrabber } from "~/components/grabber";
import {
  ApplyButton,
  PromoCodeField,
} from "~/components/promo-code/promo-code-field";
import { TITLE_MAX_FONT_SCALE } from "~/components/start/edge-fades";
import { SymbolImage } from "~/components/symbol-image";
import { Button } from "~/components/ui/button";
import { Text } from "~/components/ui/text";
import { H2 } from "~/components/ui/typography";
import { useChangedProfile } from "~/hooks/profile-changes";
import { usePromoCodeForm } from "~/hooks/promo-code";
import type { AcceptedCreatorCode } from "~/hooks/promo-code";
import { leaveForWorkoutTab } from "~/lib/leave-for-workout-tab";
import { ONBOARDING_SUMMARY } from "~/lib/onboarding-flow";

/** The sheet's title and the line under it, centered as Figma draws them. */
const Heading = ({
  description,
  title,
}: {
  description: string | null;
  title: string;
}) => (
  <View className="gap-xs">
    <H2
      className="text-foreground text-center"
      maxFontSizeMultiplier={TITLE_MAX_FONT_SCALE}
    >
      {title}
    </H2>
    {description === null ? null : (
      <Text className="text-muted-foreground text-center">{description}</Text>
    )}
  </View>
);

/** What an accepted code gives: the free month only when it's really theirs. */
const Accepted = ({ creatorCode, offer }: AcceptedCreatorCode) => {
  const { t } = useTranslation();
  const applied = t("promoCode.applied", { name: creatorCode.name });
  const isFreeMonth = offer === "free_month";

  return (
    <>
      <SymbolImage
        className="text-primary self-center"
        name="checkmark.circle.fill"
        size={56}
      />
      <Heading
        description={isFreeMonth ? applied : null}
        title={isFreeMonth ? t("promoCode.freeMonth") : applied}
      />
    </>
  );
};

const OnboardingPromoCodeSheet = () => {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { profile } = useChangedProfile();
  const isMissing = !profile;

  const form = usePromoCodeForm("sheet");
  const { accepted, isChecking } = form;
  const isHeld = isChecking || accepted !== null;
  const release = usePreventRemove(isHeld);

  // With no Profile (a link, or the session ended under it) it's the
  // summary, which knows where to go.
  useFocusEffect(
    useCallback(() => {
      if (isMissing) {
        release();
        router.dismissTo(ONBOARDING_SUMMARY);
      }
    }, [isMissing, release])
  );

  // Set at once on the first press, so a double tap leaves once.
  const leaving = useRef(false);

  const leave = useCallback(() => {
    if (leaving.current) {
      return;
    }

    leaving.current = true;
    release();
    leaveForWorkoutTab();
  }, [release]);

  return (
    <>
      <Stack.Screen options={{ gestureEnabled: !isHeld }} />
      {/* The sheet's root, so it's sized to its contents and scrolls once
          they outgrow it, over the keyboard too. */}
      <ScrollView
        automaticallyAdjustKeyboardInsets
        contentContainerStyle={
          // iOS floats the sheet above the home indicator itself.
          process.env.EXPO_OS === "android"
            ? { paddingBottom: insets.bottom }
            : undefined
        }
        keyboardShouldPersistTaps="handled"
        testID="onboarding-promo-code-sheet"
      >
        <AndroidGrabber />
        <View className="gap-md px-sm pb-sm pt-9.5">
          {accepted ? (
            <>
              <Accepted {...accepted} />
              <Button
                label={t("promoCode.continue")}
                onPress={leave}
                size="lg"
                testID="promo-code-continue"
              />
            </>
          ) : (
            <>
              <Heading
                description={t("onboarding.promoCode.description")}
                title={t("onboarding.promoCode.title")}
              />
              <PromoCodeField form={form} />
              <View className="gap-3">
                <ApplyButton form={form} />
                <Button
                  disabled={isChecking}
                  label={t("onboarding.promoCode.continueWithoutCode")}
                  onPress={leave}
                  size="lg"
                  testID="promo-code-without"
                  variant="secondary"
                />
              </View>
            </>
          )}
        </View>
      </ScrollView>
    </>
  );
};

export default OnboardingPromoCodeSheet;
