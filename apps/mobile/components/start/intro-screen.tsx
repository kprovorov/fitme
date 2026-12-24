import { router } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, useWindowDimensions, View } from "react-native";
import type { AccessibilityActionEvent, LayoutChangeEvent } from "react-native";
import {
  Directions,
  GestureDetector,
  useFlingGesture,
} from "react-native-gesture-handler";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Image } from "~/components/image";
import { Button } from "~/components/ui/button";
import { Text } from "~/components/ui/text";
import { H2 } from "~/components/ui/typography";
import { useNavigateOnce } from "~/hooks/navigate-once";
import { useScreenBackgroundColors } from "~/hooks/screen-background";
import { useAppLanguage } from "~/lib/i18n";
import { introImage } from "~/lib/intro-images";
import {
  IMAGE_TO_TEXT_GAP,
  imageLayout,
  TEXT_BOTTOM_GAP,
} from "~/lib/intro-layout";
import { mixHexColors } from "~/lib/mix-colors";
import {
  INTRO_COUNT,
  INTRO_SCREENS,
  introStepAfter,
} from "~/lib/onboarding-intro";
import type { IntroIndex } from "~/lib/onboarding-intro";
import { cn } from "~/lib/utils";

/** The image's testID, for the tests reading its source. */
export const INTRO_IMAGE = "intro-image";

/** The dots' testID: one adjustable VoiceOver element naming the screen. */
export const INTRO_DOTS = "intro-dots";

/** The swipe's testID, for the tests flinging it. */
export const INTRO_SWIPE = "intro-swipe";

/**
 * Figma draws the framed screenshot 338 pt wide on a 402 pt screen, 32 pt in
 * from each side, 4 pt under the status bar.
 */
const IMAGE_SIDE_GAP = 32;
const IMAGE_TOP_GAP = 4;

/**
 * The image's own proportions: the top 1852 rows of a 1332 px wide Framed
 * screenshot (`scripts/intro-images.mjs`), 470 pt tall at Figma's 338.
 */
const IMAGE_ASPECT = 1852 / 1332;

/** The widest the image is ever drawn: its 1128 px at 3x. */
const IMAGE_MAX_WIDTH = 376;

/**
 * The fade over the image's bottom, as Figma's mask: about 140 pt of 470, a
 * third of a cut image, so a short one keeps most of what it shows.
 */
const FADE_HEIGHT = 140;

/** Figma ends Continue 16 pt above the home indicator's inset. */
const EDGE_GAP = 16;

/**
 * How far the text grows with Dynamic Type: the title to 42 pt, where a long
 * German word ("Protokolliere") still fits a line on the smallest iPhone
 * rather than breaking apart, and its line to 34 pt, so at the largest sizes
 * both fit whole there with Continue, the image giving way to them.
 */
const TITLE_MAX_FONT_SCALE = 42 / 28;
const LINE_MAX_FONT_SCALE = 34 / 17;

interface IntroDotsProps {
  current: IntroIndex;
  onAccessibilityAction: (event: AccessibilityActionEvent) => void;
}

/**
 * Figma's Page Dots: a 6 pt dot per screen, 8 pt apart, the current one a
 * 16 pt lime pill. VoiceOver reads them as one adjustable element, "Page 1 of
 * 3", whose swipe up goes on and swipe down goes back.
 */
const IntroDots = ({ current, onAccessibilityAction }: IntroDotsProps) => {
  const { t } = useTranslation();

  return (
    <View
      accessibilityActions={[
        { name: "increment" },
        ...(current > 0 ? [{ name: "decrement" }] : []),
      ]}
      accessibilityLabel={t("onboarding.intro.position", {
        current: current + 1,
        total: INTRO_COUNT,
      })}
      accessibilityRole="adjustable"
      accessible
      className="gap-xs flex-row items-center justify-center"
      onAccessibilityAction={onAccessibilityAction}
      testID={INTRO_DOTS}
    >
      {INTRO_SCREENS.map(({ route }, dot) => (
        <View
          className={cn(
            "h-1.5 rounded-full",
            dot === current ? "bg-primary w-4" : "bg-muted-foreground w-1.5"
          )}
          key={route}
        />
      ))}
    </View>
  );
};

interface IntroScreenProps {
  /** Which of the three it is. */
  index: IntroIndex;
}

