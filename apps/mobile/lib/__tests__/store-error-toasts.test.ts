import { beforeAll, describe, expect, it, jest } from "@jest/globals";
import { LogBox } from "react-native";

import { hideStoreErrorToasts } from "~/lib/store-error-toasts";

// React Native's own LogBox (jest-expo's does nothing), with the two functions
// it decides by whether a logged error gets a toast. None of them has types.
const { default: realLogBox } = jest.requireActual<{
  default: Pick<typeof LogBox, "ignoreLogs">;
}>("react-native/Libraries/LogBox/LogBox");

const { isMessageIgnored } = jest.requireActual<{
  isMessageIgnored: (message: string) => boolean;
}>("react-native/Libraries/LogBox/Data/LogBoxData");

const { parseLogBoxLog } = jest.requireActual<{
  parseLogBoxLog: (args: readonly unknown[]) => {
    message: { content: string };
  };
}>("react-native/Libraries/LogBox/Data/parseLogBoxLog");

/** Whether `console.error(...args)` shows a toast in a development build. */
const showsToast = (...args: unknown[]) =>
  !isMessageIgnored(parseLogBoxLog(args).message.content);

// Copied from Metro's log of an EAS cloud simulator.
const NO_PRODUCTS =
  "There's a problem with your configuration. None of the products registered in the RevenueCat dashboard could be fetched from App Store Connect (or the StoreKit Configuration file if one is being used). \nMore information: https://rev.cat/why-are-offerings-empty";

const STORE_ERRORS = [
  "[RevenueCat] 🍎‼️ There was a problem with the App Store. ",
  `[RevenueCat] 🍎‼️ Error fetching offerings - The operation couldn’t be completed. (RevenueCat.OfferingsManager.Error error 1.)\n${NO_PRODUCTS}\nUnderlying error: There was a problem with the App Store. `,
  `[RevenueCat] 😿‼️ There is an issue with your configuration. Check the underlying error for more details.\nMore information: https://rev.cat/sdk-troubleshooting ${NO_PRODUCTS} `,
];

const OTHER_ERRORS = [
  "Something unrelated broke",
  "There was a problem with the App Store.",
  "[RevenueCat] 🍎‼️ There was a problem with the App Store. The purchase failed.",
  `[RevenueCat] 🍎‼️ Error fetching offerings - The operation couldn’t be completed. (RevenueCat.OfferingsManager.Error error 1.)\n${NO_PRODUCTS}`,
  "[RevenueCat] 😿‼️ The receipt is not valid.",
  "[RevenueCat] 😿‼️ There is an issue with your configuration. Check the underlying error for more details.\nInvalid API Key.",
  "[RevenueCat] 🍎‼️ Error fetching offerings - The operation couldn’t be completed. (RevenueCat.OfferingsManager.Error error 0.)",
];

describe("hideStoreErrorToasts", () => {
  beforeAll(() => {
    jest.spyOn(LogBox, "ignoreLogs").mockImplementation(realLogBox.ignoreLogs);
    hideStoreErrorToasts();
  });

  it.each(STORE_ERRORS)("shows no toast for %j", (message) => {
    expect(showsToast(message)).toBe(false);
  });

  it.each(OTHER_ERRORS)("still shows a toast for %j", (message) => {
    expect(showsToast(message)).toBe(true);
  });
});
