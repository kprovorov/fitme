/**
 * The promo code form (ADR 0032; Users read "promo code", the code is a
 * Creator code), shared by onboarding's step (`app/onboarding/promo-code.tsx`),
 * the new onboarding's sheet (`app/start/summary/promo-code.tsx`) and the
 * Subscription screen's sheet (`app/promo-code.tsx`): the field's text, Apply,
 * each refusal and the accepted code with its offer. Where each goes once
 * it's done is its own.
 *
 * Apply sends the code to `PUT /v1/creator-code` and reloads the Clerk User.
 * Each refusal is shown on the field, the text kept: a code no Creator has, a
 * User who already has one (Apply then stays off), a code that couldn't be
 * checked, and a 429's wait. An accepted code sets the RevenueCat attribute
 * and refreshes the offerings (`prepareCreatorOffer`), then says whose code
 * it is, with the free month only when RevenueCat serves the Creator offering
 * and the store says this person can still get its trial.
 */
import { useUser } from "@clerk/expo";
import { ApiError, rateLimitedFor } from "@fitme/api-client";
import * as Sentry from "@sentry/react-native";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { AccessibilityInfo } from "react-native";

import {
  reloadClerkUser,
  useApplyCreatorCodeMutation,
} from "~/hooks/mutations/creator-code";
import { analytics } from "~/lib/analytics";
import type { CreatorCodeRefusal } from "~/lib/analytics";
import { creatorCodeOf, prepareCreatorOffer } from "~/lib/creator-code";
import type { CreatorCode, CreatorOffer } from "~/lib/creator-code";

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

/** A code the Public API took, and what it offers this User. */
export interface AcceptedCreatorCode {
  readonly creatorCode: CreatorCode;
  readonly offer: CreatorOffer;
}

/**
 * Where the form is: onboarding's step, whose "couldn't check" message points
 * the User at Skip and the Subscription screen, or a sheet, the Subscription
 * screen's or the new onboarding's, which has no Skip.
 */
export type PromoCodeContext = "onboarding" | "sheet";

export const usePromoCodeForm = (context: PromoCodeContext) => {
  const { t } = useTranslation();
  const { user } = useUser();
  const queryClient = useQueryClient();

  const [text, setText] = useState("");
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const [accepted, setAccepted] = useState<AcceptedCreatorCode | null>(null);
  const [isPreparing, setIsPreparing] = useState(false);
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
        return context === "onboarding"
          ? t("promoCode.errors.unavailableOnboarding")
          : t("promoCode.errors.unavailable");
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
      // The Subscription card's reminder may have read the offerings while
      // the reloaded User already had the code but RevenueCat didn't yet.
      void queryClient.invalidateQueries({
        queryKey: ["rc-customer-info", "creator-offer"],
      });
      setIsPreparing(false);
      setAccepted({ creatorCode, offer });

      const applied = t("promoCode.applied", { name: creatorCode.name });

      AccessibilityInfo.announceForAccessibility(
        offer === "free_month"
          ? `${applied}. ${t("promoCode.freeMonth")}`
          : applied
      );
    },
    [queryClient, t]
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

  return {
    accepted,
    canApply,
    handleApply,
    handleChangeText,
    isChecking,
    refusalMessage,
    text,
  };
};

/** What `usePromoCodeForm` answers, for the field to render. */
export type PromoCodeForm = ReturnType<typeof usePromoCodeForm>;
