import { storage } from "~/lib/mmkv";

/**
 * The signed-in User onboarding has been opened for, in memory only: the next
 * launch opens it again unless they skipped it or saved a Profile (the
 * `onboarding.seen.<userId>` flag).
 */
let openedFor: string | null = null;

/**
 * Whether to open onboarding for a User with no Profile, answered `true` once
 * per signed-in User: Clerk hands the app new `user` objects for the same
 * User, and a Home mounted again asks again (FIT-1254).
 */
export const claimOnboarding = (userId: string): boolean => {
  if (
    openedFor === userId ||
    storage.getBoolean(`onboarding.seen.${userId}`) === true
  ) {
    return false;
  }

  openedFor = userId;

  return true;
};

/** Lets the next sign-in open onboarding again, the same User's included. */
export const forgetOpenedOnboarding = () => {
  openedFor = null;
};
