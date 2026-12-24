import { proEntitlement } from "@fitme/core";
import * as Sentry from "@sentry/react-native";
import Purchases from "react-native-purchases";
import type { CustomerInfo } from "react-native-purchases";
import { createMutation, createQuery } from "react-query-kit";

import { getClerk } from "~/lib/clerk";
import {
  creatorCodeOf,
  isFreeTrialUsed,
  readCreatorOffer,
  shouldAskForCreatorCode,
} from "~/lib/creator-code";
import type { CreatorOffer } from "~/lib/creator-code";
import { subscriptionOf } from "~/lib/subscription";
import type { Subscription } from "~/lib/subscription";

const IS_E2E = process.env.EXPO_PUBLIC_E2E_ENABLED === "true";

/**
 * The signed-in Clerk User's customer, never another's. RevenueCat starts
 * every launch, and every sign-in, as whoever it last knew (an anonymous
 * customer after a sign-out or a fresh install) until `auth-sync.tsx` logs
 * the User in, and a screen can read before that lands: a Pro User was then
 * answered free, and the Arnold screen showed them the paywall (FIT-939).
 * So a read logs the User in first whenever RevenueCat names someone else,
 * which is a no-op on RevenueCat's side once `auth-sync` has done it too.
 * Signed out, it reads whoever RevenueCat knows.
 */
const readSignedInCustomer = async (): Promise<CustomerInfo> => {
  const userId = getClerk().user?.id;

  if (userId && (await Purchases.getAppUserID()) !== userId) {
    const { customerInfo } = await Purchases.logIn(userId);

    return customerInfo;
  }

  return await Purchases.getCustomerInfo();
};

export const useCustomerInfoQuery = createQuery<CustomerInfo | null>({
  fetcher: async (): Promise<CustomerInfo | null> => {
    if (IS_E2E) {
      return null;
    }

    return await readSignedInCustomer();
  },
  queryKey: ["rc-customer-info"],
});

export const useIsProQuery = createQuery<boolean>({
  fetcher: async (): Promise<boolean> => {
    if (IS_E2E) {
      return false;
    }

    const customerInfo = await readSignedInCustomer();

    return customerInfo.entitlements.active[proEntitlement] !== undefined;
  },
  queryKey: ["rc-is-pro"],
});

/**
 * The User's Subscription (`~/lib/subscription`), read from RevenueCat's
 * client `customerInfo`. Under the customer info key, so a refresh of it (pull
 * to refresh, a purchase's update) reads this too. Not retried: a failure is
 * the card's own error with Try Again.
 */
export const useSubscriptionQuery = createQuery<Subscription>({
  fetcher: async (): Promise<Subscription> =>
    subscriptionOf(IS_E2E ? null : await readSignedInCustomer()),
  queryKey: ["rc-customer-info", "subscription"],
  retry: false,
});

/**
 * What the User's Creator code offers them now (`readCreatorOffer`, which
 * sets and syncs nothing: `auth-sync.tsx` sets the attribute): the
 * Subscription card names the offer only while it's `free_month`, RevenueCat
 * serving the Creator offering and the store saying its trial is still
 * theirs. Under the customer info key, so a purchase's update reads it
 * again. Not retried: a failure only leaves the reminder out.
 */
export const useCreatorOfferQuery = createQuery<CreatorOffer, { code: string }>(
  {
    // The code is in the key, so another code reads again.
    fetcher: async (): Promise<CreatorOffer> => {
      if (IS_E2E) {
        return "none";
      }

      return await readCreatorOffer(await readSignedInCustomer());
    },
    queryKey: ["rc-customer-info", "creator-offer"],
    retry: false,
  }
);

/**
 * How long Get my plan waits for RevenueCat and the store before it goes on
 * without their answer.
 */
export const PROMO_CODE_ANSWER_WAIT_MS = 4000;

/** What `read` answers, or `undefined` when it fails, which is reported. */
const answerOrNone = async <T>(
  read: () => Promise<T>
): Promise<T | undefined> => {
  try {
    return await read();
  } catch (error) {
    Sentry.captureException(error);
  }
};

/**
 * Whether onboarding asks the signed-in User for a promo code before the
 * paywall (`app/start/summary/promo-code.tsx`): not one who has a code, has
 * paid before or has used the free trial, who could only be promised a free
 * month they can't have. Whatever can't be read, or takes longer than
 * `PROMO_CODE_ANSWER_WAIT_MS`, counts as not known, and then they're asked.
 * The Subscription screen's rule is its own (`shouldAskForCreatorCode`).
 * Never rejects: a failure is reported.
 */
export const shouldAskForPromoCode = async (): Promise<boolean> => {
  const creatorCode = creatorCodeOf(getClerk().user);

  if (creatorCode !== null) {
    return false;
  }

  if (IS_E2E) {
    return true;
  }

  const tooLong = Promise.withResolvers<undefined>();

  const timer = setTimeout(
    tooLong.resolve,
    PROMO_CODE_ANSWER_WAIT_MS,
    undefined
  );

  // Both asked at once, sharing the one wait.
  const customerInfo = Promise.race([
    answerOrNone(readSignedInCustomer),
    tooLong.promise,
  ]);

  const trialUsed = Promise.race([
    answerOrNone(isFreeTrialUsed),
    tooLong.promise,
  ]);

  const isAsked =
    shouldAskForCreatorCode(creatorCode, await customerInfo) &&
    (await trialUsed) !== true;

  clearTimeout(timer);

  return isAsked;
};

/**
 * The billing period (ISO 8601, `P1M`, `P1Y`) of the store product a
 * Subscription was bought as, `null` when the store doesn't sell it or has
 * none. On Google Play one subscription has several base plans, each its own
 * product (`<subscription>:<base plan>`), so the one bought is matched by its
 * base plan. Its Subscription screen's plan line reads it; a failure leaves
 * the line without a period, so it isn't retried.
 */
export const useProductPeriodQuery = createQuery<
  string | null,
  { productIdentifier: string; productPlanIdentifier: string | null }
>({
  fetcher: async ({
    productIdentifier,
    productPlanIdentifier,
  }): Promise<string | null> => {
    const products = await Purchases.getProducts([productIdentifier]);

    const planIdentifier =
      productPlanIdentifier === null
        ? productIdentifier
        : `${productIdentifier}:${productPlanIdentifier}`;

    const product =
      products.find(({ identifier }) => identifier === planIdentifier) ??
      (productPlanIdentifier === null ? products[0] : undefined);

    return product?.subscriptionPeriod ?? null;
  },
  queryKey: ["rc-product-period"],
  retry: false,
  staleTime: Number.POSITIVE_INFINITY,
});

/**
 * Restore Purchases: asks the store for the User's purchases, answering
 * whether that left them with Fitme Pro. The caller reads the Subscription
 * again afterwards (RevenueCat's customer info listener in `auth-sync.tsx`
 * does too, but only when the customer changed).
 */
export const useRestorePurchasesMutation = createMutation<boolean>({
  mutationFn: async (): Promise<boolean> => {
    const customerInfo = await Purchases.restorePurchases();

    return subscriptionOf(customerInfo).kind === "pro";
  },
});
