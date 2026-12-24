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
import type { CustomerInfo, PurchasesOfferings } from "react-native-purchases";
import { z } from "zod";

import { withinTime } from "~/lib/within-time";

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

/** What the store says about this person's free trial of a product, if it can. */
const trialStatusOf = async (product: string) => {
  const eligibility = await Purchases.checkTrialOrIntroductoryPriceEligibility([
    product,
  ]);

  return eligibility[product]?.status;
};

/**
 * Whether the store says for sure that this person has used the free trial,
 * so no Creator code can give them a free month: the store allows one per
 * subscription group (ADR 0032), and the Creator offering's annual plan is
 * the one asked about, whichever offering RevenueCat serves them now. `false`
 * for every other answer, a store that can't say included. Rejects with
 * RevenueCat's error when it can't be asked.
 */
export const isFreeTrialUsed = async (): Promise<boolean> => {
  const offerings = await Purchases.getOfferings();
  const product = offerings.all[CREATOR_OFFERING]?.annual?.product.identifier;

  return (
    product !== undefined &&
    (await trialStatusOf(product)) ===
      INTRO_ELIGIBILITY_STATUS.INTRO_ELIGIBILITY_STATUS_INELIGIBLE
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
 * What the offerings RevenueCat serves this customer hold for them: Fitme
 * Pro already, the Creator offering with its annual plan's trial (the store
 * asked whether it's still theirs), or not. Rejects with RevenueCat's error
 * when the store can't be asked.
 */
const offerOf = async (
  offerings: PurchasesOfferings,
  customerInfo: CustomerInfo
): Promise<CreatorOffer> => {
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

  return (await trialStatusOf(product)) ===
    INTRO_ELIGIBILITY_STATUS.INTRO_ELIGIBILITY_STATUS_ELIGIBLE
    ? "free_month"
    : "no_trial";
};

/**
 * What the User's Creator code offers them now, for the Subscription card's
 * reminder (`useCreatorOfferQuery`): a read of the offerings RevenueCat
 * already serves, with no attribute set and nothing synced (`auth-sync.tsx`
 * sets the attribute on every identify, and `prepareCreatorOffer` syncs it
 * when a code is accepted), so a refresh of the card costs none of
 * RevenueCat's sync budget. Rejects with RevenueCat's error.
 */
export const readCreatorOffer = async (
  customerInfo: CustomerInfo
): Promise<CreatorOffer> =>
  await offerOf(await Purchases.getOfferings(), customerInfo);

/** How long an accepted code waits for its offer before promising nothing. */
export const CREATOR_OFFER_WAIT_MS = 10_000;

/** `prepareCreatorOffer`'s own calls, a failure reported as `none`. */
const syncCreatorOffer = async (code: string): Promise<CreatorOffer> => {
  try {
    await Purchases.setAttributes({ [CREATOR_CODE_ATTRIBUTE]: code });
    const offerings = await Purchases.syncAttributesAndOfferingsIfNeeded();
    // After the sync, so a purchase it brought in counts.
    // oxlint-disable-next-line react-doctor/server-sequential-independent-await -- the customer is read once the sync has landed, as it was before FIT-1224
    const customerInfo = await Purchases.getCustomerInfo();

    return await offerOf(offerings, customerInfo);
  } catch (error) {
    Sentry.captureException(error);

    return "none";
  }
};

/**
 * Sets the `creator_code` attribute and has RevenueCat sync it and fetch the
 * offerings it now serves, then asks the store whether the Creator
 * offering's annual plan still has its trial for this person. Never throws:
 * whatever can't be read leaves the promise out (and is reported), and the
 * attribute is set again whenever the User is next identified to RevenueCat
 * (`components/auth-sync.tsx`). A store that doesn't answer within
 * `CREATOR_OFFER_WAIT_MS` counts as unread: the screens that wait for this
 * can't be closed meanwhile.
 */
export const prepareCreatorOffer = async (
  code: string
): Promise<CreatorOffer> =>
  await withinTime(syncCreatorOffer(code), CREATOR_OFFER_WAIT_MS, "none");
