/**
 * `react-native-purchases` in the capture build (`metro/capture.mjs`): the
 * fake RevenueCat customer the screen tests run on
 * (`test-utils/fake-revenuecat.ts`), on the Scene's Subscription
 * (`runtime.tsx` sets it). No RevenueCat code is in the bundle, so nothing
 * reaches RevenueCat or the store.
 */
import { purchasesModule } from "~/test-utils/fake-revenuecat";

export default purchasesModule.default;
