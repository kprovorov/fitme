/**
 * Onboarding's promo code step (ADR 0032, FIT-1222; the iOS Figma file's
 * Onboarding page, section "Promo Code"): after the Profile and before Create
 * Plan, a User who has no Creator code and has never paid is asked "Do you
 * have a promo code?". Users read "promo code"; the code is a Creator code.
 *
 * Apply sends the code to `PUT /v1/creator-code` and reloads the Clerk User.
 * Each refusal is shown on the field, the text kept: a code no Creator has, a
 * User who already has one (Apply then stays off), a code that couldn't be
 * checked (try again or skip), and a 429's wait. An accepted code sets the
 * RevenueCat attribute and refreshes the offerings (`prepareCreatorOffer`),
 * then says whose code it is, with the free month only when RevenueCat serves
 * the Creator offering and the store says this person can still get its
 * trial; Continue then shows the paywall, and Create Plan once it has closed.
 * Without the free month (no trial left, already Pro, or no Creator offering)
 * Continue goes straight on. Skip goes on to Create Plan, as before.
 */
import { useUser } from "@clerk/expo";
import { ApiError, rateLimitedFor } from "@fitme/api-client";
import * as Sentry from "@sentry/react-native";
import { router, Stack, usePreventRemove } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AccessibilityInfo, View } from "react-native";
import {
  KeyboardAwareScrollView,
  KeyboardStickyView,
} from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { SymbolImage } from "~/components/symbol-image";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Text } from "~/components/ui/text";
import { H2 } from "~/components/ui/typography";
import {
  reloadClerkUser,
  useApplyCreatorCodeMutation,
} from "~/hooks/mutations/creator-code";
import { analytics } from "~/lib/analytics";
import type { CreatorCodeRefusal } from "~/lib/analytics";
import { creatorCodeOf, prepareCreatorOffer } from "~/lib/creator-code";
import type { CreatorCode, CreatorOffer } from "~/lib/creator-code";
import { presentPaywall } from "~/lib/paywall";

/** Where onboarding goes on to, whatever the step's outcome. */
const CREATE_PLAN = "/plans/create";

/** The `sm` spacing token in points: the footer's gutter under its buttons. */
const FOOTER_GUTTER = 16;

/** A refusal shown on the field, a 429 with its wait. */
type Refusal =
  | { readonly reason: Exclude<CreatorCodeRefusal, "rate_limited"> }
  | { readonly reason: "rate_limited"; readonly seconds: number };

/** The API's statuses that are a refusal the User can act on, not a bug. */
const EXPECTED_STATUSES = new Set([404, 409, 503]);

/** Why the Public API (or the connection) didn't take the code. */
const refusalOf = (error: unknown): Refusal => {
  const seconds = rateLimitedFor(error);

  if (seconds !== null) {
    return { reason: "rate_limited", seconds };
  }

  const status = error instanceof ApiError ? error.status : null;

  if (status === 404) {
    return { reason: "unknown_code" };
  }

  if (status === 409) {
    return { reason: "already_has_code" };
  }

  // No answer (offline) is the User's connection; any status but the
  // API's own refusals is ours to look at.
  if (status !== null && !EXPECTED_STATUSES.has(status)) {
    Sentry.captureException(error);
  }

  return { reason: "unavailable" };
};

interface Accepted {
  readonly creatorCode: CreatorCode;
  readonly offer: CreatorOffer;
}

/** The accepted code, as the card in place of the field (Figma's Code Applied). */
const AppliedCode = ({ code }: { code: string }) => {
  const { t } = useTranslation();

  return (
    <View
      accessibilityLabel={t("promoCode.spoken.appliedCode", { code })}
      accessible
      className="border-continuous border-primary bg-card gap-xs px-sm py-xs flex-row items-center rounded-lg border"
      testID="promo-code-applied"
    >
      <SymbolImage
        className="text-title-3 text-primary shrink-0"
        name="checkmark.circle.fill"
      />
      <View className="shrink">
        <Text className="text-caption-1 text-muted-foreground">
          {t("promoCode.label")}
        </Text>
        <Text className="text-mono-body-semibold text-foreground">{code}</Text>
      </View>
    </View>
  );
};

