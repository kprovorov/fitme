/**
 * The flag hiding the new onboarding (project "New onboarding", Rollout):
 * off in every build, so nothing changes until all of it is ready. A
 * development build switches it on with `EXPO_PUBLIC_NEW_ONBOARDING=true`
 * (in the gitignored `apps/mobile/.env`, or the shell Metro starts from), and
 * a test with `overrideNewOnboarding(true)`. A released build is never a
 * development build (`__DEV__`), so neither reaches it, whatever its
 * environment. The ticket that switches the new onboarding on removes this
 * flag with the old screens.
 */

// React Native's global: true in development builds, and under Jest.
declare const __DEV__: boolean;

const fromEnvironment = (): boolean =>
  __DEV__ && process.env.EXPO_PUBLIC_NEW_ONBOARDING === "true";

let override: boolean | null = null;

/** Whether the new onboarding is on in this build. */
export const isNewOnboardingOn = (): boolean => override ?? fromEnvironment();

/**
 * Tests only: `true` turns the new onboarding on, `false` off, `null` goes
 * back to the build's own answer. The shared Jest setup turns it off, so a
 * developer's `EXPO_PUBLIC_NEW_ONBOARDING` never reaches a test.
 */
export const overrideNewOnboarding = (on: boolean | null): void => {
  override = on;
};

/** Where the new onboarding's screens live: its first one is Welcome. */
export const NEW_ONBOARDING_START = "/start" as const;

/**
 * Where a signed-out User starts: the new Welcome while the flag is on,
 * today's auth Welcome otherwise.
 */
export const signedOutStart = (): "/auth" | typeof NEW_ONBOARDING_START =>
  isNewOnboardingOn() ? NEW_ONBOARDING_START : "/auth";
