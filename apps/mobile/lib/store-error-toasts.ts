import { LogBox } from "react-native";

// What RevenueCat logs when it can't reach the App Store, and so has no
// products. Each ends where the captured message does, so one that goes on to
// say more (a failed purchase, say) still shows its toast.
const STORE_ERRORS = [
  // The store's error, alone or under "Error fetching offerings".
  /^\[RevenueCat\] \S+ (?:Error fetching offerings [\s\S]*)?There was a problem with the App Store\.\s*$/u,
  // The same failure without its cause. Products missing from App Store Connect
  // read the same here, but their offerings error above still shows its toast.
  /^\[RevenueCat\] \S+ There is an issue with your configuration\.[\s\S]*None of the products registered in the RevenueCat dashboard could be fetched[\s\S]*why-are-offerings-empty\s*$/u,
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
