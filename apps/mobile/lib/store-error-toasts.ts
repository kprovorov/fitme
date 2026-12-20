import { LogBox } from "react-native";

// What RevenueCat logs when it can't reach the App Store, and so has no
// products: the store's error itself, then each failure it causes.
const STORE_ERRORS = [
  /^\[RevenueCat\] .*There was a problem with the App Store\./u,
  /^\[RevenueCat\] [\s\S]*None of the products registered in the RevenueCat dashboard could be fetched/u,
];

/**
 * Keeps those errors from showing as toasts in a development build. A cloud
 * simulator never reaches the App Store, so they come on every launch, and
 * their toast covers the buttons at the bottom of the screen and takes their
 * taps. They still reach Metro's log, and any other error still shows a toast.
 */
export const hideStoreErrorToasts = () => {
  LogBox.ignoreLogs(STORE_ERRORS);
};
