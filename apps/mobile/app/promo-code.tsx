/**
 * The promo code sheet (ADR 0032, FIT-1224; the iOS Figma file's Profile
 * page, section "Promo Code"), opened from the Subscription screen's "Add
 * Promo Code" by a User on Free with no Creator code who has never paid, so
 * one who skipped onboarding's step can still add a code.
 *
 * It's the step's form (`usePromoCodeForm`) in a sheet titled "Promo Code",
 * with Cancel: Apply, each refusal on the field, the text kept. An accepted
 * code ends as in onboarding: whose code it is, the free month when it's
 * theirs, and Continue, which shows the paywall first when it is. Cancel,
 * and Continue once the paywall has closed, go back to the Subscription
 * screen. While a code is checked, and once one is accepted, the sheet holds
 * (no Cancel, no swipe, no back): the claim can't be called back, and the
 * accepted code's offer is shown here or nowhere.
 */
import { Stack, usePreventRemove, useRouter } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { useCallback, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ScopedVariables } from "uniwind";

import { AndroidGrabber } from "@/components/grabber";
import {
  ApplyButton,
  PromoCodeField,
} from "~/components/promo-code/promo-code-field";
import { Button } from "~/components/ui/button";
import { GLASS_ENABLED } from "~/components/ui/swift-ui";
import { Text } from "~/components/ui/text";
import { useHeaderItemColors } from "~/hooks/header-item-colors";
import { usePromoCodeForm } from "~/hooks/promo-code";
import { presentPaywall } from "~/lib/paywall";
import { cn } from "~/lib/utils";

const PromoCodeSheet = () => {
  const { t } = useTranslation();
  const router = useRouter();
  const headerHeight = useHeaderHeight();
  const insets = useSafeAreaInsets();
  const itemColors = useHeaderItemColors();

  const form = usePromoCodeForm("sheet");
  const { accepted, isChecking } = form;
  const isHeld = isChecking || accepted !== null;

  const [isLeaving, setIsLeaving] = useState(false);
  // Set at once on the first press, so a double tap opens one paywall.
  const leaving = useRef(false);

  const disablePrevention = usePreventRemove(isHeld);

  const cancel = useCallback(() => {
    router.back();
  }, [router]);

  const handleContinue = useCallback(async () => {
    if (!accepted || leaving.current) {
      return;
    }

    leaving.current = true;
    setIsLeaving(true);

    // RevenueCat serves the Creator offering now: its paywall, with the
    // annual plan's month free. Back to the Subscription screen once it has
    // closed.
    if (accepted.offer === "free_month") {
      await presentPaywall("subscription_creator_code");
    }

    disablePrevention();
    router.back();
  }, [accepted, disablePrevention, router]);

  const cancelItems = useCallback(
    () => [
      {
        ...itemColors.plain,
        label: t("common.cancel"),
        onPress: cancel,
        type: "button" as const,
      },
    ],
    [cancel, itemColors, t]
  );

  return (
    <ScopedVariables
      variables={{
        "--promo-sheet-bottom": insets.bottom,
        "--promo-sheet-top": headerHeight,
      }}
    >
      <Stack.Screen
        options={{
          gestureEnabled: !isHeld,
          headerTitleStyle: {
            fontFamily: "NunitoSans-Bold",
            fontWeight: "bold",
          },
          title: t("promoCode.sheet.title"),
          unstable_headerLeftItems: isHeld ? undefined : cancelItems,
        }}
      />
      {/* The sheet's root, so it's sized to its contents and scrolls once
          they outgrow it (the largest text sizes, with the keyboard up or a
          refusal under the field), Apply and Continue staying reachable, as
          the Confirm It's You sheet does. */}
      <ScrollView
        automaticallyAdjustKeyboardInsets
        contentContainerClassName={cn(
          // iOS floats the sheet above the home indicator itself.
          process.env.EXPO_OS === "android" && "pb-(--promo-sheet-bottom)",
          GLASS_ENABLED && "pt-(--promo-sheet-top)"
        )}
        keyboardShouldPersistTaps="handled"
        testID="promo-code-sheet"
      >
        <AndroidGrabber />
        <View className="gap-sm px-sm pb-sm pt-2">
          {accepted ? (
            <View className="gap-xs">
              <Text
                accessibilityRole="header"
                className="text-title-3-emphasized text-foreground"
              >
                {t("promoCode.applied", { name: accepted.creatorCode.name })}
              </Text>
              {accepted.offer === "free_month" ? (
                <Text className="text-subhead text-muted-foreground">
                  {t("promoCode.freeMonth")}
                </Text>
              ) : null}
            </View>
          ) : (
            <Text className="text-subhead text-muted-foreground">
              {t("promoCode.sheet.description")}
            </Text>
          )}
          <PromoCodeField form={form} />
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
            <ApplyButton form={form} />
          )}
        </View>
      </ScrollView>
    </ScopedVariables>
  );
};

export default PromoCodeSheet;
