import { useAuth } from "@clerk/expo";
import { router, Stack, useFocusEffect, usePathname } from "expo-router";
import { useCallback, useLayoutEffect } from "react";
import { ActivityIndicator, View } from "react-native";
import { useCSSVariable } from "uniwind";

import { invalidateAuthOperation } from "~/components/auth/operation";
import { useScreenBackground } from "~/hooks/screen-background";

export const unstable_settings = { initialRouteName: "index" };

/**
 * Leaves the auth screens once signed in. `dismissTo`, never a `Redirect`
 * (a replace): a log-out from a screen over the tabs leaves them underneath,
 * so replacing the auth screens would stack a second set of tabs, each with
 * its own Home (FIT-1254). With no tabs underneath it replaces them.
 */
const ToWorkoutTab = () => {
  useFocusEffect(useCallback(() => router.dismissTo("/"), []));

  return null;
};

const Layout = () => {
  const { isLoaded, isSignedIn } = useAuth();
  const pathname = usePathname();
  // SAFETY: The imported design tokens define --color-foreground as a hex color string.
  const foreground = useCSSVariable("--color-foreground") as string;
  // SAFETY: The imported design tokens define --color-background as a hex color string.
  const background = useCSSVariable("--color-background") as string;
  const screenBackground = useScreenBackground();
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
    return <ToWorkoutTab />;
  }

  return (
    <Stack
      screenOptions={{
        contentStyle: screenBackground,
        headerBackButtonDisplayMode: "minimal",
        headerShown: true,
        // An opaque header in the Screen's own color: a form scrolled up
        // goes under it rather than under the floating back button.
        headerShadowVisible: false,
        headerStyle: { backgroundColor: background },
        headerTintColor: foreground,
        headerTitle: "",
      }}
    />
  );
};

export default Layout;
