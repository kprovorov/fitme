import { router } from "expo-router";
import type { Href } from "expo-router";
// The container's ref expo-router keeps (`useNavigationContainerRef()`
// answers it), read here outside React: the stack's state, never changed
// through it.
import { navigationRef } from "expo-router/build/global-state/navigationRef";

import { isNewOnboardingOn } from "~/lib/new-onboarding";

/** The tabs' route in the root stack. */
const TABS = "(tabs)";

interface NavigationState {
  readonly routes: readonly {
    readonly name: string;
    readonly state?: NavigationState;
  }[];
}

/**
 * Whether the tabs are in the root stack. The container's state holds the
 * root layout (`__root`), whose own state is the root stack.
 */
export const hasTabs = (): boolean => {
  // SAFETY: React Navigation's state is a NavigationState; only the route names it holds are read.
  const container = navigationRef.getRootState() as NavigationState | undefined;

  return (container?.routes ?? []).some(
    (layout) =>
      layout.state?.routes.some((screen) => screen.name === TABS) ?? false
  );
};

/**
 * Closes the signed-out screens and onboarding for `href`, a tab. `dismissTo`,
 * never a `replace` or a `Redirect`: a log-out from a screen over the tabs
 * leaves them underneath, so replacing would stack a second set of tabs, each
 * with its own Home (FIT-1254). With no tabs underneath it replaces the top
 * screen.
 *
 * With the new onboarding on, a cold signed-out start puts its Welcome at the
 * bottom of the stack and Log In over it, so that replace would leave Welcome
 * under the tabs: with no tabs underneath, every screen over the first is
 * closed and the tabs take its place.
 */
export const leaveForTab = (href: Href): void => {
  if (isNewOnboardingOn() && !hasTabs()) {
    if (router.canDismiss()) {
      router.dismissAll();
    }

    router.replace(href);

    return;
  }

  router.dismissTo(href);
};

/**
 * Leaves the signed-out screens for the Workout tab once the User has signed
 * in, and onboarding once it's done (`leaveForTab`).
 */
export const leaveForWorkoutTab = (): void => {
  leaveForTab("/");
};
