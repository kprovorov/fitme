import { Redirect, Stack } from "expo-router";

import { useReduceMotion } from "~/hooks/reduce-motion";
import { useScreenBackground } from "~/hooks/screen-background";
import { isNewOnboardingOn } from "~/lib/new-onboarding";

/**
 * The new onboarding's screens (project "New onboarding"), open to a
 * signed-out User as well as a signed-in one, unlike today's onboarding.
 * Behind its flag (`~/lib/new-onboarding`): with the flag off, a link here
 * lands on today's auth Welcome instead. With Reduce Motion on, its screens
 * fade in and out rather than slide, a swipe back included.
 */
const Layout = () => {
  const screenBackground = useScreenBackground();
  const reduceMotion = useReduceMotion();

  if (!isNewOnboardingOn()) {
    return <Redirect href="/auth" />;
  }

  return (
    <Stack
      screenOptions={{
        animation: reduceMotion ? "fade" : "default",
        animationMatchesGesture: reduceMotion,
        contentStyle: screenBackground,
        headerShown: false,
      }}
    />
  );
};

export default Layout;
