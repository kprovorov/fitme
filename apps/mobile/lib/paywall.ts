/**
 * **The one way to show the paywall**: RevenueCat's own paywall, with a
 * `Paywall Opened` event naming the screen that sent the User to it, since
 * RevenueCat's paywall events say it was shown but not from where. The event
 * carries the source alone: no ids, no text. It goes out as the app asks
 * RevenueCat for the paywall, not once it has closed, so a User who buys and
 * leaves the app before closing it still counts. It resolves once the
 * paywall has closed (bought, restored or dismissed), for a caller that moves
 * on after it, and never rejects: a paywall that couldn't be shown is
 * reported.
 */
import * as Sentry from "@sentry/react-native";
import RevenueCatUI from "react-native-purchases-ui";

import { analytics } from "~/lib/analytics";
import type { PaywallSource } from "~/lib/analytics";

export const presentPaywall = async (source: PaywallSource): Promise<void> => {
  void analytics.send("Paywall Opened", { source });

  try {
    await RevenueCatUI.presentPaywall();
  } catch (error) {
    Sentry.captureException(error);
  }
};
