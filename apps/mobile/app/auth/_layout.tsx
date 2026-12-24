import { useAuth } from "@clerk/expo";
import { router, Stack, useFocusEffect, usePathname } from "expo-router";
import { useCallback, useLayoutEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, Platform, Pressable, View } from "react-native";
import { useCSSVariable } from "uniwind";

import { invalidateAuthOperation } from "~/components/auth/operation";
import { Text } from "~/components/ui/text";
import { useHeaderItemColors } from "~/hooks/header-item-colors";
import { useScreenBackground } from "~/hooks/screen-background";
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

const goBack = () => router.back();

/** Back on Android, whose native stack draws no header items. */
const AndroidBackButton = () => {
  const { t } = useTranslation();

  return (
    <Pressable accessibilityRole="button" hitSlop={8} onPress={goBack}>
      <Text variant="large">{t("common.back")}</Text>
    </Pressable>
  );
};

const renderAndroidBackButton = () => <AndroidBackButton />;

interface ScreenNavigation {
  canGoBack: () => boolean;
  getState: () => { routes: readonly { key: string }[] };
}

/**
 * Whether an auth screen opened from the new Welcome, which sits under the
 * auth stack rather than in it: the stack's first screen, with something to
 * go back to. Its native back button only knows its own stack, so it gets
 * one of its own.
 */
const isOverNewWelcome = (
  navigation: ScreenNavigation,
  route: { key?: string }
): boolean =>
  isNewOnboardingOn() &&
  navigation.getState().routes[0]?.key === route.key &&
  navigation.canGoBack();

/** The back item an auth screen opened from the new Welcome shows. */
const useBackToWelcome = () => {
  const { t } = useTranslation();
  const itemColors = useHeaderItemColors();

  return useMemo(
    () => ({
      headerBackVisible: false,
      headerLeft:
        Platform.OS === "android" ? renderAndroidBackButton : undefined,
      unstable_headerLeftItems: () => [
        {
          ...itemColors.plain,
          accessibilityLabel: t("common.back"),
          icon: { name: "chevron.left" as const, type: "sfSymbol" as const },
          label: t("common.back"),
          onPress: goBack,
          type: "button" as const,
        },
      ],
    }),
    [itemColors, t]
  );
};

const Layout = () => {
  const { isLoaded, isSignedIn } = useAuth();
  const pathname = usePathname();
  // SAFETY: The imported design tokens define --color-foreground as a hex color string.
  const foreground = useCSSVariable("--color-foreground") as string;
  // SAFETY: The imported design tokens define --color-background as a hex color string.
  const background = useCSSVariable("--color-background") as string;
  const screenBackground = useScreenBackground();
  const backToWelcome = useBackToWelcome();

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