const PromoCodeScreen = () => {
  const { t } = useTranslation();
  const { user } = useUser();
  const insets = useSafeAreaInsets();
  const footerPadding = Math.max(insets.bottom, FOOTER_GUTTER);

  const [text, setText] = useState("");
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const [accepted, setAccepted] = useState<Accepted | null>(null);
  const [isPreparing, setIsPreparing] = useState(false);
  const [isLeaving, setIsLeaving] = useState(false);
  // Set at once on the first press, so a double tap opens one paywall.
  const leaving = useRef(false);
  // After a 429, Apply waits out the API's `Retry-After`: when it has passed
  // (ms since the epoch), kept whatever the User types meanwhile.
  const [waitUntil, setWaitUntil] = useState<number | null>(null);

  const { isPending, mutate } = useApplyCreatorCodeMutation();
  const isChecking = isPending || isPreparing;

  // The User's own code, once a 409 has had the Clerk User reloaded.
  const heldCode = creatorCodeOf(user);
  const hasCode = refusal?.reason === "already_has_code";

  const refusalMessage = (() => {
    switch (refusal?.reason) {
      case undefined: {
        return;
      }

      case "unknown_code": {
        return t("promoCode.errors.notFound");
      }

      case "already_has_code": {
        return heldCode
          ? t("promoCode.errors.alreadyHasCodeFrom", { name: heldCode.name })
          : t("promoCode.errors.alreadyHasCode");
      }

      case "rate_limited": {
        return t("common.rateLimited", { seconds: refusal.seconds });
      }

      case "unavailable": {
        return t("promoCode.errors.unavailableOnboarding");
      }
    }
  })();

  const handleChangeText = useCallback(
    (next: string) => {
      setText(next);

      // Typing again clears what was wrong with the last try, but for a
      // code the User already has, which no other code changes.
      if (refusal && refusal.reason !== "already_has_code") {
        setRefusal(null);
      }
    },
    [refusal]
  );

  const code = text.trim();

  const canApply = code !== "" && !hasCode && !isChecking && waitUntil === null;

  useEffect(() => {
    if (waitUntil === null) {
      return;
    }

    const timer = setTimeout(
      () => setWaitUntil(null),
      Math.max(0, waitUntil - Date.now())
    );

    return () => clearTimeout(timer);
  }, [waitUntil]);

  // While a code is checked, and once one is accepted, the step holds: the
  // claim can't be called back, and the accepted code is the User's for
  // good, its offer shown here or nowhere. The header's back item and the
  // swipe are off too; this also holds Android's back.
  const disablePrevention = usePreventRemove(isChecking || accepted !== null);

  const showRefusal = useCallback(async (next: Refusal) => {
    void analytics.send("Creator Code Refused", { reason: next.reason });

    // The code the User has, and its Creator's name, are in the metadata
    // the API just wrote.
    if (next.reason === "already_has_code") {
      await reloadClerkUser();
    }

    if (next.reason === "rate_limited") {
      setWaitUntil(Date.now() + next.seconds * 1000);
    }

    setRefusal(next);
  }, []);

  const showAccepted = useCallback(
    async (creatorCode: CreatorCode) => {
      void analytics.send("Creator Code Accepted", { code: creatorCode.code });

      setIsPreparing(true);
      const offer = await prepareCreatorOffer(creatorCode.code);
      setIsPreparing(false);
      setAccepted({ creatorCode, offer });

      const applied = t("promoCode.applied", { name: creatorCode.name });

      AccessibilityInfo.announceForAccessibility(
        offer === "free_month"
          ? `${applied}. ${t("promoCode.freeMonth")}`
          : applied
      );
    },
    [t]
  );

  const handleApply = useCallback(() => {
    if (!canApply) {
      return;
    }

    setRefusal(null);

    mutate(
      { code },
      {
        onError: (error) => {
          void showRefusal(refusalOf(error));
        },
        onSuccess: (creatorCode) => {
          void showAccepted(creatorCode);
        },
      }
    );
  }, [canApply, code, mutate, showAccepted, showRefusal]);

  // Read each refusal out as it lands: the field reads it as its hint too,
  // once VoiceOver is back on it.
  useEffect(() => {
    if (refusalMessage) {
      AccessibilityInfo.announceForAccessibility(refusalMessage);
    }
  }, [refusalMessage]);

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
          {accepted ? (
            <AppliedCode code={accepted.creatorCode.code} />
          ) : (
            <Input
              accessibilityLabel={t("promoCode.label")}
              autoCapitalize="characters"
              autoComplete="off"
              autoCorrect={false}
              editable={!isChecking}
              error={refusalMessage}
              onChangeText={handleChangeText}
              onSubmitEditing={handleApply}
              placeholder={t("promoCode.placeholder")}
              returnKeyType="go"
              spellCheck={false}
              testID="promo-code-input"
              textContentType="none"
              value={text}
            />
          )}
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
                <Button
                  accessibilityLabel={
                    isChecking ? t("promoCode.spoken.checking") : undefined
                  }
                  disabled={!canApply}
                  isLoading={isChecking}
                  label={t("promoCode.apply")}
                  loadingLabel={t("promoCode.apply")}
                  onPress={handleApply}
                  size="lg"
                  testID="promo-code-apply"
                />
              </>
            )}
          </View>
        </KeyboardStickyView>
      </View>
    </>
  );
};

export default PromoCodeScreen;
