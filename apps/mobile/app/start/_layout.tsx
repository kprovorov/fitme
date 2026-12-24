import { Redirect, Stack } from "expo-router";

import { useScreenBackground } from "~/hooks/screen-background";
import { isNewOnboardingOn } from "~/lib/new-onboarding";

/**
 * The new onboarding's screens (project "New onboarding"), open to a
 * signed-out User as well as a signed-in one, unlike today's onboarding.
 * Behind its flag (`~/lib/new-onboarding`): with the flag off, a link here
 * lands on today's auth Welcome instead.
 */
const Layout = () => {
  const screenBackground = useScreenBackground();

  if (!isNewOnboardingOn()) {
    return <Redirect href="/auth" />;
  }

  return (
    <Stack
      screenOptions={{
        contentStyle: screenBackground,
        headerBackButtonDisplayMode: "minimal",
        headerShown: false,
        headerTitle: "",
        headerTransparent: true,
      }}
    />
  );
};

export default Layout;
