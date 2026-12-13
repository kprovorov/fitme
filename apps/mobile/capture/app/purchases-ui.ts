/**
 * `react-native-purchases-ui` in the capture build (`metro/capture.mjs`): no
 * paywall. A Scene that reaches one fails, since a purchase is never part of
 * a capture.
 */
import { unavailable } from "./unavailable";

const RevenueCatUI = {
  presentPaywall: unavailable("RevenueCatUI.presentPaywall"),
};

export default RevenueCatUI;
