/**
 * Onboarding's promo code sheet (ADR 0032, FIT-1333; the iOS Figma file,
 * Onboarding v2 / Promo Sheet), which Get my plan opens over the summary for
 * a User who may have a code (`shouldAskBeforePaywall`). Users read "promo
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
import { TITLE_MAX_FONT_SCALE } from "~/components/start/edge-fades";
import { SymbolImage } from "~/components/symbol-image";
import { Button } from "~/components/ui/button";
import { Text } from "~/components/ui/text";
import { H2 } from "~/components/ui/typography";
import { useNavigateOnce } from "~/hooks/navigate-once";
import { useChangedProfile } from "~/hooks/profile-changes";
import { usePromoCodeForm } from "~/hooks/promo-code";
import type { AcceptedCreatorCode } from "~/hooks/promo-code";
import { leaveForWorkoutTab } from "~/lib/leave-for-workout-tab";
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
  const { handleFormLayout, scrollView } = useFormAboveKeyboard();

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

  const navigateOnce = useNavigateOnce();

  const leave = () =>
    navigateOnce(() => {
      release();
      leaveForWorkoutTab();
    });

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
              <View className="gap-md" onLayout={handleFormLayout}>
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
              </View>
            </>
          )}
        </View>
      </ScrollView>
    </>
  );
};

export default OnboardingPromoCodeSheet;
