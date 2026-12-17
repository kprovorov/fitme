/**
 * Onboarding's promo code step (ADR 0032, FIT-1222; the iOS Figma file's
 * Onboarding page, section "Promo Code"): after the Profile and before Create
 * Plan, a User who has no Creator code and has never paid is asked "Do you
 * have a promo code?". Users read "promo code"; the code is a Creator code.
 *
 * The form is `usePromoCodeForm`, shared with the Subscription screen's
 * sheet: Apply, each refusal on the field (here, "couldn't check" says to
 * try again or skip), and the accepted code with its offer. With the free
 * month, Continue shows the paywall, and Create Plan once it has closed.
 * Without the free month (no trial left, already Pro, or no Creator offering)
 * Continue goes straight on. Skip goes on to Create Plan, as before.
 */
import { router, Stack, usePreventRemove } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import {
  KeyboardAwareScrollView,
  KeyboardStickyView,
} from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  ApplyButton,
  PromoCodeField,
} from "~/components/promo-code/promo-code-field";
import { Button } from "~/components/ui/button";
import { Text } from "~/components/ui/text";
import { H2 } from "~/components/ui/typography";
import { usePromoCodeForm } from "~/hooks/promo-code";
import { presentPaywall } from "~/lib/paywall";

/** Where onboarding goes on to, whatever the step's outcome. */
const CREATE_PLAN = "/plans/create";

/** The `sm` spacing token in points: the footer's gutter under its buttons. */
const FOOTER_GUTTER = 16;

const PromoCodeScreen = () => {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const footerPadding = Math.max(insets.bottom, FOOTER_GUTTER);

  const form = usePromoCodeForm("onboarding");
  const { accepted, isChecking } = form;

  const [isLeaving, setIsLeaving] = useState(false);
  // Set at once on the first press, so a double tap opens one paywall.
  const leaving = useRef(false);

  // While a code is checked, and once one is accepted, the step holds: the
  // claim can't be called back, and the accepted code is the User's for
  // good, its offer shown here or nowhere. The header's back item and the
  // swipe are off too; this also holds Android's back.
  const disablePrevention = usePreventRemove(isChecking || accepted !== null);

  const handleSkip = useCallback(() => {
    router.dismissTo(CREATE_PLAN);
  }, []);

  const handleContinue = useCallback(async () => {
    if (!accepted || leaving.current) {
      return;
    }

    leaving.current = true;
    setIsLeaving(true);

    // RevenueCat serves the Creator offering now: its paywall, with the
    // annual plan's month free. Create Plan once it has closed.
    if (accepted.offer === "free_month") {
      await presentPaywall("onboarding_creator_code");
    }

    disablePrevention();
    router.dismissTo(CREATE_PLAN);
  }, [accepted, disablePrevention]);

  const title = accepted
    ? t("promoCode.applied", { name: accepted.creatorCode.name })
    : t("promoCode.title");

  let description: string | null = t("promoCode.description");

  if (accepted) {
    description =
      accepted.offer === "free_month" ? t("promoCode.freeMonth") : null;
  }

  return (
    <>
      <Stack.Screen
        options={{
          gestureEnabled: !(isChecking || accepted),
          headerBackVisible: !(isChecking || accepted),
        }}
      />
      <View className="flex-1">
        <KeyboardAwareScrollView
          bottomOffset={24}
          className="flex-1"
          contentContainerClassName="gap-sm p-sm"
          contentInsetAdjustmentBehavior="automatic"
          keyboardShouldPersistTaps="handled"
          testID="promo-code"
        >
          <View className="gap-xs">
            <H2>{title}</H2>
            {description ? <Text>{description}</Text> : null}
          </View>
          <PromoCodeField form={form} />
        </KeyboardAwareScrollView>
        {/* Open, the keyboard takes the bottom inset's place, so the footer
            moves down by all but the `sm` gutter it keeps above the keys. */}
        <KeyboardStickyView
          offset={{ closed: 0, opened: footerPadding - FOOTER_GUTTER }}
        >
          <View
            className="gap-xs p-sm"
            style={{ paddingBottom: footerPadding }}
          >
            {accepted ? (
              <Button
                isLoading={isLeaving}
                label={t("promoCode.continue")}
                onPress={() => {
                  void handleContinue();
                }}
                size="lg"
                testID="promo-code-continue"
              />
            ) : (
              <>
                <Button
                  disabled={isChecking}
                  label={t("promoCode.skip")}
                  onPress={handleSkip}
                  size="lg"
                  testID="promo-code-skip"
                  variant="secondary"
                />
                <ApplyButton form={form} />
              </>
            )}
          </View>
        </KeyboardStickyView>
      </View>
    </>
  );
};

export default PromoCodeScreen;
