/**
 * The User's Creator code (`GLOSSARY.md`, ADR 0032), which Users read as a
 * "promo code": where the app reads it from, who is asked for one, and what
 * RevenueCat makes of it.
 *
 * The code lives in the Clerk User's public metadata, `creatorCode:
 * { code, name }`, which only the Public API writes (`PUT /v1/creator-code`)
 * and the app reloads after a code is accepted. RevenueCat serves the
 * Creator offering (its annual plan with the first month free) to a customer
 * whose `creator_code` attribute isn't empty (FIT-1215), so the app sets the
 * attribute and refreshes the offerings before it shows the paywall.
 */
import { proEntitlement } from "@fitme/core";
import * as Sentry from "@sentry/react-native";
import Purchases, { INTRO_ELIGIBILITY_STATUS } from "react-native-purchases";
import type { CustomerInfo } from "react-native-purchases";
import { z } from "zod";

/** The customer attribute RevenueCat's targeting rule reads (FIT-1215). */
export const CREATOR_CODE_ATTRIBUTE = "creator_code";

/** The offering RevenueCat serves a customer with a Creator code (FIT-1215). */
export const CREATOR_OFFERING = "creator";

/** The User's Creator code and the name of the Creator it belongs to. */
export interface CreatorCode {
  readonly code: string;
  readonly name: string;
}

const creatorCodeSchema = z.object({
  code: z.string().min(1),
  name: z.string().min(1),
});

/**
 * The Creator code in a Clerk User's public metadata, `null` without one (or
 * with one this build can't read, which counts as none).
 */
export const creatorCodeOf = (
  user: { readonly publicMetadata?: unknown } | null | undefined
): CreatorCode | null => {
  const metadata = z
    .object({ creatorCode: z.unknown() })
    .safeParse(user?.publicMetadata);

  if (!metadata.success) {
    return null;
  }

  const parsed = creatorCodeSchema.safeParse(metadata.data.creatorCode);

  return parsed.success ? parsed.data : null;
};

/**
 * Whether the customer has paid for Fitme Pro before: an entitlement, active
 * or not, whose last period wasn't a free trial, or a one-off purchase. A
 * promotional grant isn't a payment.
 */
export const hasPaidBefore = (customerInfo: CustomerInfo): boolean =>
  customerInfo.nonSubscriptionTransactions.length > 0 ||
  Object.values(customerInfo.entitlements.all).some(
    (entitlement) =>
      entitlement.periodType !== "TRIAL" && entitlement.store !== "PROMOTIONAL"
  );

/**
 * Whether the promo code step asks this User: not one who has a code, nor
 * one who has paid before. Customer info that couldn't be read (`undefined`)
 * asks.
 */
export const shouldAskForCreatorCode = (
  creatorCode: CreatorCode | null,
  customerInfo: CustomerInfo | null | undefined
): boolean => {
  if (creatorCode !== null) {
    return false;
  }

  // Unread, or a build without RevenueCat (E2E): asked.
  return (
    customerInfo === undefined ||
    customerInfo === null ||
    !hasPaidBefore(customerInfo)
  );
};

/**
 * What a Creator code offers this User once RevenueCat has it:
 * - `free_month`: RevenueCat serves the Creator offering and the store says
 *   its annual plan's free month is theirs to take;
 * - `no_trial`: the Creator offering, but no trial (the store says no, or
 *   can't say);
 * - `pro`: they already have Fitme Pro, so there's nothing to buy;
 * - `none`: RevenueCat didn't serve the Creator offering (or couldn't be
 *   asked), so no paywall promises them a month it wouldn't give.
 */
export type CreatorOffer = "free_month" | "no_trial" | "none" | "pro";

/**
 * Sets the `creator_code` attribute and has RevenueCat sync it and fetch the
 * offerings it now serves, then asks the store whether the Creator
 * offering's annual plan still has its trial for this person. Never throws:
 * whatever can't be read leaves the promise out (and is reported), and the
 * attribute is set again whenever the User is next identified to RevenueCat
 * (`components/auth-sync.tsx`).
 */
export const prepareCreatorOffer = async (
  code: string
): Promise<CreatorOffer> => {
  try {
    await Purchases.setAttributes({ [CREATOR_CODE_ATTRIBUTE]: code });
    const offerings = await Purchases.syncAttributesAndOfferingsIfNeeded();
    const customerInfo = await Purchases.getCustomerInfo();

    if (customerInfo.entitlements.active[proEntitlement] !== undefined) {
      return "pro";
    }

    const offering = offerings.current;

    if (offering?.identifier !== CREATOR_OFFERING) {
      return "none";
    }

    const product = offering.annual?.product.identifier;

    if (product === undefined) {
      return "no_trial";
    }

    const eligibility =
      await Purchases.checkTrialOrIntroductoryPriceEligibility([product]);

    return eligibility[product]?.status ===
      INTRO_ELIGIBILITY_STATUS.INTRO_ELIGIBILITY_STATUS_ELIGIBLE
      ? "free_month"
      : "no_trial";
  } catch (error) {
    Sentry.captureException(error);

    return "none";
  }
};
