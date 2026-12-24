import { useAuth } from "@clerk/expo";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, useWindowDimensions, View } from "react-native";
import type { LayoutChangeEvent } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import Logo from "~/components/brand/logo";
import { Image } from "~/components/image";
import { Button } from "~/components/ui/button";
import { Text } from "~/components/ui/text";
import { H1 } from "~/components/ui/typography";
import { useNavigateOnce } from "~/hooks/navigate-once";
import { useAppLanguage } from "~/lib/i18n";
import { prefetchIntroImages } from "~/lib/intro-images";
import { readOnboardingDraft } from "~/lib/onboarding-draft";
import { getStartedSteps } from "~/lib/onboarding-intro";

// SAFETY: Metro resolves this static asset to its numeric asset registry id.
// oxlint-disable-next-line unicorn/prefer-module, node/global-require -- Metro requires a static asset require.
const photo = require("~/assets/start/welcome-photo.jpg") as number;

/** Figma's logo on Welcome: 130 pt wide, at the logo's own proportions. */
const LOGO_WIDTH = 130;
const LOGO_HEIGHT = (LOGO_WIDTH * 24) / 78.25;

/**
 * How far the headline grows with Dynamic Type: as far as iOS's own Large
 * Title does (34 pt at the default size, 60 pt at the largest), where React
 * Native would scale it with Body to three times its size and break its
 * words apart.
 */
const HEADLINE_MAX_FONT_SCALE = 60 / 34;

/**
 * Figma ends the buttons 50 pt above the screen's bottom edge: the home
 * indicator's 34 pt inset and 16 more (the `sm` gap), and when the text
 * scrolls, it starts as far below the status bar.
 */
const EDGE_GAP = 16;

/**
 * Figma's scrim under the status bar, 120 pt tall. Text that runs taller
 * than the screen starts below it, and goes under it only as it scrolls.
 */
const TOP_SCRIM_HEIGHT = 120;

/**
 * Figma's fade: from the photo to the screen's color, over the lower 568 pt
 * of its 874, with the logo where it is about a quarter of the way in. When
 * the text runs taller (the largest text sizes, a long language), the fade
 * grows with it, so it never sits on the bright part of the photo.
 */
const FADE_SHARE = 568 / 874;
const TEXT_START_IN_FADE = 0.28;

/**
 * Opens the intro, or for a User coming back to answers they started, the
 * questions from the first one they haven't confirmed, with the ones before
 * it underneath, so back goes through them as it would have.
 */
const getStarted = (owner: string | null) => {
  for (const step of getStartedSteps(readOnboardingDraft(owner))) {
    router.push(step);
  }
};

const logIn = () => router.push("/auth/login");

/**
 * The new onboarding's Welcome (the iOS Figma file, Onboarding v2 /
 * Welcome): the photo filling the screen under a plain fade, then the logo,
 * the headline and its line, Get started and Already registered at the
 * bottom. It scrolls when it doesn't fit (a small iPhone, the largest text
 * sizes), from the top. VoiceOver skips the photo and
 * the logo, and reads the headline, its line and both buttons.
 *
 * Get started opens the intro, or the questions where the User left them
 * (`~/lib/onboarding-intro`); Already registered opens today's Log In.
 */
const WelcomeView = () => {
  const { t } = useTranslation();
  const owner = useAuth().userId ?? null;
  const navigateOnce = useNavigateOnce();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [textHeight, setTextHeight] = useState(0);
  const bottomPadding = insets.bottom + EDGE_GAP;
  const language = useAppLanguage();

  useEffect(() => {
    prefetchIntroImages(language);
  }, [language]);

  const fadeHeight = Math.max(
    height * FADE_SHARE,
    (textHeight + bottomPadding) / (1 - TEXT_START_IN_FADE)
  );

  const measureText = (event: LayoutChangeEvent) =>
    setTextHeight(event.nativeEvent.layout.height);

  return (
    <View className="flex-1">
      <View
        accessibilityElementsHidden
        className="absolute inset-0"
        importantForAccessibility="no-hide-descendants"
        pointerEvents="none"
      >
        <Image
          accessible={false}
          className="absolute inset-0"
          contentFit="cover"
          contentPosition="top"
          source={photo}
          testID="welcome-photo"
        />
      </View>
      <ScrollView
        contentContainerClassName="justify-end px-md"
        contentContainerStyle={{
          minHeight: height,
          paddingBottom: bottomPadding,
          paddingTop: Math.max(insets.top + EDGE_GAP, TOP_SCRIM_HEIGHT),
        }}
        contentInsetAdjustmentBehavior="never"
      >
        <View
          accessibilityElementsHidden
          className="via-background-gradient-to/50 to-background-gradient-to/90 absolute inset-x-0 bottom-0 bg-linear-to-b from-transparent via-20% to-45%"
          importantForAccessibility="no-hide-descendants"
          pointerEvents="none"
          style={{ height: fadeHeight }}
        />
        <View className="gap-md" onLayout={measureText}>
          <View className="gap-sm">
            <View
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            >
              <Logo height={LOGO_HEIGHT} width={LOGO_WIDTH} />
            </View>
            <View className="gap-xs">
              <H1
                className="text-foreground"
                maxFontSizeMultiplier={HEADLINE_MAX_FONT_SCALE}
              >
                {t("onboarding.start.headline")}
              </H1>
              <Text className="text-muted-foreground">
                {t("onboarding.start.description")}
              </Text>
            </View>
          </View>
          <View className="gap-xs">
            <Button
              label={t("onboarding.start.getStarted")}
              onPress={() => navigateOnce(() => getStarted(owner))}
              size="lg"
              testID="get-started-button"
            />
            <Button
              fill
              label={t("onboarding.start.alreadyRegistered")}
              onPress={() => navigateOnce(logIn)}
              size="lg"
              testID="already-registered-button"
              variant="ghost"
            />
          </View>
        </View>
      </ScrollView>
      {/* Figma's scrim under the status bar, over the text when it scrolls there. */}
      <View
        accessibilityElementsHidden
        className="from-background-gradient-to/90 via-background-gradient-to/75 absolute inset-x-0 top-0 bg-linear-to-b via-40% to-transparent"
        importantForAccessibility="no-hide-descendants"
        pointerEvents="none"
        style={{ height: TOP_SCRIM_HEIGHT }}
      />
    </View>
  );
};

export default WelcomeView;
