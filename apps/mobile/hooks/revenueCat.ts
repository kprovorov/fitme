import { proEntitlement } from "@fitme/core";
import Purchases from "react-native-purchases";
import type { CustomerInfo } from "react-native-purchases";
import { createMutation, createQuery } from "react-query-kit";

import { getClerk } from "~/lib/clerk";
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