/**
 * One intro screen of the new onboarding (the iOS Figma file, Onboarding v2 /
 * Intro): a real screen of the app in the User's App language, fading into
 * the background with a plain gradient, then the title, its line, a dot per
 * screen and Continue pinned at the bottom. The image is the one thing that
 * gives way: on a small iPhone or at the largest text sizes it is cut from
 * the bottom, down to nothing, its gap to the title with it, and only then
 * does the text scroll. Room to spare on a tall iPhone goes under the text.
 *
 * Continue and a swipe to the left go on, to the next screen and from the
 * last to the first question; the system back (on iOS 26 and later a swipe
 * to the right from anywhere) goes back. VoiceOver skips the image and reads
 * the title, the line and the position, whose swipe up or down goes on or
 * back.
 */
export const IntroScreen = ({ index }: IntroScreenProps) => {
  const { t } = useTranslation();
  const language = useAppLanguage();
  const navigateOnce = useNavigateOnce();
  const insets = useSafeAreaInsets();
  const { height: windowHeight, width: windowWidth } = useWindowDimensions();

  const [room, setRoom] = useState<number | null>(null);
  const [textHeight, setTextHeight] = useState(0);

  const { from, to } = useScreenBackgroundColors();
  const { catalogKey, scene } = INTRO_SCREENS[index];

  const goOn = () => navigateOnce(() => router.push(introStepAfter(index)));

  const fling = useFlingGesture({
    direction: Directions.LEFT,
    onActivate: goOn,
    runOnJS: true,
    testID: INTRO_SWIPE,
  });

  const imageWidth = Math.min(
    windowWidth - IMAGE_SIDE_GAP * 2,
    IMAGE_MAX_WIDTH
  );

  const imageHeight = imageWidth * IMAGE_ASPECT;
  const above = insets.top + IMAGE_TOP_GAP;

  // Until the room is measured, the image whole as Figma draws it, so the
  // first frame has its fade rather than a moment later.
  const imageBox =
    room === null
      ? { gap: IMAGE_TO_TEXT_GAP, height: imageHeight }
      : imageLayout({ above, imageHeight, room, textHeight });

  const fadeHeight = Math.min(FADE_HEIGHT, imageBox.height / 3);

  // The background is a vertical gradient over the window, so the fade ends
  // in its color where the image ends, and no band shows.
  const fadeEnd = mixHexColors(
    from,
    to,
    windowHeight > 0 ? (above + imageBox.height) / windowHeight : 0
  );

  const measureRoom = (event: LayoutChangeEvent) =>
    setRoom(event.nativeEvent.layout.height);

  const measureText = (event: LayoutChangeEvent) =>
    setTextHeight(event.nativeEvent.layout.height);

  const adjust = ({ nativeEvent }: AccessibilityActionEvent) => {
    if (nativeEvent.actionName === "increment") {
      goOn();
    } else if (nativeEvent.actionName === "decrement" && index > 0) {
      router.back();
    }
  };

  return (
    <GestureDetector gesture={fling}>
      <View className="flex-1">
        <ScrollView
          alwaysBounceVertical={false}
          contentContainerClassName={cn(
            "px-sm grow",
            imageBox.height === 0 && "justify-center"
          )}
          contentContainerStyle={{
            paddingBottom: TEXT_BOTTOM_GAP,
            paddingTop: above,
          }}
          contentInsetAdjustmentBehavior="never"
          onLayout={measureRoom}
        >
          <View
            accessibilityElementsHidden
            className="items-center overflow-hidden"
            importantForAccessibility="no-hide-descendants"
            pointerEvents="none"
            style={{ height: imageBox.height, marginBottom: imageBox.gap }}
          >
            <Image
              accessible={false}
              contentFit="cover"
              contentPosition="top"
              source={introImage(scene, language)}
              style={{ height: imageHeight, width: imageWidth }}
              testID={INTRO_IMAGE}
            />
            <View
              className="absolute inset-x-0 bottom-0"
              style={{
                experimental_backgroundImage: `linear-gradient(to bottom, ${fadeEnd}00, ${fadeEnd})`,
                height: fadeHeight,
              }}
            />
          </View>
          <View className="gap-xs" onLayout={measureText}>
            <H2
              className="text-foreground text-center"
              maxFontSizeMultiplier={TITLE_MAX_FONT_SCALE}
            >
              {t(`onboarding.intro.${catalogKey}.title`)}
            </H2>
            <Text
              className="text-muted-foreground text-center"
              maxFontSizeMultiplier={LINE_MAX_FONT_SCALE}
            >
              {t(`onboarding.intro.${catalogKey}.description`)}
            </Text>
          </View>
        </ScrollView>
        <View
          className="px-sm gap-7 pt-7"
          style={{ paddingBottom: insets.bottom + EDGE_GAP }}
        >
          <IntroDots current={index} onAccessibilityAction={adjust} />
          <Button
            label={t("common.continue")}
            onPress={goOn}
            size="lg"
            testID="continue-button"
          />
        </View>
      </View>
    </GestureDetector>
  );
};
