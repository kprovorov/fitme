/**
 * **The one way to show the paywall**: RevenueCat's own paywall, with a
 * `Paywall Opened` event naming the screen that sent the User to it, since
 * RevenueCat's paywall events say it was shown but not from where. The event
 * carries the source alone: no ids, no text. It goes out as the app asks
 * RevenueCat for the paywall, not once it has closed, so a User who buys and
 * leaves the app before closing it still counts.
 */
import RevenueCatUI from "react-native-purchases-ui";

import { analytics } from "~/lib/analytics";
import type { PaywallSource } from "~/lib/analytics";

export const presentPaywall = (source: PaywallSource): void => {
  void analytics.send("Paywall Opened", { source });
  void RevenueCatUI.presentPaywall();
};
