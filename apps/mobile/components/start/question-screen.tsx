import { Stack } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useCSSVariable } from "uniwind";

import { QuestionProgress } from "~/components/start/question-progress";
import { Button } from "~/components/ui/button";
import { Text } from "~/components/ui/text";
import { H1 } from "~/components/ui/typography";
import type { OnboardingQuestion } from "~/lib/onboarding-draft";
import { QUESTION_COUNT, questionPosition } from "~/lib/onboarding-flow";

/**
 * Figma's progress starts 76 pt from the left edge, after the back button,
 * and ends at the `sm` gutter.
 */
const PROGRESS_LEADING = 76;
const EDGE_GAP = 16;

/**
 * How far the title grows with Dynamic Type: as far as iOS's own Large
 * Title does (34 pt at the default size, 60 pt at the largest), as on
 * Welcome.
 */
const TITLE_MAX_FONT_SCALE = 60 / 34;

interface QuestionScreenProps {
  /**
   * Under the caption, above the space the controls are centred in (height's
   * and weight's unit tabs). A screen whose controls must line up with one
   * that has it (age's wheel with height's) reserves its room.
   */
  accessory?: ReactNode;
  /** What it asks, in the middle of the space under the caption. */
  children: ReactNode;
  /** Whether Continue is on: something is picked, or a value is set. */
  canContinue: boolean;
  caption: string;
  onContinue: () => void;
  question: OnboardingQuestion;
  title: string;
}

/**
 * One onboarding question (the iOS Figma file, Onboarding v2): the back
 * button and the progress ("1/9") in the header, the title and its caption,
 * the controls in the middle of the space left, and Continue pinned at the
 * bottom with room for Skip under it. When it doesn't fit (a small iPhone,
 * the largest text sizes, a long language) it scrolls from the top, fading
 * under the header and above Continue, which stays where it is. While Continue is off VoiceOver says why.
 */
export const QuestionScreen = ({
  accessory,
  canContinue,
  caption,
  children,
  onContinue,
  question,
  title,
}: QuestionScreenProps) => {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const headerHeight = useHeaderHeight();
  const { width } = useWindowDimensions();
  // SAFETY: The imported design tokens define --color-foreground as a hex color string.
  const foreground = useCSSVariable("--color-foreground") as string;

  return (
    <View className="flex-1">
      <Stack.Screen
        options={{
          headerBackButtonDisplayMode: "minimal",
          headerShown: true,
          headerTintColor: foreground,
          headerTitle: "",
          headerTransparent: true,
          unstable_headerRightItems: () => [
            {
              element: (
                <QuestionProgress
                  current={questionPosition(question)}
                  total={QUESTION_COUNT}
                  width={width - PROGRESS_LEADING - EDGE_GAP}
                />
              ),
              hidesSharedBackground: true,
              type: "custom",
            },
          ],
        }}
      />
      <View className="flex-1">
        <ScrollView
          contentContainerClassName="grow px-sm"
          contentContainerStyle={{ paddingTop: headerHeight + EDGE_GAP }}
          contentInsetAdjustmentBehavior="never"
        >
          <View className="gap-xs">
            <H1
              className="text-foreground"
              maxFontSizeMultiplier={TITLE_MAX_FONT_SCALE}
            >
              {title}
            </H1>
            <Text className="text-muted-foreground">{caption}</Text>
          </View>
          {accessory === undefined ? null : (
            <View className="pt-md">{accessory}</View>
          )}
          <View className="grow justify-center py-7.5">{children}</View>
        </ScrollView>
        {/* Figma's scroll edge effects: what scrolls under the header and
            down to Continue fades into the screen's color. */}
        <View
          accessibilityElementsHidden
          className="from-background-gradient-from via-background-gradient-from absolute inset-x-0 top-0 bg-linear-to-b via-60% to-transparent"
          importantForAccessibility="no-hide-descendants"
          pointerEvents="none"
          style={{ height: headerHeight + EDGE_GAP }}
        />
        <View
          accessibilityElementsHidden
          className="from-background-gradient-to absolute inset-x-0 bottom-0 h-6 bg-linear-to-t to-transparent"
          importantForAccessibility="no-hide-descendants"
          pointerEvents="none"
        />
      </View>
      <View
        className="gap-xs px-sm"
        style={{ paddingBottom: insets.bottom + EDGE_GAP }}
      >
        <Button
          accessibilityHint={
            canContinue ? undefined : t("onboarding.questions.pickToContinue")
          }
          disabled={!canContinue}
          label={t("common.continue")}
          onPress={onContinue}
          size="lg"
          testID="continue-button"
        />
        {/* Skip's place, under Continue; Skip itself comes with its own ticket. */}
        <View className="h-(--size-button-pill-lg)" />
      </View>
    </View>
  );
};
