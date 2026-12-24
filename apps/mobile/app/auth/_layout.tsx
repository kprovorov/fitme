import { useAuth } from "@clerk/expo";
import { Stack, useFocusEffect, usePathname } from "expo-router";
import { useCallback, useLayoutEffect } from "react";
import { ActivityIndicator, View } from "react-native";
import { useCSSVariable } from "uniwind";

import { invalidateAuthOperation } from "~/components/auth/operation";
import { useScreenBackground } from "~/hooks/screen-background";
import { useStackBackItem } from "~/hooks/stack-back-item";
import { leaveAfterSignIn } from "~/lib/leave-after-sign-in";
import { isNewOnboardingOn } from "~/lib/new-onboarding";

export const unstable_settings = { initialRouteName: "index" };

/**
 * Leaves the auth screens once signed in: for onboarding's landing when they
 * were opened from its account step, otherwise for the tabs a log-out left
 * underneath or in their place (`leaveAfterSignIn`, FIT-1254).
 */
const LeaveSignedIn = () => {
  useFocusEffect(leaveAfterSignIn);

  return null;
};

interface ScreenNavigation {
  canGoBack: () => boolean;
  getState: () => { routes: readonly { key: string }[] };
}

/**
 * Whether an auth screen opened from the new Welcome, which sits under the
 * auth stack rather than in it: the stack's first screen, with something to
 * go back to. Its native back button only knows its own stack, so it gets
 * one of its own (`useStackBackItem`).
 */
const isOverNewWelcome = (
  navigation: ScreenNavigation,
  route: { key?: string }
): boolean =>
  isNewOnboardingOn() &&
  navigation.getState().routes[0]?.key === route.key &&
  navigation.canGoBack();

const Layout = () => {
  const { isLoaded, isSignedIn } = useAuth();
  const pathname = usePathname();
  // SAFETY: The imported design tokens define --color-foreground as a hex color string.
  const foreground = useCSSVariable("--color-foreground") as string;
  // SAFETY: The imported design tokens define --color-background as a hex color string.
  const background = useCSSVariable("--color-background") as string;
  const screenBackground = useScreenBackground();
  const backToWelcome = useStackBackItem();

  const screenOptions = useCallback(
    ({
      navigation,
      route,
    }: {
      navigation: ScreenNavigation;
      route: { key?: string };
    }) => {
      const options = {
        contentStyle: screenBackground,
        headerBackButtonDisplayMode: "minimal" as const,
        headerShown: true,
        // An opaque header in the Screen's own color: a form scrolled up
        // goes under it rather than under the floating back button.
        headerShadowVisible: false,
        headerStyle: { backgroundColor: background },
        headerTintColor: foreground,
        headerTitle: "",
      };

      return isOverNewWelcome(navigation, route)
        ? { ...options, ...backToWelcome }
        : options;
    },
    [background, backToWelcome, foreground, screenBackground]
  );

  useLayoutEffect(() => {
    invalidateAuthOperation(pathname);

    return () => invalidateAuthOperation();
  }, [pathname]);

  if (!isLoaded) {
    return (
      <View className="flex-1 items-center justify-center">
        <ActivityIndicator colorClassName="accent-foreground" />
      </View>
    );
  }

  if (isSignedIn) {
    return <LeaveSignedIn />;
  }

  return <Stack screenOptions={screenOptions} />;
};

export default Layout;
