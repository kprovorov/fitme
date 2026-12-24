import { useAuth } from "@clerk/expo";
import { router, Stack, useFocusEffect } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useCSSVariable } from "uniwind";

import { AuthLegal } from "~/components/auth/auth-links";
import { useAuthOperation } from "~/components/auth/operation";
import { SocialAuthButtons } from "~/components/auth/social-auth-buttons";
import { Button } from "~/components/ui/button";
import { ErrorMessage } from "~/components/ui/error-message";
import { Text } from "~/components/ui/text";
import { H1 } from "~/components/ui/typography";
import { useNavigateOnce } from "~/hooks/navigate-once";
import { leaveAfterSignIn } from "~/lib/leave-after-sign-in";
import { signInProviders } from "~/lib/sign-in-providers";

/** Figma's gap between the header and the title, and above the legal line. */
const EDGE_GAP = 16;

/**
 * How far the title grows with Dynamic Type: as far as iOS's own Large
 * Title does (34 pt at the default size, 60 pt at the largest), as on the
 * questions.
 */
const TITLE_MAX_FONT_SCALE = 60 / 34;

const signUpWithEmail = () => router.push("/auth/register");

/**
 * Onboarding's account step (the iOS Figma file, Onboarding v2 / Account),
 * after the last question: the back button, "Let's create your account" and
 * its line, then Apple, Google and email in the middle of the space left,
 * which of them show following `signInProviders()` (ADR 0021), and the Terms
 * and the privacy policy at the bottom. It scrolls from the top when it
 * doesn't fit, hidden under the header.
 *
 * Apple and Google sign up (or in) right here, and a cancelled or failed try
 * leaves the User on it with the error the welcome shows today. Email opens
 * today's Sign Up form, whose emailed code screen follows. However they sign
 * in, `leaveAfterSignIn` takes them to onboarding's landing, since this
 * screen is under them in the stack; a User already signed in when it opens
 * goes there too.
 */
const AccountView = () => {
  const { t } = useTranslation();
  const { isSignedIn } = useAuth();
  const operation = useAuthOperation();
  const navigateOnce = useNavigateOnce();
  const insets = useSafeAreaInsets();
  const headerHeight = useHeaderHeight();
  // SAFETY: The imported design tokens define --color-foreground as a hex color string.
  const foreground = useCSSVariable("--color-foreground") as string;
  const providers = signInProviders();
  const busy = operation.pending !== null;

  useFocusEffect(
    useCallback(() => {
      if (isSignedIn) {
        leaveAfterSignIn();
      }
    }, [isSignedIn])
  );

  return (
    <View className="flex-1">
      <Stack.Screen
        options={{
          headerBackButtonDisplayMode: "minimal",
          headerShown: true,
          headerTintColor: foreground,
          headerTitle: "",
          headerTransparent: true,
        }}
      />
      <ScrollView
        contentContainerClassName="grow px-sm"
        contentContainerStyle={{
          paddingBottom: insets.bottom + EDGE_GAP,
          paddingTop: headerHeight + EDGE_GAP,
        }}
        contentInsetAdjustmentBehavior="never"
      >
        <View className="gap-xs">
          <H1
            className="text-foreground"
            maxFontSizeMultiplier={TITLE_MAX_FONT_SCALE}
          >
            {t("onboarding.account.title")}
          </H1>
          <Text className="text-muted-foreground">
            {t("onboarding.account.description")}
          </Text>
        </View>
        <View className="gap-xs grow justify-center py-7.5">
          {operation.error ? (
            <ErrorMessage>{operation.error}</ErrorMessage>
          ) : null}
          <SocialAuthButtons operation={operation} providers={providers} />
          <Button
            disabled={busy}
            fill
            label={t("auth.intro.email")}
            onPress={() => navigateOnce(signUpWithEmail)}
            size="lg"
            testID="continue-email-button"
            // With Apple or Google above it, Figma's secondary pill; alone,
            // the screen's one action.
            variant={providers.length > 0 ? "secondary" : "default"}
          />
        </View>
        <AuthLegal disabled={busy} />
      </ScrollView>
      {/* Figma's scroll edge effect: what scrolls under the header is
          hidden there (the white Apple button would show through a fade),
          then fades into the screen's color just below it. */}
      <View
        accessibilityElementsHidden
        className="absolute inset-x-0 top-0"
        importantForAccessibility="no-hide-descendants"
        pointerEvents="none"
      >
        <View
          className="bg-background-gradient-from"
          style={{ height: headerHeight }}
        />
        <View
          className="from-background-gradient-from bg-linear-to-b to-transparent"
          style={{ height: EDGE_GAP }}
        />
      </View>
    </View>
  );
};

export default AccountView;
