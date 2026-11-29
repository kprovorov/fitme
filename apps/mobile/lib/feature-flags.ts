/**
 * The app's feature flags, each off by default. A build turns one on through
 * its `EXPO_PUBLIC_` variable (a local toggle, never in Infisical); a test
 * switches it with its setter, and `after-each.ts` puts every flag back.
 */

const arnoldRedesignFromEnv = () =>
  process.env.EXPO_PUBLIC_ARNOLD_REDESIGN === "true";

let arnoldRedesign = arnoldRedesignFromEnv();

/**
 * The Arnold redesign (project "Arnold redesign: cards and Plan Proposals",
 * ADR 0027): Arnold's cards and Plan Proposals. Off, a send carries no
 * `cards` and no `timeZone`, so Arnold treats the build as an old one, and
 * the Conversation draws no card. Removed once the redesign is complete.
 */
export const isArnoldRedesignEnabled = (): boolean => arnoldRedesign;

/** Switches the Arnold redesign on or off, for a test. */
export const setArnoldRedesignEnabled = (enabled: boolean): void => {
  arnoldRedesign = enabled;
};

/** Puts every flag back to the build's own value. */
export const resetFeatureFlags = (): void => {
  arnoldRedesign = arnoldRedesignFromEnv();
};
