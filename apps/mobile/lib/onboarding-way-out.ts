/**
 * What onboarding still has to do once a screen of its has closed (FIT-1335),
 * in memory only, for the one User it's for: the promo code sheet's way on,
 * which the summary takes, and "Your profile is saved", which the tabs open.
 * Each is taken once, and both are forgotten on sign-out, so whoever signs in
 * next never meets them.
 */

/** Where the User goes on to from the paywall, and who they were. */
export interface WayOut {
  isPro: boolean;
  userId: string;
}

let wayOut: WayOut | null = null;
let profileSavedFor: string | null = null;

/** Leaves the summary the way on, for once the sheet over it has closed. */
export const leaveWayOut = (next: WayOut) => {
  wayOut = next;
};

/** The way on left for `userId`, once. */
export const takeWayOut = (userId: string | undefined): WayOut | null => {
  const taken = wayOut;
  wayOut = null;

  return taken?.userId === userId ? taken : null;
};

/** Has the tabs open "Your profile is saved" for `userId` as they appear. */
export const showProfileSaved = (userId: string) => {
  profileSavedFor = userId;
};

/** Whether it's still to be shown to `userId`, once. */
export const takeProfileSaved = (userId: string | undefined): boolean => {
  const owner = profileSavedFor;
  profileSavedFor = null;

  return owner !== null && owner === userId;
};

/** On sign-out. */
export const forgetOnboardingWayOut = () => {
  wayOut = null;
  profileSavedFor = null;
};
