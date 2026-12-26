import { router } from "expo-router";
// The container's ref expo-router keeps (`useNavigationContainerRef()`
// answers it), read here outside React: the stack's state, never changed
// through it.
import { navigationRef } from "expo-router/build/global-state/navigationRef";

import { leaveForWorkoutTab } from "~/lib/leave-for-workout-tab";
import { isNewOnboardingOn } from "~/lib/new-onboarding";
import {
  AFTER_QUESTIONS,
  AFTER_SIGN_IN,
  ONBOARDING_SUMMARY,
} from "~/lib/onboarding-flow";

/** The new onboarding's stack in the root stack (`app/start/`). */
const START = "start";

/** The account step's and the landing's names in that stack. */
const ACCOUNT = AFTER_QUESTIONS.slice(`/${START}/`.length);
const LANDING = AFTER_SIGN_IN.slice(`/${START}/`.length);

/** The summary's name there: it takes the landing's place once it's saved. */
const SUMMARY = `${ONBOARDING_SUMMARY.slice(`/${START}/`.length)}/index`;

interface NavigationState {
  readonly routes: readonly {
    readonly name: string;
    readonly state?: NavigationState;
  }[];
}

/**
 * The screens open in the new onboarding's stack, bottom to top. The
 * container's state holds the root layout (`__root`), whose own state is the
 * root stack.
 */
const onboardingScreens = (): readonly string[] => {
  // SAFETY: React Navigation's state is a NavigationState; only the route names it holds are read.
  const container = navigationRef.getRootState() as NavigationState | undefined;

  return (container?.routes ?? []).flatMap((layout) =>
    (layout.state?.routes ?? []).flatMap((route) =>
      route.name === START
        ? (route.state?.routes.map(({ name }) => name) ?? [])
        : []
    )
  );
};

/**
 * Whether the User signed in from onboarding's account step: it, or the
 * landing and then the summary that take its place, is in the stack under whatever screen they
 * signed in on (the account step itself for Apple and Google, the auth
 * screens over it for email, the emailed code, Log In and a password reset).
 * Read from the stack rather than a route param, which the auth screens'
 * `replace`s would lose, or a flag, which would outlive a User going back to
 * Welcome and logging in from there.
 */
export const isSigningInFromOnboarding = (): boolean => {
  if (!isNewOnboardingOn()) {
    return false;
  }

  const screens = onboardingScreens();

  return [ACCOUNT, LANDING, SUMMARY].some((name) => screens.includes(name));
};

/**
 * Whether any of the new onboarding's screens is in the stack, one just pushed
 * and not mounted yet included.
 */
const isNewOnboardingOpen = (): boolean => {
  // SAFETY: React Navigation's state is a NavigationState; only the route names it holds are read.
  const container = navigationRef.getRootState() as NavigationState | undefined;

  return (container?.routes ?? []).some(
    (layout) => layout.state?.routes.some(({ name }) => name === START) ?? false
  );
};

/**
 * Runs `onClosed` once none of the new onboarding's screens is in the stack:
 * at once, or when the last of them closes, answering then what stops
 * waiting. Home can be mounted under them (the questions it opened, the tabs a
 * log-out left), so asking only once would miss it (FIT-1405).
 */
export const onceNewOnboardingCloses = (
  onClosed: () => void
): (() => void) | undefined => {
  if (!isNewOnboardingOpen()) {
    onClosed();

    return undefined;
  }

  const stopWaiting = navigationRef.addListener("state", () => {
    if (!isNewOnboardingOpen()) {
      stopWaiting();
      onClosed();
    }
  });

  return stopWaiting;
};

/** Whether onboarding's landing is open, saving the answers. */
export const isOnboardingLandingOpen = (): boolean =>
  onboardingScreens().includes(LANDING);

/**
 * Leaves the sign-in screens once the User is signed in: for onboarding's
 * landing (`AFTER_SIGN_IN`) when they signed in from its account step, for
 * the Workout tab otherwise, as today (`leaveForWorkoutTab`). Every way of
 * signing in calls it, and some call it twice (Apple on Sign Up both finishes
 * there and signs the auth screens' layout in): the second call finds the
 * landing, or the summary it went on to, open and does nothing, so the User
 * lands there exactly once.
 */
export const leaveAfterSignIn = (): void => {
  if (!isSigningInFromOnboarding()) {
    leaveForWorkoutTab();

    return;
  }

  if (isOnboardingLandingOpen() || onboardingScreens().includes(SUMMARY)) {
    return;
  }

  // Back to the account step, closing the auth screens over it, then the
  // landing in its place, so back from the landing never reopens it.
  router.dismissTo(AFTER_QUESTIONS);
  router.replace(AFTER_SIGN_IN);
};
