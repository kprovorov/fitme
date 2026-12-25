/**
 * Onboarding's promo code sheet (ADR 0032, FIT-1333; the iOS Figma file,
 * Onboarding v2 / Promo Sheet), which Get my plan opens over the summary for
 * a User who may have a code (`stepBeforeArnold`). Users read "promo
 * code"; the code is a Creator code.
 *
 * The form is `usePromoCodeForm`, shared with the Subscription screen's
 * sheet: Apply, each refusal on the field with the text kept. An accepted
 * code says the first month is free, and whose code it is, only when the free
 * month is theirs to take, and otherwise only whose code was applied.
 * Continue, and Continue without a code, open the paywall over it, which leads
 * out of onboarding (`~/hooks/leave-onboarding`). Swiping it down goes back to
 * the summary, where Get my plan opens it again: nothing is remembered. While
 * a code is checked, once one is accepted, and on the way out, the sheet
 * holds: the claim can't be called back, and the accepted code's offer is
 * shown here or nowhere.
 */
import { router, Stack, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, useWindowDimensions, View } from "react-native";
import type { LayoutChangeEvent, ScrollViewInstance } from "react-native";
import { KeyboardEvents } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AndroidGrabber } from "~/components/grabber";
import {
  ApplyButton,
  PromoCodeField,
} from "~/components/promo-code/promo-code-field";
import { SheetCheck, SheetHeading } from "~/components/start/sheet-heading";
import { Button } from "~/components/ui/button";
import { useLeaveOnboarding } from "~/hooks/leave-onboarding";
import { useChangedProfile } from "~/hooks/profile-changes";
import { usePromoCodeForm } from "~/hooks/promo-code";
import type { AcceptedCreatorCode } from "~/hooks/promo-code";
import { ONBOARDING_SUMMARY } from "~/lib/onboarding-flow";

/** The grabber's room over the form, and the `sm` gutter under it. */
const SHEET_EDGES = 32;

/**
 * Keeps the field and the buttons under it all above the keyboard once they
 * outgrow the sheet (the largest text sizes, a refusal on a small iPhone): the
 * sheet scrolls to its end as the keyboard opens and as the form grows. When
 * even they don't fit, iOS keeps the field in view and the rest scrolls.
 */
const useFormAboveKeyboard = () => {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const scrollView = useRef<ScrollViewInstance>(null);
  const formHeight = useRef(0);
  const keyboardHeight = useRef(0);

  const showForm = useCallback(() => {
    const room = height - insets.top - keyboardHeight.current - SHEET_EDGES;

    if (keyboardHeight.current > 0 && formHeight.current <= room) {
      scrollView.current?.scrollToEnd();
    }
  }, [height, insets.top]);

  useEffect(() => {
    const shown = KeyboardEvents.addListener("keyboardDidShow", (event) => {
      keyboardHeight.current = event.height;
      showForm();
    });

    const hidden = KeyboardEvents.addListener("keyboardDidHide", () => {
      keyboardHeight.current = 0;
    });

    return () => {
      shown.remove();
      hidden.remove();
    };
  }, [showForm]);

  const handleFormLayout = useCallback(
    (event: LayoutChangeEvent) => {
      formHeight.current = event.nativeEvent.layout.height;
      showForm();
    },
    [showForm]
  );

  return { handleFormLayout, scrollView };
};

/** What an accepted code gives: the free month only when it's really theirs. */
const Accepted = ({ creatorCode, offer }: AcceptedCreatorCode) => {
  const { t } = useTranslation();
  const applied = t("promoCode.applied", { name: creatorCode.name });
  const isFreeMonth = offer === "free_month";

  return (
    <>
      <SheetCheck />
      <SheetHeading
        description={isFreeMonth ? applied : null}
        title={isFreeMonth ? t("promoCode.freeMonth") : applied}
      />
    </>
  );
};

const claimNothing = () => undefined;

const OnboardingPromoCodeSheet = () => {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { profile } = useChangedProfile();
  const isMissing = !profile;
  const { handleFormLayout, scrollView } = useFormAboveKeyboard();

  const form = usePromoCodeForm("sheet");
  const { accepted, isChecking } = form;
  const isClaimed = isChecking || accepted !== null;

  const { isLeaving, leave, release } = useLeaveOnboarding({
    isHeld: isClaimed,
    isOverSummary: true,
    profile,
  });

  // On the way out no code is claimed any more: its offer would go unseen.
  const shownForm = isLeaving
    ? { ...form, canApply: false, handleApply: claimNothing }
    : form;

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

  return (
    <>
      <Stack.Screen options={{ gestureEnabled: !(isClaimed || isLeaving) }} />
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
        ref={scrollView}
        stickyHeaderIndices={[0]}
        testID="onboarding-promo-code-sheet"
      >
        {/* Behind the grabber, so what scrolls under it doesn't show there. */}
        <View className="bg-background h-6">
          <AndroidGrabber />
        </View>
        <View className="gap-md px-sm pb-sm pt-3.5">
          {accepted ? (
            <>
              <Accepted {...accepted} />
              <Button
                isLoading={isLeaving}
                label={t("promoCode.continue")}
                onPress={() => {
                  void leave({ source: "onboarding_creator_code" });
                }}
                size="lg"
                testID="promo-code-continue"
              />
            </>
          ) : (
            <>
              <SheetHeading
                description={t("onboarding.promoCode.description")}
                title={t("onboarding.promoCode.title")}
              />
              <View className="gap-md" onLayout={handleFormLayout}>
                <PromoCodeField form={shownForm} />
                <View className="gap-3">
                  <ApplyButton form={shownForm} />
                  <Button
                    disabled={isChecking}
                    isLoading={isLeaving}
                    label={t("onboarding.promoCode.continueWithoutCode")}
                    onPress={() => {
                      void leave({ source: "onboarding" });
                    }}
                    size="lg"
                    testID="promo-code-without"
                    variant="secondary"
                  />
                </View>
              </View>
            </>
          )}
        </View>
      </ScrollView>
    </>
  );
};

export default OnboardingPromoCodeSheet;
